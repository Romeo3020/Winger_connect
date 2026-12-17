import { beforeEach, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import type { Db } from "@/lib/db";
import { addToCart } from "@/lib/modules/cart";
import { checkout } from "@/lib/modules/orders";
import { handlePaymentWebhook, initiatePayment } from "@/lib/modules/payments";
import { createProduct } from "@/lib/modules/catalog";
import { createCertificate } from "@/lib/modules/trust";
import { submitApplication } from "@/lib/modules/sellers";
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
const sign = (body: string) => createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex");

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

function placeOrder(idempotencyKey: string = crypto.randomUUID()) {
  const product = fixtureProduct(db, { wingerId: seller.wingerId, categoryId, priceMinor: 500_000, quantity: 2 });
  const actor = actorFor(db, customer.id);
  addToCart(actor, { productId: product.id, quantity: 1 }, db);
  const addressId = createAddress(db, customer.id);
  const order = checkout(actor, { addressId, deliveryMethod: "DELIVERY", idempotencyKey }, db);
  return { order, product, addressId, idempotencyKey };
}

function succeededBody(eventId: string, reference: string, amount: number | null, currency: string | null = "TZS") {
  const payload: Record<string, unknown> = { id: eventId, type: "payment.succeeded", reference };
  if (amount !== null) payload.amount = amount;
  if (currency !== null) payload.currency = currency;
  return JSON.stringify(payload);
}

describe("late payments", () => {
  it("flags money that arrives after the stock hold expired and releases the stock", async () => {
    const { order, product } = placeOrder();
    const payment = await initiatePayment(actorFor(db, customer.id), order.orderId, db);
    db.prepare("UPDATE stock_reservations SET expires_at = ? WHERE order_id = ?").run(
      new Date(Date.now() - 60_000).toISOString(),
      order.orderId,
    );

    const body = succeededBody("evt_late_1", payment.providerReference!, payment.amountMinor);
    const result = handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db);
    expect(result.paymentStatus).toBe("REFUND_PENDING");

    const orderRow = db.prepare("SELECT status, payment_status FROM orders WHERE id = ?").get(order.orderId) as {
      status: string;
      payment_status: string;
    };
    expect(orderRow.status).toBe("EXPIRED");
    expect(orderRow.payment_status).toBe("REFUND_PENDING");

    const paymentRow = db.prepare("SELECT status FROM payments WHERE id = ?").get(payment.id) as { status: string };
    expect(paymentRow.status).toBe("REFUND_PENDING");

    const productRow = db.prepare("SELECT quantity, reserved_quantity FROM products WHERE id = ?").get(product.id) as {
      quantity: number;
      reserved_quantity: number;
    };
    expect(productRow.reserved_quantity).toBe(0);
    expect(productRow.quantity).toBe(2);

    const audit = db
      .prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'payment.late_refund_required'")
      .get() as { c: number };
    expect(audit.c).toBe(1);
  });

  it("flags money that arrives for an order that already expired", async () => {
    const { order } = placeOrder();
    const payment = await initiatePayment(actorFor(db, customer.id), order.orderId, db);
    db.prepare("UPDATE orders SET status = 'EXPIRED' WHERE id = ?").run(order.orderId);

    const body = succeededBody("evt_late_2", payment.providerReference!, payment.amountMinor);
    const result = handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db);
    expect(result.paymentStatus).toBe("REFUND_PENDING");
  });
});

describe("payment webhook checks", () => {
  it("rejects a success message that does not state the amount", async () => {
    const { order } = placeOrder();
    const payment = await initiatePayment(actorFor(db, customer.id), order.orderId, db);
    const body = succeededBody("evt_no_amount", payment.providerReference!, null);
    expect(() => handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db)).toThrow(/amount and currency/i);
    const row = db.prepare("SELECT status FROM orders WHERE id = ?").get(order.orderId) as { status: string };
    expect(row.status).toBe("PENDING_PAYMENT");
  });

  it("records a currency mismatch before rejecting it", async () => {
    const { order } = placeOrder();
    const payment = await initiatePayment(actorFor(db, customer.id), order.orderId, db);
    const body = succeededBody("evt_wrong_currency", payment.providerReference!, payment.amountMinor, "USD");
    expect(() => handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db)).toThrow(/currency/i);
    const events = db
      .prepare("SELECT COUNT(*) AS c FROM payment_events WHERE provider_event_id = 'evt_wrong_currency'")
      .get() as { c: number };
    expect(events.c).toBe(1);
  });

  it("never attaches an unmatched event to some other payment", async () => {
    const { order } = placeOrder();
    await initiatePayment(actorFor(db, customer.id), order.orderId, db);
    const body = succeededBody("evt_unknown_ref", "ref-that-does-not-exist", 500_000);
    expect(() => handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db)).toThrow(/no payment/i);
    const events = db.prepare("SELECT COUNT(*) AS c FROM payment_events").get() as { c: number };
    expect(events.c).toBe(0);
    const audit = db
      .prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'payment.webhook.unmatched'")
      .get() as { c: number };
    expect(audit.c).toBe(1);
  });

  it("refuses a webhook addressed to a provider that is not the configured one", async () => {
    const { order } = placeOrder();
    const payment = await initiatePayment(actorFor(db, customer.id), order.orderId, db);
    const body = succeededBody("evt_other_provider", payment.providerReference!, payment.amountMinor);
    expect(() => handlePaymentWebhook("SOME_OTHER_PROVIDER", body, sign(body), db)).toThrow();
    const row = db.prepare("SELECT status FROM orders WHERE id = ?").get(order.orderId) as { status: string };
    expect(row.status).toBe("PENDING_PAYMENT");
  });
});

describe("checkout replay", () => {
  it("returns the real stock-hold expiry and seller count when the same checkout is retried", () => {
    const { order, addressId, idempotencyKey } = placeOrder();
    const replay = checkout(
      actorFor(db, customer.id),
      { addressId, deliveryMethod: "DELIVERY", idempotencyKey },
      db,
    );
    expect(replay.orderId).toBe(order.orderId);
    expect(replay.reservationExpiresAt).toBe(order.reservationExpiresAt);
    expect(replay.sellerCount).toBe(order.sellerCount);
  });
});

describe("file ownership", () => {
  it("rejects a product image uploaded by another account", () => {
    const other = createUser(db, { name: "Someone else" });
    expect(() =>
      createProduct(
        actorFor(db, seller.userId),
        {
          title: "Borrowed photo",
          description: "This listing tries to use a photo that another account uploaded.",
          categoryId,
          sku: "BORROW-1",
          priceMinor: 100_000,
          quantity: 1,
          region: "Arusha",
          district: "Arusha City",
          images: [{ objectKey: ownedKey(other.id, "PUBLIC") }],
        },
        db,
      ),
    ).toThrow(/upload the file again/i);
  });

  it("rejects a private document as a product image", () => {
    expect(() =>
      createProduct(
        actorFor(db, seller.userId),
        {
          title: "Private file as image",
          description: "This listing tries to show a private document as a public product photo.",
          categoryId,
          sku: "PRIV-1",
          priceMinor: 100_000,
          quantity: 1,
          region: "Arusha",
          district: "Arusha City",
          images: [{ objectKey: ownedKey(seller.userId, "PRIVATE") }],
        },
        db,
      ),
    ).toThrow(/upload the file again/i);
  });

  it("rejects a certificate file that belongs to someone else", async () => {
    const other = createUser(db, { name: "Someone else" });
    const product = fixtureProduct(db, { wingerId: seller.wingerId, categoryId });
    await expect(
      createCertificate(
        actorFor(db, seller.userId),
        { productId: product.id, certificateNo: "CERT-X", issuer: "Test Lab", objectKey: ownedKey(other.id, "PRIVATE") },
        db,
      ),
    ).rejects.toThrow(/upload the file again/i);
  });

  it("rejects application documents uploaded by another account", async () => {
    const applicant = createUser(db, { roles: ["CUSTOMER"], name: "Applicant" });
    await expect(
      submitApplication(
        actorFor(db, applicant.id),
        {
          shopName: "Applicant Shop",
          description: "A detailed description of the craft business that is applying for review.",
          region: "Mbeya",
          district: "Mbeya City",
          documents: [
            {
              documentType: "NATIONAL_ID",
              objectKey: ownedKey(customer.id, "PRIVATE"),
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
      ),
    ).rejects.toThrow(/upload the file again/i);
  });
});
