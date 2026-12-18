import { beforeEach, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import type { Db } from "@/lib/db";
import { addToCart } from "@/lib/modules/cart";
import { checkout, confirmReceipt, getOrderForActor, settleOrderAsPaid, updateSellerOrderStatus } from "@/lib/modules/orders";
import { updateDeliveryStatus } from "@/lib/modules/delivery";
import { handlePaymentWebhook, initiatePayment } from "@/lib/modules/payments";
import {
  buyerConfirm,
  confirmHandover,
  decidePayoutAccount,
  getAdminMoney,
  normaliseMsisdn,
  openDispute,
  resolveDispute,
  retryTransfer,
  runAcceptanceTimeouts,
  runAutoRelease,
  sendQueuedMoney,
  submitPayoutAccount,
} from "@/lib/modules/escrow";
import { setSetting } from "@/lib/settings";
import {
  actorFor,
  createAddress,
  createCategory,
  createProduct,
  createSeller,
  createUser,
  freshDb,
} from "../helpers/db";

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

const buyer = () => actorFor(db, customerId);
const admin = () => actorFor(db, adminId);

function paidOrder(sellers: ReturnType<typeof createSeller>[] = [sellerA]) {
  for (const seller of sellers) {
    const product = createProduct(db, { wingerId: seller.wingerId, categoryId, priceMinor: 1_000_000, quantity: 3 });
    addToCart(buyer(), { productId: product.id, quantity: 1 }, db);
  }
  const result = checkout(buyer(), { addressId, deliveryMethod: "DELIVERY", idempotencyKey: crypto.randomUUID() }, db);
  settleOrderAsPaid(result.orderId, db);
  return result.orderId;
}

/** An order paid through the (sandbox) provider, so a refund has a payment to go back to. */
async function paidViaProvider() {
  const product = createProduct(db, { wingerId: sellerA.wingerId, categoryId, priceMinor: 1_000_000, quantity: 3 });
  addToCart(buyer(), { productId: product.id, quantity: 1 }, db);
  const result = checkout(buyer(), { addressId, deliveryMethod: "DELIVERY", idempotencyKey: crypto.randomUUID() }, db);
  const payment = await initiatePayment(buyer(), result.orderId, db);
  webhook("payment.succeeded", String(payment.providerReference), payment.amountMinor);
  return result.orderId;
}

function sellerOrderFor(orderId: string, seller: ReturnType<typeof createSeller>) {
  return db
    .prepare("SELECT id FROM seller_orders WHERE order_id = ? AND winger_id = ?")
    .get(orderId, seller.wingerId) as { id: string };
}

function holdFor(sellerOrderId: string) {
  return db.prepare("SELECT * FROM escrow_holds WHERE seller_order_id = ?").get(sellerOrderId) as Record<string, unknown>;
}

async function accept(sellerOrderId: string, seller: ReturnType<typeof createSeller>) {
  await updateSellerOrderStatus(actorFor(db, seller.userId), { sellerOrderId, status: "ACCEPTED" }, db);
}

async function handOver(sellerOrderId: string, seller: ReturnType<typeof createSeller>) {
  await accept(sellerOrderId, seller);
  const code = String(holdFor(sellerOrderId).handover_code);
  await confirmHandover(actorFor(db, seller.userId), { sellerOrderId, code }, db);
}

function approvedNumber(seller: ReturnType<typeof createSeller>) {
  return submitPayoutAccount(actorFor(db, seller.userId), { msisdn: "0712 345 678", accountName: "Test Winger" }, db).then(
    async ({ id }) => {
      await decidePayoutAccount(admin(), { accountId: id, approve: true, note: "Name matches the verified ID card" }, db);
      db.prepare("UPDATE payout_accounts SET usable_after = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), id);
      return id;
    },
  );
}

function webhook(type: string, reference: string, amount: number, id = `evt_${crypto.randomUUID()}`) {
  const body = JSON.stringify({ id, type, reference, amount, currency: "TZS" });
  return handlePaymentWebhook("HMAC_SANDBOX", body, sign(body), db);
}

describe("payment hold", () => {
  it("splits the payment into holds that add up to the amount paid", () => {
    const orderId = paidOrder([sellerA, sellerB]);
    const order = db.prepare("SELECT grand_total_minor FROM orders WHERE id = ?").get(orderId) as { grand_total_minor: number };
    const holds = db.prepare("SELECT gross_minor, handover_code, status FROM escrow_holds WHERE order_id = ?").all(orderId) as {
      gross_minor: number;
      handover_code: string;
      status: string;
    }[];
    expect(holds).toHaveLength(2);
    expect(holds.reduce((sum, h) => sum + h.gross_minor, 0)).toBe(order.grand_total_minor);
    for (const hold of holds) {
      expect(hold.status).toBe("HELD");
      expect(hold.handover_code).toMatch(/^\d{4}$/);
    }
    // Paying twice (a replayed confirmation) never creates more holds.
    settleOrderAsPaid(orderId, db);
    expect((db.prepare("SELECT COUNT(*) AS c FROM escrow_holds").get() as { c: number }).c).toBe(2);
  });

  it("shows the handover code to the buyer only", async () => {
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    const buyerView = getOrderForActor(buyer(), orderId, db);
    const sellerView = getOrderForActor(actorFor(db, sellerA.userId), orderId, db);
    expect(buyerView.sellerOrders[0].hold?.handoverCode).toBe(String(holdFor(so.id).handover_code));
    expect(sellerView.sellerOrders[0].hold?.handoverCode).toBeNull();
  });

  it("releases only that Winger's hold when the buyer says it's right", async () => {
    const orderId = paidOrder([sellerA, sellerB]);
    const soA = sellerOrderFor(orderId, sellerA);
    const soB = sellerOrderFor(orderId, sellerB);
    await accept(soA.id, sellerA);
    await accept(soB.id, sellerB);
    await buyerConfirm(buyer(), soA.id, db, { early: true });
    expect(holdFor(soA.id).status).toBe("RELEASED");
    expect(holdFor(soB.id).status).toBe("HELD");
    const payouts = db.prepare("SELECT hold_id, amount_minor FROM payouts").all() as { hold_id: string; amount_minor: number }[];
    expect(payouts).toHaveLength(1);
    expect(payouts[0].hold_id).toBe(holdFor(soA.id).id);
    expect(payouts[0].amount_minor).toBe(Number(holdFor(soA.id).gross_minor));
  });

  it("auto-releases when the checking window ends, and running the job twice pays once", async () => {
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await handOver(so.id, sellerA);
    const hold = holdFor(so.id);
    const hours = (new Date(String(hold.release_after)).getTime() - new Date(String(hold.handed_over_at)).getTime()) / 3_600_000;
    expect(hours).toBe(72);

    expect(runAutoRelease(db).released).toBe(0);
    const later = new Date(Date.now() + 73 * 3_600_000);
    expect(runAutoRelease(db, later).released).toBe(1);
    expect(runAutoRelease(db, later).released).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS c FROM payouts").get() as { c: number }).c).toBe(1);
    expect(holdFor(so.id).status).toBe("RELEASED");
    const order = db.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string };
    expect(order.status).toBe("COMPLETED");
  });

  it("gives gemstones with an approved certificate a 7-day window", async () => {
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    const item = db.prepare("SELECT product_id FROM order_items WHERE seller_order_id = ?").get(so.id) as { product_id: string };
    db.prepare(
      `INSERT INTO authenticity_certificates (id, product_id, object_key, certificate_no, issuer, status, created_at)
       VALUES (?, ?, 'private/test/cert.pdf', 'CERT-1', 'Test Lab', 'APPROVED', ?)`,
    ).run(crypto.randomUUID(), item.product_id, new Date().toISOString());
    await handOver(so.id, sellerA);
    const hold = holdFor(so.id);
    const hours = (new Date(String(hold.release_after)).getTime() - new Date(String(hold.handed_over_at)).getTime()) / 3_600_000;
    expect(hours).toBe(168);
  });

  it("freezes the hold on a dispute so auto-release skips it", async () => {
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await handOver(so.id, sellerA);
    const { decideBy } = await openDispute(
      buyer(),
      { sellerOrderId: so.id, reason: "FAKE_OR_WRONG", description: "The stone is glass, not tanzanite." },
      db,
    );
    expect(new Date(decideBy).getTime()).toBeGreaterThan(Date.now());
    expect(holdFor(so.id).status).toBe("DISPUTED");
    expect(runAutoRelease(db, new Date(Date.now() + 30 * 86_400_000)).released).toBe(0);
    expect(holdFor(so.id).status).toBe("DISPUTED");
    await expect(buyerConfirm(buyer(), so.id, db)).rejects.toThrow(/decide/i);
    expect(() => confirmReceipt(buyer(), orderId, db)).toThrow(/still being decided/i);
  });

  it("splits a part refund correctly and audits it", async () => {
    setSetting("platform.commission_bps", "1000", adminId, db); // 10% fee for this test
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await handOver(so.id, sellerA);
    const { disputeId } = await openDispute(
      buyer(),
      { sellerOrderId: so.id, reason: "DAMAGED", description: "One bead is cracked on arrival." },
      db,
    );
    const hold = holdFor(so.id);
    expect(hold.gross_minor).toBe(1_500_000);
    expect(hold.fee_minor).toBe(100_000);

    const result = await resolveDispute(
      admin(),
      { disputeId, outcome: "SPLIT", refundMinor: 500_000, note: "Cracked bead confirmed from the photos" },
      db,
    );
    expect(result.refundMinor).toBe(500_000);
    const after = holdFor(so.id);
    expect(after.status).toBe("SPLIT");
    const fee = Math.round((100_000 * 1_000_000) / 1_500_000);
    expect(after.payout_minor).toBe(1_000_000 - fee);
    expect(Number(after.refund_minor) + Number(after.payout_minor) + fee).toBe(1_500_000);
    const refund = db.prepare("SELECT amount_minor FROM refunds WHERE hold_id = ?").get(hold.id) as { amount_minor: number };
    const payout = db.prepare("SELECT amount_minor FROM payouts WHERE hold_id = ?").get(hold.id) as { amount_minor: number };
    expect(refund.amount_minor).toBe(500_000);
    expect(payout.amount_minor).toBe(1_000_000 - fee);
    const audit = db
      .prepare("SELECT metadata FROM audit_logs WHERE action = 'dispute.resolved' AND entity_id = ?")
      .get(disputeId) as { metadata: string };
    expect(JSON.parse(audit.metadata)).toMatchObject({ outcome: "SPLIT", refundMinor: 500_000 });
    await expect(
      resolveDispute(admin(), { disputeId, outcome: "REFUND", note: "Trying to decide it a second time" }, db),
    ).rejects.toThrow(/already decided/i);
  });

  it("refunds the buyer in full when the Winger does not accept within 24 hours", () => {
    const orderId = paidOrder();
    expect(runAcceptanceTimeouts(db)).toBe(0);
    db.prepare("UPDATE orders SET paid_at = ? WHERE id = ?").run(new Date(Date.now() - 25 * 3_600_000).toISOString(), orderId);
    expect(runAcceptanceTimeouts(db)).toBe(1);
    expect(runAcceptanceTimeouts(db)).toBe(0);
    const order = db.prepare("SELECT status, payment_status, grand_total_minor FROM orders WHERE id = ?").get(orderId) as {
      status: string;
      payment_status: string;
      grand_total_minor: number;
    };
    expect(order.status).toBe("CANCELLED");
    expect(order.payment_status).toBe("REFUND_PENDING");
    const refunds = db.prepare("SELECT amount_minor FROM refunds WHERE order_id = ?").all(orderId) as { amount_minor: number }[];
    expect(refunds).toHaveLength(1);
    expect(refunds[0].amount_minor).toBe(order.grand_total_minor);
  });

  it("refunds the held money when the Winger rejects the order", async () => {
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await updateSellerOrderStatus(actorFor(db, sellerA.userId), { sellerOrderId: so.id, status: "REJECTED" }, db);
    expect(holdFor(so.id).status).toBe("REFUNDED");
  });

  it("does not let anyone mark items delivered without the code or the buyer's tap", async () => {
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    const seller = actorFor(db, sellerA.userId);
    await accept(so.id, sellerA);
    const delivery = db.prepare("SELECT id FROM deliveries WHERE seller_order_id = ?").get(so.id) as { id: string };
    const courier = actorFor(db, createUser(db, { roles: ["COURIER"], name: "Courier" }).id);
    await updateDeliveryStatus(
      seller,
      { deliveryId: delivery.id, status: "BOOKED", courierName: "Rider", courierUserId: courier.id },
      db,
    );
    for (const status of ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"] as const) {
      await updateDeliveryStatus(seller, { deliveryId: delivery.id, status }, db);
    }
    await expect(updateDeliveryStatus(seller, { deliveryId: delivery.id, status: "DELIVERED" }, db)).rejects.toThrow(
      /handover code/i,
    );
    await expect(updateDeliveryStatus(courier, { deliveryId: delivery.id, status: "DELIVERED" }, db)).rejects.toThrow(
      /handover code/i,
    );

    const code = String(holdFor(so.id).handover_code);
    const wrong = code === "0000" ? "1111" : "0000";
    await expect(confirmHandover(seller, { sellerOrderId: so.id, code: wrong }, db)).rejects.toThrow(/not right/i);
    expect(holdFor(so.id).handover_attempts).toBe(1);
    expect(holdFor(so.id).handed_over_at).toBeNull();

    await confirmHandover(courier, { sellerOrderId: so.id, code }, db);
    const row = db
      .prepare("SELECT d.status AS d, so.status AS s FROM deliveries d JOIN seller_orders so ON so.id = d.seller_order_id WHERE so.id = ?")
      .get(so.id) as { d: string; s: string };
    expect(row).toEqual({ d: "DELIVERED", s: "FULFILLED" });
    expect(holdFor(so.id).handover_method).toBe("CODE");
  });

  it("blocks marking a collection done without the code", async () => {
    const product = createProduct(db, { wingerId: sellerA.wingerId, categoryId, priceMinor: 1_000_000, quantity: 3 });
    addToCart(buyer(), { productId: product.id, quantity: 1 }, db);
    const result = checkout(buyer(), { addressId, deliveryMethod: "PICKUP", idempotencyKey: crypto.randomUUID() }, db);
    settleOrderAsPaid(result.orderId, db);
    const so = sellerOrderFor(result.orderId, sellerA);
    const seller = actorFor(db, sellerA.userId);
    await accept(so.id, sellerA);
    await updateSellerOrderStatus(seller, { sellerOrderId: so.id, status: "READY" }, db);
    await expect(updateSellerOrderStatus(seller, { sellerOrderId: so.id, status: "FULFILLED" }, db)).rejects.toThrow(
      /handover code/i,
    );
  });

  it("ignores a repeated payout or refund webhook", async () => {
    await approvedNumber(sellerA);
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await accept(so.id, sellerA);
    await buyerConfirm(buyer(), so.id, db, { early: true });
    expect((await sendQueuedMoney(db)).sent).toBe(1);
    const payout = db.prepare("SELECT * FROM payouts").get() as Record<string, unknown>;
    expect(payout.status).toBe("SENT");
    expect(payout.msisdn).toBe("+255712345678");

    const first = webhook("payout.succeeded", String(payout.provider_reference), Number(payout.amount_minor), "evt_payout_1");
    expect(first.duplicate).toBe(false);
    const replay = webhook("payout.succeeded", String(payout.provider_reference), Number(payout.amount_minor), "evt_payout_1");
    expect(replay.duplicate).toBe(true);
    const lateFailure = webhook("payout.failed", String(payout.provider_reference), Number(payout.amount_minor));
    expect(lateFailure.transferStatus).toBe("SUCCEEDED");
    expect((db.prepare("SELECT status FROM payouts").get() as { status: string }).status).toBe("SUCCEEDED");
    expect((await sendQueuedMoney(db)).sent).toBe(0);

    // Refund side: reject a second order and confirm its refund twice.
    const second = await paidViaProvider();
    const so2 = sellerOrderFor(second, sellerA);
    await updateSellerOrderStatus(actorFor(db, sellerA.userId), { sellerOrderId: so2.id, status: "REJECTED" }, db);
    await sendQueuedMoney(db);
    const refund = db.prepare("SELECT * FROM refunds WHERE order_id = ?").get(second) as Record<string, unknown>;
    expect(refund.status).toBe("SENT");
    webhook("refund.succeeded", String(refund.provider_reference), Number(refund.amount_minor), "evt_refund_1");
    expect(webhook("refund.succeeded", String(refund.provider_reference), Number(refund.amount_minor), "evt_refund_1").duplicate).toBe(
      true,
    );
    const order = db.prepare("SELECT payment_status FROM orders WHERE id = ?").get(second) as { payment_status: string };
    expect(order.payment_status).toBe("REFUNDED");
  });

  it("sends a failed payout to the admin queue and retries it without paying twice", async () => {
    await approvedNumber(sellerA);
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await accept(so.id, sellerA);
    await buyerConfirm(buyer(), so.id, db, { early: true });
    await sendQueuedMoney(db);
    const payout = db.prepare("SELECT * FROM payouts").get() as Record<string, unknown>;
    const reference = String(payout.provider_reference);
    webhook("payout.failed", reference, Number(payout.amount_minor));
    expect(getAdminMoney(db).failedPayouts.map((p) => p.id)).toEqual([payout.id]);

    retryTransfer(admin(), { kind: "PAYOUT", id: String(payout.id), note: "Network was down" }, db);
    await sendQueuedMoney(db);
    const retried = db.prepare("SELECT * FROM payouts WHERE id = ?").get(String(payout.id)) as Record<string, unknown>;
    expect(retried.status).toBe("SENT");
    expect(retried.provider_reference).toBe(reference);
    expect(retried.attempts).toBe(2);
    webhook("payout.succeeded", reference, Number(payout.amount_minor));
    expect(getAdminMoney(db).failedPayouts).toHaveLength(0);
    expect(() => retryTransfer(admin(), { kind: "PAYOUT", id: String(payout.id), note: "Again please" }, db)).toThrow(
      /only a failed/i,
    );
    expect((db.prepare("SELECT COUNT(*) AS c FROM payouts").get() as { c: number }).c).toBe(1);
  });

  it("does not use a new payout number until it is approved and the wait has passed", async () => {
    const seller = actorFor(db, sellerA.userId);
    const { id } = await submitPayoutAccount(seller, { msisdn: "+255 754 000 111", accountName: "Kilima Gems Owner" }, db);
    const orderId = paidOrder();
    const so = sellerOrderFor(orderId, sellerA);
    await accept(so.id, sellerA);
    await buyerConfirm(buyer(), so.id, db, { early: true });
    expect((db.prepare("SELECT status FROM payouts").get() as { status: string }).status).toBe("AWAITING_ACCOUNT");

    // Not usable before approval, even after the wait.
    runAutoRelease(db, new Date(Date.now() + 100 * 3_600_000));
    expect((db.prepare("SELECT status FROM payouts").get() as { status: string }).status).toBe("AWAITING_ACCOUNT");

    await expect(decidePayoutAccount(seller, { accountId: id, approve: true, note: "Approving my own number" }, db)).rejects.toThrow();
    const { usableAfter } = await decidePayoutAccount(admin(), { accountId: id, approve: true, note: "Name matches the verified ID" }, db);
    expect((new Date(String(usableAfter)).getTime() - Date.now()) / 3_600_000).toBeGreaterThan(47.9);

    runAutoRelease(db, new Date(Date.now() + 47 * 3_600_000));
    expect((db.prepare("SELECT status FROM payouts").get() as { status: string }).status).toBe("AWAITING_ACCOUNT");
    runAutoRelease(db, new Date(Date.now() + 49 * 3_600_000));
    const payout = db.prepare("SELECT status, msisdn FROM payouts").get() as { status: string; msisdn: string };
    expect(payout).toEqual({ status: "QUEUED", msisdn: "+255754000111" });
  });

  it("accepts only Tanzanian mobile numbers", () => {
    expect(normaliseMsisdn("0712 345 678")).toBe("+255712345678");
    expect(normaliseMsisdn("255 612 345 678")).toBe("+255612345678");
    expect(normaliseMsisdn("+1 202 555 0100")).toBeNull();
    expect(normaliseMsisdn("0812345678")).toBeNull();
  });
});
