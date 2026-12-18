import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import type { Db } from "@/lib/db";
import { resetConfigCache } from "@/lib/config";
import { addToCart } from "@/lib/modules/cart";
import { cancelOrder, checkout, rollupOrderStatus, settleOrderAsPaid, updateSellerOrderStatus } from "@/lib/modules/orders";
import { updateDeliveryStatus } from "@/lib/modules/delivery";
import { handlePaymentWebhook, initiatePayment, reconcileManually } from "@/lib/modules/payments";
import {
  MAX_HANDOVER_ATTEMPTS,
  adminConfirmHandover,
  buyerConfirm,
  confirmHandover,
  decidePayoutAccount,
  getAdminMoney,
  markRefundedByHand,
  openDispute,
  resolveDispute,
  retryTransfer,
  runAcceptanceTimeouts,
  runAutoRelease,
  sendQueuedMoney,
  submitPayoutAccount,
} from "@/lib/modules/escrow";
import {
  actorFor,
  createAddress,
  createCategory,
  createProduct,
  createSeller,
  createUser,
  freshDb,
} from "../helpers/db";

// Lets one test make the provider's send call misbehave (for example, the
// success webhook landing while the send call is still running). Every other
// test gets the real sandbox provider.
const hooks = vi.hoisted(() => ({ beforeSendThrow: null as null | ((transferId: string) => void) }));
vi.mock("@/lib/providers/payment", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/providers/payment")>();
  return {
    ...real,
    getPaymentProvider: (name?: string) => {
      const provider = real.getPaymentProvider(name);
      if (!hooks.beforeSendThrow) return provider;
      const hook = hooks.beforeSendThrow;
      return {
        ...provider,
        name: provider.name,
        configured: provider.configured,
        verifyWebhook: provider.verifyWebhook.bind(provider),
        sendMoney: async (input: { transferId: string }) => {
          hook(input.transferId);
          throw new Error("Network timeout talking to the provider");
        },
      };
    },
  };
});

const WEBHOOK_SECRET = "test-webhook-secret";
const sign = (body: string) => createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex");

let db: Db;
let adminId: string;
let customerId: string;
let sellerA: ReturnType<typeof createSeller>;
let sellerB: ReturnType<typeof createSeller>;
let categoryId: string;
let addressId: string;

beforeEach(() => {
  db = freshDb();
  adminId = createUser(db, { roles: ["ADMIN", "SUPPORT"], name: "Admin" }).id;
  sellerA = createSeller(db, { approved: true, adminId, name: "Kilima Gems" });
  sellerB = createSeller(db, { approved: true, adminId, name: "Moshi Crafts" });
  customerId = createUser(db, { name: "Buyer" }).id;
  categoryId = createCategory(db);
  addressId = createAddress(db, customerId);
});

afterEach(() => {
  hooks.beforeSendThrow = null;
  delete process.env.MANUAL_RECONCILIATION_ENABLED;
  resetConfigCache();
});

const buyer = () => actorFor(db, customerId);
const admin = () => actorFor(db, adminId);

/** An admin who has turned on two-factor sign-in. */
function twoFactorAdmin() {
  db.prepare("UPDATE users SET totp_enabled_at = ? WHERE id = ?").run(new Date().toISOString(), adminId);
  return actorFor(db, adminId);
}

function placeOrder(sellers: ReturnType<typeof createSeller>[] = [sellerA], method: "DELIVERY" | "PICKUP" = "DELIVERY") {
  for (const seller of sellers) {
    const product = createProduct(db, { wingerId: seller.wingerId, categoryId, priceMinor: 1_000_000, quantity: 3 });
    addToCart(buyer(), { productId: product.id, quantity: 1 }, db);
  }
  return checkout(buyer(), { addressId, deliveryMethod: method, idempotencyKey: crypto.randomUUID() }, db).orderId;
}

function paidOrder(sellers: ReturnType<typeof createSeller>[] = [sellerA], method: "DELIVERY" | "PICKUP" = "DELIVERY") {
  const orderId = placeOrder(sellers, method);
  settleOrderAsPaid(orderId, db);
  return orderId;
}

function rawWebhook(payload: Record<string, unknown>) {
  const body = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, ...payload });
  return handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db);
}

function webhook(type: string, reference: string, amount: number, extra: Record<string, unknown> = {}) {
  return rawWebhook({ type, reference, amount, currency: "TZS", ...extra });
}

async function paidViaProvider(sellers: ReturnType<typeof createSeller>[] = [sellerA], payerNumber?: string) {
  const orderId = placeOrder(sellers);
  const payment = await initiatePayment(buyer(), orderId, db);
  webhook("payment.succeeded", String(payment.providerReference), payment.amountMinor, payerNumber ? { msisdn: payerNumber } : {});
  return { orderId, payment };
}

function sellerOrderFor(orderId: string, seller: ReturnType<typeof createSeller>) {
  return db
    .prepare("SELECT id FROM seller_orders WHERE order_id = ? AND winger_id = ?")
    .get(orderId, seller.wingerId) as { id: string };
}

function holdFor(sellerOrderId: string) {
  return db.prepare("SELECT * FROM escrow_holds WHERE seller_order_id = ?").get(sellerOrderId) as Record<string, unknown>;
}

function orderRow(orderId: string) {
  return db.prepare("SELECT status, payment_status FROM orders WHERE id = ?").get(orderId) as {
    status: string;
    payment_status: string;
  };
}

async function accept(sellerOrderId: string, seller: ReturnType<typeof createSeller>) {
  await updateSellerOrderStatus(actorFor(db, seller.userId), { sellerOrderId, status: "ACCEPTED" }, db);
}

async function handOver(sellerOrderId: string, seller: ReturnType<typeof createSeller>) {
  await accept(sellerOrderId, seller);
  const code = String(holdFor(sellerOrderId).handover_code);
  await confirmHandover(actorFor(db, seller.userId), { sellerOrderId, code }, db);
}

async function approvedNumber(seller: ReturnType<typeof createSeller>) {
  const { id } = await submitPayoutAccount(actorFor(db, seller.userId), { msisdn: "0712 345 678", accountName: "Test Winger" }, db);
  await decidePayoutAccount(admin(), { accountId: id, approve: true, note: "Name matches the verified ID card" }, db);
  db.prepare("UPDATE payout_accounts SET usable_after = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), id);
  return id;
}

function auditFor(action: string, entityId?: string) {
  const rows = db
    .prepare(`SELECT metadata FROM audit_logs WHERE action = ? ${entityId ? "AND entity_id = ?" : ""}`)
    .all(...(entityId ? [action, entityId] : [action])) as { metadata: string | null }[];
  return rows.map((row) => (row.metadata ? JSON.parse(row.metadata) : {}));
}

async function expireAndPayLate() {
  const orderId = placeOrder();
  const payment = await initiatePayment(buyer(), orderId, db);
  db.prepare("UPDATE orders SET status = 'EXPIRED' WHERE id = ?").run(orderId);
  const result = webhook("payment.succeeded", String(payment.providerReference), payment.amountMinor, { msisdn: "0754 111 222" });
  return { orderId, payment, result };
}

describe("P3-03 late payments are queued for refund", () => {
  it("creates one refund row that support can see, and clears it once the money is back", async () => {
    const { orderId, payment, result } = await expireAndPayLate();
    expect(result.paymentStatus).toBe("REFUND_PENDING");

    const refunds = db.prepare("SELECT * FROM refunds WHERE order_id = ?").all(orderId) as Record<string, unknown>[];
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({
      kind: "LATE_PAYMENT",
      hold_id: null,
      payment_id: payment.id,
      amount_minor: payment.amountMinor,
      status: "QUEUED",
      msisdn: "+255754111222",
    });
    expect(getAdminMoney(db).openRefunds).toEqual([
      expect.objectContaining({ id: refunds[0].id, kind: "LATE_PAYMENT", amountMinor: payment.amountMinor }),
    ]);

    // The same confirmation sent again, with a new event id, queues nothing more.
    webhook("payment.succeeded", String(payment.providerReference), payment.amountMinor);
    expect((db.prepare("SELECT COUNT(*) AS c FROM refunds").get() as { c: number }).c).toBe(1);

    expect((await sendQueuedMoney(db)).sent).toBe(1);
    const sent = db.prepare("SELECT * FROM refunds WHERE id = ?").get(String(refunds[0].id)) as Record<string, unknown>;
    expect(sent.status).toBe("SENT");
    webhook("refund.succeeded", String(sent.provider_reference), Number(sent.amount_minor));

    const paymentRow = db.prepare("SELECT status FROM payments WHERE id = ?").get(payment.id) as { status: string };
    expect(paymentRow.status).toBe("REFUNDED");
    expect(orderRow(orderId)).toEqual({ status: "EXPIRED", payment_status: "REFUNDED" });
    expect(getAdminMoney(db).openRefunds).toHaveLength(0);
  });

  it("lets support record a late payment returned by hand when the provider cannot send it", async () => {
    const { orderId } = await expireAndPayLate();
    hooks.beforeSendThrow = () => undefined;
    await sendQueuedMoney(db);
    const refund = db.prepare("SELECT * FROM refunds WHERE order_id = ?").get(orderId) as Record<string, unknown>;
    expect(refund.status).toBe("FAILED");
    expect(getAdminMoney(db).failedRefunds.map((r) => r.id)).toEqual([refund.id]);

    const support = twoFactorAdmin();
    markRefundedByHand(support, { refundId: String(refund.id), reference: "MPESA-QX12", note: "Returned to the buyer's M-Pesa" }, db);
    expect(orderRow(orderId).payment_status).toBe("REFUNDED");
    expect(() =>
      markRefundedByHand(support, { refundId: String(refund.id), reference: "MPESA-QX12", note: "Returned to the buyer's M-Pesa" }, db),
    ).toThrow(/only a failed/i);
  });

  it("keeps a properly paid order paid when a second payment arrives for it", async () => {
    const { orderId } = await paidViaProvider();
    const second = await initiatePayment(buyer(), placeOrder(), db);
    // Point the second payment at the first order, as a duplicate checkout would.
    db.prepare("UPDATE payments SET order_id = ? WHERE id = ?").run(orderId, second.id);
    webhook("payment.succeeded", String(second.providerReference), second.amountMinor);
    expect(orderRow(orderId).payment_status).toBe("PAID");
    const late = db.prepare("SELECT kind, payment_id FROM refunds WHERE order_id = ?").all(orderId);
    expect(late).toEqual([{ kind: "LATE_PAYMENT", payment_id: second.id }]);
  });
});

describe("P3-04 payment status only moves forward", () => {
  it("ignores a failure or cancellation that arrives after a success", async () => {
    const { orderId, payment } = await paidViaProvider();
    const failed = webhook("payment.failed", String(payment.providerReference), payment.amountMinor);
    expect(failed.paymentStatus).toBe("SUCCEEDED");
    const cancelled = webhook("payment.cancelled", String(payment.providerReference), payment.amountMinor);
    expect(cancelled.paymentStatus).toBe("SUCCEEDED");
    const row = db.prepare("SELECT status FROM payments WHERE id = ?").get(payment.id) as { status: string };
    expect(row.status).toBe("SUCCEEDED");
    expect(orderRow(orderId)).toEqual({ status: "PAID", payment_status: "PAID" });
    expect(auditFor("payment.webhook.ignored", payment.id)).toHaveLength(2);

    // A later refund still finds the payment it goes back to.
    const so = sellerOrderFor(orderId, sellerA);
    await updateSellerOrderStatus(actorFor(db, sellerA.userId), { sellerOrderId: so.id, status: "REJECTED" }, db);
    const refund = db.prepare("SELECT payment_id FROM refunds WHERE order_id = ?").get(orderId) as { payment_id: string };
    expect(refund.payment_id).toBe(payment.id);
  });

  it("still accepts a success that follows a failure", async () => {
    const orderId = placeOrder();
    const payment = await initiatePayment(buyer(), orderId, db);
    webhook("payment.failed", String(payment.providerReference), payment.amountMinor);
    webhook("payment.succeeded", String(payment.providerReference), payment.amountMinor);
    expect(orderRow(orderId)).toEqual({ status: "PAID", payment_status: "PAID" });
  });
});

describe("P3-05 handover overrides need two-factor sign-in and a reason", () => {
  it("refuses an admin without two-factor sign-in, then records the override with its reason", async () => {
    const orderId = paidOrder([sellerA], "PICKUP");
    const so = sellerOrderFor(orderId, sellerA);
    await accept(so.id, sellerA);
    await updateSellerOrderStatus(actorFor(db, sellerA.userId), { sellerOrderId: so.id, status: "READY" }, db);

    await expect(
      updateSellerOrderStatus(admin(), { sellerOrderId: so.id, status: "FULFILLED", note: "Buyer collected at the shop" }, db),
    ).rejects.toThrow(/two-factor/i);
    const support = twoFactorAdmin();
    await expect(updateSellerOrderStatus(support, { sellerOrderId: so.id, status: "FULFILLED" }, db)).rejects.toThrow(
      /at least 10 characters/i,
    );
    expect(holdFor(so.id).handed_over_at).toBeNull();

    await updateSellerOrderStatus(
      support,
      { sellerOrderId: so.id, status: "FULFILLED", note: "Buyer collected at the shop, checked by phone" },
      db,
    );
    expect(holdFor(so.id).handed_over_at).not.toBeNull();
    expect(auditFor("hold.handover_overridden", so.id)).toEqual([
      expect.objectContaining({ reason: "Buyer collected at the shop, checked by phone" }),
    ]);
  });

  it("does the same for marking a delivery delivered", async () => {
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    const seller = actorFor(db, sellerA.userId);
    await accept(so.id, sellerA);
    const delivery = db.prepare("SELECT id FROM deliveries WHERE seller_order_id = ?").get(so.id) as { id: string };
    await updateDeliveryStatus(seller, { deliveryId: delivery.id, status: "BOOKED", courierName: "Rider" }, db);
    for (const status of ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"] as const) {
      await updateDeliveryStatus(seller, { deliveryId: delivery.id, status }, db);
    }
    await expect(
      updateDeliveryStatus(admin(), { deliveryId: delivery.id, status: "DELIVERED", note: "Rider sent a photo" }, db),
    ).rejects.toThrow(/two-factor/i);
    await updateDeliveryStatus(
      twoFactorAdmin(),
      { deliveryId: delivery.id, status: "DELIVERED", note: "Buyer confirmed by phone call" },
      db,
    );
    expect(holdFor(so.id).handed_over_at).not.toBeNull();
    expect(auditFor("hold.handover_overridden", so.id)).toHaveLength(1);
  });
});

describe("P3-15 a disputed hold still needs the handover code", () => {
  it("does not let the seller or support mark disputed items collected", async () => {
    const orderId = paidOrder([sellerA], "PICKUP");
    const so = sellerOrderFor(orderId, sellerA);
    await accept(so.id, sellerA);
    await updateSellerOrderStatus(actorFor(db, sellerA.userId), { sellerOrderId: so.id, status: "READY" }, db);
    await openDispute(buyer(), { sellerOrderId: so.id, reason: "NOT_RECEIVED", description: "The Winger stopped replying to me." }, db);
    await expect(
      updateSellerOrderStatus(actorFor(db, sellerA.userId), { sellerOrderId: so.id, status: "FULFILLED" }, db),
    ).rejects.toThrow(/handover code/i);
    await expect(
      updateSellerOrderStatus(
        twoFactorAdmin(),
        { sellerOrderId: so.id, status: "FULFILLED", note: "Seller says it was collected" },
        db,
      ),
    ).rejects.toThrow(/dispute/i);
    expect(holdFor(so.id).status).toBe("DISPUTED");
    expect(holdFor(so.id).handed_over_at).toBeNull();
  });
});

describe("P3-06 locked handovers", () => {
  it("lists a locked handover for support and records support's confirmation with the reason", async () => {
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await accept(so.id, sellerA);
    const code = String(holdFor(so.id).handover_code);
    const wrong = code === "0000" ? "1111" : "0000";
    for (let i = 0; i < MAX_HANDOVER_ATTEMPTS; i += 1) {
      await expect(confirmHandover(actorFor(db, sellerA.userId), { sellerOrderId: so.id, code: wrong }, db)).rejects.toThrow();
    }
    await expect(confirmHandover(actorFor(db, sellerA.userId), { sellerOrderId: so.id, code }, db)).rejects.toThrow(/too many/i);
    expect(getAdminMoney(db).lockedHandovers.map((h) => h.sellerOrderId)).toEqual([so.id]);

    await expect(adminConfirmHandover(admin(), { sellerOrderId: so.id, reason: "Called the buyer, they have it" }, db)).rejects.toThrow(
      /two-factor/i,
    );
    const support = twoFactorAdmin();
    await expect(adminConfirmHandover(support, { sellerOrderId: so.id, reason: "ok" }, db)).rejects.toThrow(/10 characters/i);
    const { releaseAfter } = await adminConfirmHandover(
      support,
      { sellerOrderId: so.id, reason: "Called the buyer, they have the necklace" },
      db,
    );
    const hold = holdFor(so.id);
    expect(hold.handover_method).toBe("ADMIN");
    expect(hold.release_after).toBe(releaseAfter);
    expect(hold.status).toBe("HELD");
    const delivery = db.prepare("SELECT status FROM deliveries WHERE seller_order_id = ?").get(so.id) as { status: string };
    expect(delivery.status).toBe("DELIVERED");
    expect(auditFor("hold.handover_confirmed_by_admin", so.id)).toEqual([
      expect.objectContaining({ reason: "Called the buyer, they have the necklace", wrongCodeAttempts: MAX_HANDOVER_ATTEMPTS }),
    ]);
    expect(getAdminMoney(db).lockedHandovers).toHaveLength(0);
    // The buyer can still report a problem during the checking window.
    await openDispute(buyer(), { sellerOrderId: so.id, reason: "DAMAGED", description: "The clasp arrived broken." }, db);
  });
});

describe("P3-07 and P3-16 per-seller cancellation", () => {
  it("cancels only the Winger who did not accept in time and keeps the rest of the order", async () => {
    const orderId = paidOrder([sellerA, sellerB]);
    const soA = sellerOrderFor(orderId, sellerA);
    const soB = sellerOrderFor(orderId, sellerB);
    await accept(soA.id, sellerA);
    db.prepare("UPDATE orders SET paid_at = ? WHERE id = ?").run(new Date(Date.now() - 25 * 3_600_000).toISOString(), orderId);

    expect(runAcceptanceTimeouts(db)).toBe(1);
    expect(runAcceptanceTimeouts(db)).toBe(0);
    expect(holdFor(soA.id).status).toBe("HELD");
    expect(holdFor(soB.id).status).toBe("REFUNDED");
    const statuses = db.prepare("SELECT id, status FROM seller_orders WHERE order_id = ? ORDER BY id").all(orderId) as {
      id: string;
      status: string;
    }[];
    expect(Object.fromEntries(statuses.map((s) => [s.id, s.status]))).toEqual({ [soA.id]: "ACCEPTED", [soB.id]: "CANCELLED" });
    expect(orderRow(orderId)).toEqual({ status: "PROCESSING", payment_status: "REFUND_PENDING" });
    const refunds = db.prepare("SELECT hold_id FROM refunds WHERE order_id = ?").all(orderId) as { hold_id: string }[];
    expect(refunds).toEqual([{ hold_id: holdFor(soB.id).id }]);

    // The rest of the order carries on to completion.
    await confirmHandover(actorFor(db, sellerA.userId), { sellerOrderId: soA.id, code: String(holdFor(soA.id).handover_code) }, db);
    rollupOrderStatus(orderId, db);
    expect(orderRow(orderId).status).toBe("DELIVERED");
    expect(runAutoRelease(db, new Date(Date.now() + 73 * 3_600_000)).released).toBe(1);
    expect(orderRow(orderId).status).toBe("COMPLETED");
  });

  it("refunds only the Winger who rejects, and cancels the order when every Winger has rejected", async () => {
    const orderId = paidOrder([sellerA, sellerB]);
    const soA = sellerOrderFor(orderId, sellerA);
    const soB = sellerOrderFor(orderId, sellerB);
    await updateSellerOrderStatus(actorFor(db, sellerB.userId), { sellerOrderId: soB.id, status: "REJECTED" }, db);
    expect(holdFor(soA.id).status).toBe("HELD");
    expect(holdFor(soB.id).status).toBe("REFUNDED");
    expect(orderRow(orderId).status).toBe("PAID");

    await updateSellerOrderStatus(actorFor(db, sellerA.userId), { sellerOrderId: soA.id, status: "REJECTED" }, db);
    expect(holdFor(soA.id).status).toBe("REFUNDED");
    expect(orderRow(orderId)).toEqual({ status: "CANCELLED", payment_status: "REFUND_PENDING" });
  });

  it("marks an order refund pending only when a refund was really queued", async () => {
    const orderId = placeOrder();
    // Unpaid: cancelling it queues no refund.
    cancelOrder(buyer(), { orderId, reason: "Changed my mind" }, db);
    expect(orderRow(orderId).payment_status).not.toBe("REFUND_PENDING");
    expect((db.prepare("SELECT COUNT(*) AS c FROM refunds").get() as { c: number }).c).toBe(0);
  });
});

describe("P3-10 a send-path failure never undoes a success", () => {
  it("leaves a payout succeeded when its success arrived while the send call was failing", async () => {
    await approvedNumber(sellerA);
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await handOver(so.id, sellerA);
    await buyerConfirm(buyer(), so.id, db);
    hooks.beforeSendThrow = (transferId) => {
      db.prepare("UPDATE payouts SET status = 'SUCCEEDED', completed_at = ? WHERE id = ?").run(new Date().toISOString(), transferId);
    };
    await sendQueuedMoney(db);
    const payout = db.prepare("SELECT status, failure_reason FROM payouts").get() as { status: string; failure_reason: string | null };
    expect(payout).toEqual({ status: "SUCCEEDED", failure_reason: null });
    expect(auditFor("payout.failed")).toHaveLength(0);
  });
});

describe("P3-11 money webhooks must state the amount and currency", () => {
  it("rejects a payout success with no amount, no currency or the wrong amount", async () => {
    await approvedNumber(sellerA);
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await handOver(so.id, sellerA);
    await buyerConfirm(buyer(), so.id, db);
    await sendQueuedMoney(db);
    const payout = db.prepare("SELECT * FROM payouts").get() as Record<string, unknown>;
    const reference = String(payout.provider_reference);
    const amount = Number(payout.amount_minor);

    expect(() => rawWebhook({ type: "payout.succeeded", reference, currency: "TZS" })).toThrow(/amount and the currency/i);
    expect(() => rawWebhook({ type: "payout.succeeded", reference, amount })).toThrow(/amount and the currency/i);
    expect(() => rawWebhook({ type: "payout.succeeded", reference, amount: amount + 1, currency: "TZS" })).toThrow(/amount/i);
    expect(() => rawWebhook({ type: "payout.failed", reference, amount: amount + 1, currency: "TZS" })).toThrow(/amount/i);
    expect((db.prepare("SELECT status FROM payouts").get() as { status: string }).status).toBe("SENT");
    const rejected = db.prepare("SELECT payload_summary FROM money_events").all() as { payload_summary: string }[];
    expect(rejected).toHaveLength(4);
    expect(rejected.every((row) => JSON.parse(row.payload_summary).rejected)).toBe(true);

    rawWebhook({ type: "payout.succeeded", reference, amount, currency: "TZS" });
    expect((db.prepare("SELECT status FROM payouts").get() as { status: string }).status).toBe("SUCCEEDED");
  });
});

describe("P3-12 releasing money before a handover needs a second confirmation", () => {
  it("refuses an early release without the confirmation, and allows a normal one after handover", async () => {
    const orderId = paidOrder([sellerA, sellerB]);
    const soA = sellerOrderFor(orderId, sellerA);
    const soB = sellerOrderFor(orderId, sellerB);
    await accept(soA.id, sellerA);
    await expect(buyerConfirm(buyer(), soA.id, db)).rejects.toThrow(/not received these items/i);
    expect(holdFor(soA.id).status).toBe("HELD");
    await buyerConfirm(buyer(), soA.id, db, { early: true });
    expect(holdFor(soA.id).status).toBe("RELEASED");
    expect(auditFor("hold.buyer_confirmed", soA.id)).toEqual([expect.objectContaining({ beforeHandover: true })]);

    await handOver(soB.id, sellerB);
    await buyerConfirm(buyer(), soB.id, db);
    expect(holdFor(soB.id).status).toBe("RELEASED");
  });
});

describe("P3-13 couriers act only on their own deliveries", () => {
  it("refuses a courier who is not assigned, and accepts the assigned one", async () => {
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    const seller = actorFor(db, sellerA.userId);
    await accept(so.id, sellerA);
    const delivery = db.prepare("SELECT id FROM deliveries WHERE seller_order_id = ?").get(so.id) as { id: string };
    const assigned = actorFor(db, createUser(db, { roles: ["COURIER"], name: "Assigned Rider" }).id);
    const other = actorFor(db, createUser(db, { roles: ["COURIER"], name: "Other Rider" }).id);
    const code = String(holdFor(so.id).handover_code);

    await expect(
      updateDeliveryStatus(seller, { deliveryId: delivery.id, status: "BOOKED", courierName: "Rider", courierUserId: customerId }, db),
    ).rejects.toThrow(/courier account/i);
    await updateDeliveryStatus(
      seller,
      { deliveryId: delivery.id, status: "BOOKED", courierName: "Rider", courierUserId: assigned.id },
      db,
    );
    await expect(updateDeliveryStatus(other, { deliveryId: delivery.id, status: "PICKED_UP" }, db)).rejects.toMatchObject({
      status: 403,
    });
    await expect(confirmHandover(other, { sellerOrderId: so.id, code }, db)).rejects.toMatchObject({ status: 403 });
    expect(holdFor(so.id).handover_attempts).toBe(0);

    await updateDeliveryStatus(assigned, { deliveryId: delivery.id, status: "PICKED_UP" }, db);
    await expect(
      updateDeliveryStatus(assigned, { deliveryId: delivery.id, status: "IN_TRANSIT", courierUserId: other.id }, db),
    ).rejects.toThrow(/assign the courier/i);
    await confirmHandover(assigned, { sellerOrderId: so.id, code }, db);
    expect(holdFor(so.id).handover_method).toBe("CODE");
  });
});

describe("P3-17 money decisions happen once", () => {
  it("lets a payout number, a dispute and a retry be decided only once", async () => {
    const seller = actorFor(db, sellerA.userId);
    const { id } = await submitPayoutAccount(seller, { msisdn: "0754 000 111", accountName: "Kilima Gems Owner" }, db);
    await decidePayoutAccount(admin(), { accountId: id, approve: true, note: "Name matches the verified ID" }, db);
    await expect(
      decidePayoutAccount(admin(), { accountId: id, approve: false, note: "Second decision on the same number" }, db),
    ).rejects.toThrow(/already decided/i);

    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await handOver(so.id, sellerA);
    const { disputeId } = await openDispute(
      buyer(),
      { sellerOrderId: so.id, reason: "FAKE_OR_WRONG", description: "The stone is glass, not tanzanite." },
      db,
    );
    await resolveDispute(admin(), { disputeId, outcome: "REFUND", note: "Lab report confirms it is glass" }, db);
    await expect(
      resolveDispute(admin(), { disputeId, outcome: "RELEASE", note: "A second admin deciding the same report" }, db),
    ).rejects.toThrow(/already decided/i);
    expect((db.prepare("SELECT COUNT(*) AS c FROM refunds").get() as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM payouts").get() as { c: number }).c).toBe(0);

    hooks.beforeSendThrow = () => undefined;
    await sendQueuedMoney(db);
    const refund = db.prepare("SELECT id FROM refunds").get() as { id: string };
    retryTransfer(admin(), { kind: "REFUND", id: refund.id, note: "Network is back" }, db);
    expect(() => retryTransfer(admin(), { kind: "REFUND", id: refund.id, note: "Network is back" }, db)).toThrow(/only a failed/i);
  });
});

describe("P3-02 marking an order paid by hand", () => {
  it("is refused unless the test-only setting is on", () => {
    const orderId = placeOrder();
    const input = { orderId, providerReference: "BANK-123", note: "Bank transfer seen on the statement" };
    expect(() => reconcileManually(admin(), input, db)).toThrow(/turned off/i);
    expect(orderRow(orderId).status).toBe("PENDING_PAYMENT");

    process.env.MANUAL_RECONCILIATION_ENABLED = "true";
    resetConfigCache();
    reconcileManually(admin(), input, db);
    expect(orderRow(orderId).status).toBe("PAID");
  });
});

describe("P3-08 the paying number is kept for refunds", () => {
  it("stores the number the provider reports and passes it on the refund", async () => {
    const { orderId, payment } = await paidViaProvider([sellerA], "0765 432 100");
    const row = db.prepare("SELECT payer_msisdn FROM payments WHERE id = ?").get(payment.id) as { payer_msisdn: string };
    expect(row.payer_msisdn).toBe("+255765432100");
    const so = sellerOrderFor(orderId, sellerA);
    await updateSellerOrderStatus(actorFor(db, sellerA.userId), { sellerOrderId: so.id, status: "REJECTED" }, db);
    const refund = db.prepare("SELECT msisdn FROM refunds WHERE order_id = ?").get(orderId) as { msisdn: string };
    expect(refund.msisdn).toBe("+255765432100");
  });
});
