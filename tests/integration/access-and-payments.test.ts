import { beforeEach, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import type { Db } from "@/lib/db";
import { addToCart } from "@/lib/modules/cart";
import { checkout, getOrderForActor } from "@/lib/modules/orders";
import { handlePaymentWebhook, initiatePayment } from "@/lib/modules/payments";
import { createProduct, getSellerProduct, listProductsBySeller, searchProducts, setProductStatus } from "@/lib/modules/catalog";
import { createCertificate, createReview, decideCertificate } from "@/lib/modules/trust";
import { getSellerById, isSellerApproved, publicVerification, submitApplication } from "@/lib/modules/sellers";
import { requireAdminTwoFactor } from "@/lib/auth/guards";
import {
  actorFor,
  createAddress,
  createCategory,
  createProduct as fixtureProduct,
  createSeller,
  createUser,
  freshDb,
  ownedKey,
} from "../helpers/db";

const WEBHOOK_SECRET = "test-webhook-secret";

let db: Db;
let adminId: string;
let seller: ReturnType<typeof createSeller>;
let customer: ReturnType<typeof createUser>;
let categoryId: string;

beforeEach(() => {
  db = freshDb();
  adminId = createUser(db, { roles: ["ADMIN", "SUPPORT"], name: "Admin" }).id;
  seller = createSeller(db, { approved: true, adminId });
  customer = createUser(db, { name: "Buyer" });
  categoryId = createCategory(db);
});

function paidOrder() {
  const product = fixtureProduct(db, { wingerId: seller.wingerId, categoryId, priceMinor: 500_000, quantity: 2 });
  const actor = actorFor(db, customer.id);
  addToCart(actor, { productId: product.id, quantity: 1 }, db);
  const addressId = createAddress(db, customer.id);
  return checkout(actor, { addressId, deliveryMethod: "DELIVERY", idempotencyKey: crypto.randomUUID() }, db);
}

describe("seller publishing permissions", () => {
  it("blocks product creation for an unapproved seller", () => {
    const pending = createSeller(db, { approved: false });
    expect(() =>
      createProduct(
        actorFor(db, pending.userId),
        {
          title: "Unapproved listing",
          description: "This product should not be creatable before the application is approved.",
          categoryId,
          sku: "NOPE-1",
          priceMinor: 100_000,
          quantity: 2,
          region: "Arusha",
          district: "Arusha City",
          images: [{ objectKey: ownedKey(pending.userId, "PUBLIC") }],
        },
        db,
      ),
    ).toThrow(/approved/i);
  });

  it("blocks publishing a draft when verification is missing images or stock", () => {
    const actor = actorFor(db, seller.userId);
    const created = createProduct(
      actor,
      {
        title: "Draft without stock",
        description: "A draft listing used to verify publishing rules on the server.",
        categoryId,
        sku: "DRAFT-1",
        priceMinor: 250_000,
        quantity: 0,
        region: "Arusha",
        district: "Arusha City",
        images: [{ objectKey: ownedKey(seller.userId, "PUBLIC") }],
      },
      db,
    );
    expect(() => setProductStatus(actor, created.id, "ACTIVE", db)).toThrow(/stock/i);
  });

  it("never treats a demo seller as verified", () => {
    const demo = createSeller(db, { approved: true, demo: true, adminId });
    const profile = getSellerById(demo.wingerId, db)!;
    expect(isSellerApproved(profile)).toBe(false);
    expect(publicVerification(profile).state).toBe("NONE");
    expect(publicVerification(profile).demoData).toBe(true);
  });

  it("requires a real admin decision before selling is enabled", async () => {
    const applicant = createUser(db, { roles: ["CUSTOMER"], name: "Applicant" });
    await submitApplication(
      actorFor(db, applicant.id),
      {
        shopName: "Applicant Shop",
        description: "A detailed description of the craft business that is applying for review.",
        region: "Mbeya",
        district: "Mbeya City",
        documents: [
          {
            documentType: "NATIONAL_ID",
            objectKey: ownedKey(applicant.id, "PRIVATE"),
            originalName: "id.png",
            mimeType: "image/png",
            sizeBytes: 100,
          },
          {
            documentType: "SHOP_PHOTO",
            objectKey: ownedKey(applicant.id, "PRIVATE"),
            originalName: "shop.png",
            mimeType: "image/png",
            sizeBytes: 100,
          },
        ],
      },
      db,
    );
    const profileBefore = getSellerById(
      (db.prepare("SELECT id FROM winger_profiles WHERE user_id = ?").get(applicant.id) as { id: string }).id,
      db,
    )!;
    expect(isSellerApproved(profileBefore)).toBe(false);
    expect(profileBefore.verification.status).toBe("PENDING");
  });

  it("keeps another seller's product out of reach", () => {
    const other = createSeller(db, { approved: true, adminId });
    const product = fixtureProduct(db, { wingerId: other.wingerId, categoryId });
    expect(() => getSellerProduct(actorFor(db, seller.userId), product.id, db)).toThrow();
  });
});

describe("public catalogue", () => {
  it("hides drafts and listings from unapproved sellers", () => {
    const pending = createSeller(db, { approved: false });
    fixtureProduct(db, { wingerId: pending.wingerId, categoryId, status: "ACTIVE" });
    const visible = fixtureProduct(db, { wingerId: seller.wingerId, categoryId, status: "ACTIVE" });
    const draft = fixtureProduct(db, { wingerId: seller.wingerId, categoryId, status: "DRAFT" });

    const results = searchProducts({ pageSize: 50 }, db);
    const ids = results.items.map((item) => item.id);
    expect(ids).toContain(visible.id);
    expect(ids).not.toContain(draft.id);
    expect(listProductsBySeller(pending.wingerId, {}, db)).toHaveLength(0);
  });

  it("excludes demo shops from the verified-only filter", () => {
    const demo = createSeller(db, { approved: true, demo: true, adminId });
    fixtureProduct(db, { wingerId: demo.wingerId, categoryId, status: "ACTIVE" });
    const filtered = searchProducts({ verifiedOnly: true, pageSize: 50 }, db);
    expect(filtered.items.every((item) => item.sellerVerified)).toBe(true);
    expect(filtered.items).toHaveLength(0);
  });
});

describe("certificate workflow", () => {
  it("does not verify a shop or product just because a certificate was uploaded", async () => {
    const product = fixtureProduct(db, { wingerId: seller.wingerId, categoryId });
    const created = await createCertificate(
      actorFor(db, seller.userId),
      {
        productId: product.id,
        certificateNo: "CERT-1",
        issuer: "Test Lab",
        objectKey: ownedKey(seller.userId, "PRIVATE"),
      },
      db,
    );
    expect(created.status).toBe("PENDING_REVIEW");
    const row = db
      .prepare("SELECT status, reviewed_by FROM authenticity_certificates WHERE id = ?")
      .get(created.id) as { status: string; reviewed_by: string | null };
    expect(row.status).toBe("PENDING_REVIEW");
    expect(row.reviewed_by).toBeNull();
  });

  it("records reviewer, timestamp and reason on a decision", async () => {
    const product = fixtureProduct(db, { wingerId: seller.wingerId, categoryId });
    const created = await createCertificate(
      actorFor(db, seller.userId),
      { productId: product.id, certificateNo: "CERT-2", issuer: "Test Lab", objectKey: ownedKey(seller.userId, "PRIVATE") },
      db,
    );
    await decideCertificate(
      actorFor(db, adminId),
      { certificateId: created.id, decision: "APPROVED", reason: "Document number and issuer match the listing." },
      db,
    );
    const row = db
      .prepare("SELECT status, reviewed_by, reviewed_at, decision_reason FROM authenticity_certificates WHERE id = ?")
      .get(created.id) as { status: string; reviewed_by: string | null; reviewed_at: string | null; decision_reason: string };
    expect(row.status).toBe("APPROVED");
    expect(row.reviewed_by).toBe(adminId);
    expect(row.reviewed_at).toBeTruthy();
    expect(row.decision_reason).toMatch(/match the listing/);
  });
});

describe("reviews", () => {
  it("rejects a review before delivery and allows it after", async () => {
    const order = paidOrder();
    const item = db
      .prepare("SELECT id FROM order_items WHERE seller_order_id IN (SELECT id FROM seller_orders WHERE order_id = ?)")
      .get(order.orderId) as { id: string };
    await expect(
      createReview(actorFor(db, customer.id), { orderItemId: item.id, rating: 5 }, db),
    ).rejects.toThrow(/delivered/i);

    const sellerOrder = db
      .prepare("SELECT id FROM seller_orders WHERE order_id = ?")
      .get(order.orderId) as { id: string };
    db.prepare("UPDATE deliveries SET status = 'DELIVERED' WHERE seller_order_id = ?").run(sellerOrder.id);
    db.prepare("UPDATE seller_orders SET status = 'FULFILLED' WHERE id = ?").run(sellerOrder.id);
    db.prepare("UPDATE orders SET status = 'DELIVERED' WHERE id = ?").run(order.orderId);

    await createReview(actorFor(db, customer.id), { orderItemId: item.id, rating: 5, comment: "Excellent" }, db);
    await expect(
      createReview(actorFor(db, customer.id), { orderItemId: item.id, rating: 4 }, db),
    ).rejects.toThrow(/already/i);
  });

  it("rejects a review written by someone else", async () => {
    const order = paidOrder();
    const item = db
      .prepare("SELECT id FROM order_items WHERE seller_order_id IN (SELECT id FROM seller_orders WHERE order_id = ?)")
      .get(order.orderId) as { id: string };
    await expect(
      createReview(actorFor(db, seller.userId), { orderItemId: item.id, rating: 5 }, db),
    ).rejects.toThrow();
  });
});

describe("payment webhooks", () => {
  const sign = (body: string) => createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex");

  it("rejects a webhook with an invalid signature", async () => {
    const order = paidOrder();
    const payment = await initiatePayment(actorFor(db, customer.id), order.orderId, db);
    const body = JSON.stringify({
      id: "evt_bad",
      type: "payment.succeeded",
      reference: payment.providerReference,
      amount: payment.amountMinor,
      currency: "TZS",
    });
    expect(() => handlePaymentWebhook("HMAC_SANDBOX", body, "deadbeef", db)).toThrow(/signature/i);
  });

  it("marks the order paid once and ignores a replayed event", async () => {
    const order = paidOrder();
    const payment = await initiatePayment(actorFor(db, customer.id), order.orderId, db);
    expect(payment.providerReference).toBeTruthy();
    const body = JSON.stringify({
      id: "evt_good_1",
      type: "payment.succeeded",
      reference: payment.providerReference,
      amount: payment.amountMinor,
      currency: "TZS",
    });
    const first = handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db);
    expect(first.duplicate).toBe(false);
    const replay = handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db);
    expect(replay.duplicate).toBe(true);
    const status = db
      .prepare("SELECT o.status, o.payment_status FROM orders o WHERE o.id = ?")
      .get(order.orderId) as { status: string; payment_status: string };
    expect(status.status).toBe("PAID");
    expect(status.payment_status).toBe("PAID");
    const events = db.prepare("SELECT COUNT(*) AS c FROM payment_events").get() as { c: number };
    expect(events.c).toBe(1);
  });

  it("rejects a webhook whose amount does not match the recorded payment", async () => {
    const order = paidOrder();
    const payment = await initiatePayment(actorFor(db, customer.id), order.orderId, db);
    const body = JSON.stringify({
      id: "evt_amount_mismatch",
      type: "payment.succeeded",
      reference: payment.providerReference,
      amount: payment.amountMinor - 1,
      currency: "TZS",
    });
    expect(() => handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db)).toThrow(/amount/i);
    const status = db.prepare("SELECT status FROM orders WHERE id = ?").get(order.orderId) as { status: string };
    expect(status.status).toBe("PENDING_PAYMENT");
  });

  it("does not let the browser-facing order page change payment state", () => {
    const order = paidOrder();
    const view = getOrderForActor(actorFor(db, customer.id), order.orderId, db);
    expect(view.paymentStatus).toBe("PENDING");
    expect(view.status).toBe("PENDING_PAYMENT");
  });
});

describe("admin two-factor requirement", () => {
  it("blocks privileged actions until TOTP is enrolled", () => {
    const admin = actorFor(db, adminId);
    expect(admin.totpEnabled).toBe(false);
    expect(() => requireAdminTwoFactor(admin)).toThrow(/two-factor/i);
  });

  it("allows privileged actions once TOTP is enabled", () => {
    db.prepare("UPDATE users SET totp_secret = 'ABC', totp_enabled_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      adminId,
    );
    expect(() => requireAdminTwoFactor(actorFor(db, adminId))).not.toThrow();
  });

  it("rejects a customer even with 2FA enabled", () => {
    db.prepare("UPDATE users SET totp_enabled_at = ? WHERE id = ?").run(new Date().toISOString(), customer.id);
    expect(() => requireAdminTwoFactor(actorFor(db, customer.id))).toThrow();
  });
});
