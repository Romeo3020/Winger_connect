import { randomInt } from "node:crypto";
import { addHours, getDb, newId, nowIso, type Db } from "@/lib/db";
import { safeEqual } from "@/lib/crypto";
import { errors } from "@/lib/errors";
import type { Actor } from "@/lib/auth/session";
import { hasRole, requireAdminTwoFactor } from "@/lib/auth/guards";
import { logAudit } from "@/lib/audit";
import { notifySafely } from "@/lib/providers/notifications";
import {
  getPaymentProvider,
  paymentProviderStatus,
  type NormalizedWebhookEvent,
} from "@/lib/providers/payment";
import { assertOwnedObjectKey } from "@/lib/providers/storage";
import { getNumberSetting } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { getSellerByUserId, isSellerApproved } from "@/lib/modules/sellers";
import { releaseReservations, rollupOrderStatus } from "@/lib/modules/orders";

/**
 * Payment hold (phase 1).
 *
 * The buyer's payment is split into one hold per Winger (seller order) when the
 * order is paid. A hold is released to the Winger only when the buyer has the
 * item (handover code, or the buyer's own "It's right") and the checking window
 * has ended, or when an admin decides a dispute. Refunds go back to the buyer
 * when the Winger does not accept in time, rejects, or loses a dispute.
 *
 * Money only leaves through payout and refund rows. Each row is sent once to
 * the provider by sendQueuedMoney() and confirmed by a signed webhook; a row's
 * provider reference is fixed by its own id, so a retry can never pay twice.
 */

export type HoldStatus = "HELD" | "DISPUTED" | "RELEASED" | "REFUNDED" | "SPLIT";
export type DisputeReason = "NOT_RECEIVED" | "NOT_AS_DESCRIBED" | "FAKE_OR_WRONG" | "DAMAGED" | "OTHER";
export type DisputeOutcome = "REFUND" | "RELEASE" | "SPLIT";

export const MAX_HANDOVER_ATTEMPTS = 5;
const SETTLED: HoldStatus[] = ["RELEASED", "REFUNDED", "SPLIT"];
const DEV_PROVIDER = "DEVELOPMENT_SIMULATOR";

interface HoldRow {
  id: string;
  seller_order_id: string;
  order_id: string;
  winger_id: string;
  gross_minor: number;
  fee_minor: number;
  currency: string;
  status: HoldStatus;
  handover_code: string;
  handover_attempts: number;
  handed_over_at: string | null;
  handover_method: string | null;
  release_after: string | null;
  payout_minor: number;
  refund_minor: number;
  settled_at: string | null;
  settled_reason: string | null;
}

function holdById(holdId: string, db: Db): HoldRow | undefined {
  return db.prepare("SELECT * FROM escrow_holds WHERE id = ?").get(holdId) as HoldRow | undefined;
}

export function getHoldBySellerOrder(sellerOrderId: string, db: Db = getDb()): HoldRow | undefined {
  return db.prepare("SELECT * FROM escrow_holds WHERE seller_order_id = ?").get(sellerOrderId) as
    | HoldRow
    | undefined;
}

function newHandoverCode(): string {
  return String(randomInt(0, 10_000)).padStart(4, "0");
}

function actorRole(actor: Actor): string {
  return actor.roles.join(",");
}

/** Adds whole working days (Monday to Friday) to a date. */
export function addWorkingDays(days: number, from: Date = new Date()): string {
  const date = new Date(from.getTime());
  let added = 0;
  while (added < days) {
    date.setUTCDate(date.getUTCDate() + 1);
    const day = date.getUTCDay();
    if (day !== 0 && day !== 6) added += 1;
  }
  return date.toISOString();
}

// ---------------------------------------------------------------------------
// Creating holds
// ---------------------------------------------------------------------------

/**
 * Called inside the transaction that marks an order paid. One hold per seller
 * order; the holds always add up to exactly what the buyer paid.
 */
export function createHoldsForOrder(orderId: string, db: Db = getDb()): void {
  const order = db.prepare("SELECT grand_total_minor, currency FROM orders WHERE id = ?").get(orderId) as
    | { grand_total_minor: number; currency: string }
    | undefined;
  if (!order) throw errors.notFound("Order not found.");
  const sellerOrders = db
    .prepare(
      "SELECT id, winger_id, subtotal_minor, delivery_fee_minor, commission_minor FROM seller_orders WHERE order_id = ? ORDER BY created_at, id",
    )
    .all(orderId) as {
    id: string;
    winger_id: string;
    subtotal_minor: number;
    delivery_fee_minor: number;
    commission_minor: number;
  }[];
  if (sellerOrders.length === 0) return;

  const grosses = sellerOrders.map((so) => so.subtotal_minor + so.delivery_fee_minor);
  // Any order-level difference (for example a discount) is taken from the last
  // hold so the holds never add up to more or less than the payment.
  const difference = order.grand_total_minor - grosses.reduce((sum, value) => sum + value, 0);
  grosses[grosses.length - 1] = Math.max(0, grosses[grosses.length - 1] + difference);

  const timestamp = nowIso();
  sellerOrders.forEach((so, index) => {
    const gross = grosses[index];
    db.prepare(
      `INSERT OR IGNORE INTO escrow_holds
         (id, seller_order_id, order_id, winger_id, gross_minor, fee_minor, currency, status, handover_code, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'HELD', ?, ?, ?)`,
    ).run(
      newId(),
      so.id,
      orderId,
      so.winger_id,
      gross,
      Math.min(so.commission_minor, gross),
      order.currency,
      newHandoverCode(),
      timestamp,
      timestamp,
    );
  });
}

// ---------------------------------------------------------------------------
// Handover and the checking window
// ---------------------------------------------------------------------------

function checkingWindowHours(sellerOrderId: string, db: Db): number {
  const certified = db
    .prepare(
      `SELECT 1 FROM order_items oi
         JOIN authenticity_certificates c ON c.product_id = oi.product_id
        WHERE oi.seller_order_id = ? AND c.status = 'APPROVED'
        LIMIT 1`,
    )
    .get(sellerOrderId);
  const hours = certified
    ? getNumberSetting("hold.certified_window_hours", db) || 168
    : getNumberSetting("hold.check_window_hours", db) || 72;
  return Math.max(1, hours);
}

/**
 * Starts the checking window on a hold. Only the hold changes here; the caller
 * records the matching seller order and delivery change in the same transaction.
 */
export function startCheckingWindow(
  db: Db,
  hold: HoldRow,
  method: "CODE" | "BUYER_CONFIRMED" | "ADMIN",
  at: Date = new Date(),
): string {
  const releaseAfter = addHours(checkingWindowHours(hold.seller_order_id, db), at);
  db.prepare(
    `UPDATE escrow_holds SET handed_over_at = ?, handover_method = ?, release_after = ?, updated_at = ?
      WHERE id = ? AND handed_over_at IS NULL`,
  ).run(at.toISOString(), method, releaseAfter, at.toISOString(), hold.id);
  return releaseAfter;
}

/** Records the item as handed over: seller order fulfilled, delivery delivered. */
function recordHandover(
  db: Db,
  hold: HoldRow,
  method: "CODE" | "BUYER_CONFIRMED" | "ADMIN",
  actor: Actor,
  note?: string,
): string {
  const timestamp = nowIso();
  const releaseAfter = startCheckingWindow(db, hold, method);
  db.prepare("UPDATE seller_orders SET status = 'FULFILLED', updated_at = ? WHERE id = ?").run(
    timestamp,
    hold.seller_order_id,
  );
  const delivery = db
    .prepare("SELECT id, method, status FROM deliveries WHERE seller_order_id = ?")
    .get(hold.seller_order_id) as { id: string; method: string; status: string } | undefined;
  if (delivery && delivery.method === "DELIVERY" && delivery.status !== "DELIVERED") {
    db.prepare("UPDATE deliveries SET status = 'DELIVERED', delivered_at = ?, updated_at = ? WHERE id = ?").run(
      timestamp,
      timestamp,
      delivery.id,
    );
    db.prepare(
      `INSERT INTO delivery_events (id, delivery_id, status, actor_id, source, note, occurred_at)
       VALUES (?, ?, 'DELIVERED', ?, ?, ?, ?)`,
    ).run(
      newId(),
      delivery.id,
      actor.id,
      hasRole(actor, "ADMIN") ? "ADMIN" : "MANUAL",
      method === "CODE"
        ? "Handover confirmed with the buyer's code"
        : method === "ADMIN"
          ? `Handover confirmed by support: ${note ?? ""}`.slice(0, 500)
          : "Buyer confirmed they received it",
      timestamp,
    );
  }
  return releaseAfter;
}

export const HANDOVER_REQUIRED_MESSAGE =
  "Ask the buyer for their 4-digit handover code and enter it on this order. It is marked delivered once the code is confirmed.";

/**
 * True when this seller order may not simply be marked delivered or collected:
 * money is still held (or disputed) and no handover was recorded.
 */
export function handoverRequired(sellerOrderId: string, db: Db = getDb()): boolean {
  const hold = getHoldBySellerOrder(sellerOrderId, db);
  return Boolean(hold && (hold.status === "HELD" || hold.status === "DISPUTED") && !hold.handed_over_at);
}

/** True when this courier account is the one assigned to the seller order's delivery. */
export function isAssignedCourier(actor: Actor, sellerOrderId: string, db: Db = getDb()): boolean {
  if (!hasRole(actor, "COURIER")) return false;
  const delivery = db
    .prepare("SELECT courier_user_id FROM deliveries WHERE seller_order_id = ?")
    .get(sellerOrderId) as { courier_user_id: string | null } | undefined;
  return Boolean(delivery?.courier_user_id && delivery.courier_user_id === actor.id);
}

export async function confirmHandover(
  actor: Actor,
  input: { sellerOrderId: string; code: string },
  db: Db = getDb(),
): Promise<{ releaseAfter: string }> {
  const row = db
    .prepare(
      `SELECT so.status AS so_status, o.status AS order_status, o.customer_id, o.order_number, w.user_id AS seller_user_id, w.shop_name
         FROM seller_orders so JOIN orders o ON o.id = so.order_id
         JOIN winger_profiles w ON w.id = so.winger_id WHERE so.id = ?`,
    )
    .get(input.sellerOrderId) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound("That seller order was not found.");
  const isAdmin = hasRole(actor, "ADMIN");
  const isSeller = String(row.seller_user_id) === actor.id;
  if (!isAdmin && !isSeller && !isAssignedCourier(actor, input.sellerOrderId, db)) {
    throw errors.forbidden("Only the Winger, the courier assigned to this delivery or support can enter the code.");
  }

  const hold = getHoldBySellerOrder(input.sellerOrderId, db);
  if (!hold) throw errors.invalidState("This order has no payment hold.");
  if (hold.status !== "HELD" || hold.handed_over_at) {
    throw errors.invalidState("The handover for this order is already recorded.");
  }
  if (!["ACCEPTED", "READY"].includes(String(row.so_status))) {
    throw errors.invalidState("Accept the order before handing it over.");
  }
  if (!["PAID", "PROCESSING", "SHIPPED"].includes(String(row.order_status))) {
    throw errors.invalidState("This order is not in a state that can be handed over.");
  }
  if (hold.handover_attempts >= MAX_HANDOVER_ATTEMPTS) {
    throw errors.invalidState(
      "Too many wrong codes. The buyer can tap \"I received it\" on their order, or support can confirm the handover.",
    );
  }
  const code = input.code.trim();
  if (!/^\d{4}$/.test(code) || !safeEqual(code, hold.handover_code)) {
    db.prepare("UPDATE escrow_holds SET handover_attempts = handover_attempts + 1, updated_at = ? WHERE id = ?").run(
      nowIso(),
      hold.id,
    );
    logAudit(
      {
        actorId: actor.id,
        actorRole: actorRole(actor),
        action: "hold.handover_code_wrong",
        entityType: "seller_order",
        entityId: input.sellerOrderId,
        metadata: { attempts: hold.handover_attempts + 1 },
      },
      db,
    );
    const left = MAX_HANDOVER_ATTEMPTS - hold.handover_attempts - 1;
    throw errors.validation(
      left > 0 ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` : "That code is not right, and no tries are left.",
      { code: "Check the code with the buyer." },
    );
  }

  let releaseAfter = "";
  db.transaction(() => {
    releaseAfter = recordHandover(db, hold, "CODE", actor);
  })();
  rollupOrderStatus(hold.order_id, db);

  logAudit(
    {
      actorId: actor.id,
      actorRole: actorRole(actor),
      action: "hold.handover_confirmed",
      entityType: "seller_order",
      entityId: input.sellerOrderId,
      metadata: { holdId: hold.id, releaseAfter },
    },
    db,
  );
  await notifySafely(
    {
      userId: String(row.customer_id),
      channel: "IN_APP",
      templateKey: "hold.handover_confirmed",
      subject: `You have your items from ${String(row.shop_name)}`,
      body: `Your payment stays held while you check the items. If something is wrong, report it on order ${String(row.order_number)} before the checking time ends. Otherwise the Winger is paid automatically.`,
    },
    db,
  );
  return { releaseAfter };
}

/**
 * The buyer says the item is right. If no handover was recorded yet, this also
 * records it. The hold is released straight away.
 */
export const EARLY_CONFIRM_MESSAGE =
  "You have not received these items yet. Confirming now pays the Winger straight away, and the money cannot be held again. Confirm again only if you really have the items.";

export async function buyerConfirm(
  actor: Actor,
  sellerOrderId: string,
  db: Db = getDb(),
  options: { early?: boolean } = {},
): Promise<void> {
  const row = db
    .prepare(
      `SELECT so.status AS so_status, o.customer_id, o.order_number, w.user_id AS seller_user_id
         FROM seller_orders so JOIN orders o ON o.id = so.order_id
         JOIN winger_profiles w ON w.id = so.winger_id WHERE so.id = ?`,
    )
    .get(sellerOrderId) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound("That seller order was not found.");
  if (String(row.customer_id) !== actor.id) throw errors.forbidden();
  const hold = getHoldBySellerOrder(sellerOrderId, db);
  if (!hold) throw errors.invalidState("This order has no payment hold.");
  if (hold.status === "DISPUTED") {
    throw errors.invalidState("You reported a problem with this order. Our team will decide it.");
  }
  if (hold.status !== "HELD") throw errors.invalidState("The money for this order has already been settled.");
  if (!["ACCEPTED", "READY", "FULFILLED"].includes(String(row.so_status))) {
    throw errors.invalidState("The Winger has not accepted this order yet.");
  }
  // Before a handover is recorded the buyer must confirm a second time that
  // they really have the items, because the release cannot be undone.
  if (!hold.handed_over_at && options.early !== true) {
    throw errors.invalidState(EARLY_CONFIRM_MESSAGE);
  }

  db.transaction(() => {
    if (!hold.handed_over_at) recordHandover(db, hold, "BUYER_CONFIRMED", actor);
    if (!releaseHoldTx(db, hold.id, "Buyer confirmed the items are right")) {
      throw errors.invalidState("The money for this order has already been settled.");
    }
  })();
  rollupOrderStatus(hold.order_id, db);
  completeOrderIfSettled(hold.order_id, db);

  logAudit(
    {
      actorId: actor.id,
      actorRole: "CUSTOMER",
      action: "hold.buyer_confirmed",
      entityType: "seller_order",
      entityId: sellerOrderId,
      metadata: { holdId: hold.id, beforeHandover: !hold.handed_over_at },
    },
    db,
  );
  await notifySafely(
    {
      userId: String(row.seller_user_id),
      channel: "IN_APP",
      templateKey: "hold.released",
      subject: `Payment released for order ${String(row.order_number)}`,
      body: "The buyer confirmed the items are right. Your payout is on its way to your approved mobile money number.",
    },
    db,
  );
}

// ---------------------------------------------------------------------------
// Settling a hold (all *Tx functions run inside the caller's transaction)
// ---------------------------------------------------------------------------

export function usablePayoutAccount(
  wingerId: string,
  db: Db = getDb(),
  now: Date = new Date(),
): { id: string; msisdn: string } | undefined {
  return db
    .prepare(
      `SELECT id, msisdn FROM payout_accounts
        WHERE winger_id = ? AND status = 'APPROVED' AND usable_after <= ?
        ORDER BY usable_after DESC, created_at DESC LIMIT 1`,
    )
    .get(wingerId, now.toISOString()) as { id: string; msisdn: string } | undefined;
}

function insertPayout(db: Db, hold: HoldRow, amountMinor: number): void {
  const timestamp = nowIso();
  const account = usablePayoutAccount(hold.winger_id, db);
  const status = amountMinor === 0 ? "SUCCEEDED" : account ? "QUEUED" : "AWAITING_ACCOUNT";
  db.prepare(
    `INSERT INTO payouts (id, hold_id, winger_id, payout_account_id, msisdn, amount_minor, currency, status, created_at, updated_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId(),
    hold.id,
    hold.winger_id,
    account?.id ?? null,
    account?.msisdn ?? null,
    amountMinor,
    hold.currency,
    status,
    timestamp,
    timestamp,
    amountMinor === 0 ? timestamp : null,
  );
}

function insertRefund(db: Db, hold: HoldRow, amountMinor: number, reason: string): void {
  const timestamp = nowIso();
  // The payment that paid this order: a late second payment on the same order
  // is excluded, because it has its own LATE_PAYMENT refund.
  const payment = db
    .prepare(
      `SELECT p.id, p.payer_msisdn FROM payments p
        WHERE p.order_id = ? AND p.status IN ('SUCCEEDED','REFUND_PENDING','PARTIALLY_REFUNDED','REFUNDED')
          AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND r.kind = 'LATE_PAYMENT')
        ORDER BY p.paid_at DESC LIMIT 1`,
    )
    .get(hold.order_id) as { id: string; payer_msisdn: string | null } | undefined;
  db.prepare(
    `INSERT INTO refunds (id, kind, hold_id, order_id, payment_id, msisdn, amount_minor, currency, reason, status, created_at, updated_at, completed_at)
     VALUES (?, 'HOLD', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId(),
    hold.id,
    hold.order_id,
    payment?.id ?? null,
    payment?.payer_msisdn ?? null,
    amountMinor,
    hold.currency,
    reason,
    amountMinor === 0 ? "SUCCEEDED" : "QUEUED",
    timestamp,
    timestamp,
    amountMinor === 0 ? timestamp : null,
  );
}

/**
 * A payment that was confirmed after its order had closed (expired, cancelled
 * or already paid by another payment). The whole payment is queued to go back
 * to the buyer, once: a repeated confirmation finds the existing row. Returns
 * the refund id, or null if the payment is unknown.
 */
export function queueLatePaymentRefundTx(db: Db, paymentId: string, reason: string): string | null {
  const payment = db
    .prepare("SELECT id, order_id, amount_minor, currency, payer_msisdn FROM payments WHERE id = ?")
    .get(paymentId) as
    | { id: string; order_id: string; amount_minor: number; currency: string; payer_msisdn: string | null }
    | undefined;
  if (!payment) return null;
  const existing = db
    .prepare("SELECT id FROM refunds WHERE payment_id = ? AND kind = 'LATE_PAYMENT'")
    .get(paymentId) as { id: string } | undefined;
  if (existing) return existing.id;
  const id = newId();
  const timestamp = nowIso();
  db.prepare(
    `INSERT INTO refunds (id, kind, hold_id, order_id, payment_id, msisdn, amount_minor, currency, reason, status, created_at, updated_at)
     VALUES (?, 'LATE_PAYMENT', NULL, ?, ?, ?, ?, ?, ?, 'QUEUED', ?, ?)`,
  ).run(
    id,
    payment.order_id,
    payment.id,
    payment.payer_msisdn,
    payment.amount_minor,
    payment.currency,
    reason.slice(0, 300),
    timestamp,
    timestamp,
  );
  return id;
}

/** Pays the Winger the hold less the platform fee. Returns false if already settled. */
export function releaseHoldTx(db: Db, holdId: string, reason: string, from: HoldStatus[] = ["HELD"]): boolean {
  const hold = holdById(holdId, db);
  if (!hold || !from.includes(hold.status)) return false;
  const payout = hold.gross_minor - hold.fee_minor;
  const changed = db
    .prepare(
      `UPDATE escrow_holds SET status = 'RELEASED', payout_minor = ?, refund_minor = 0, settled_at = ?, settled_reason = ?, updated_at = ?
        WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`,
    )
    .run(payout, nowIso(), reason, nowIso(), holdId, ...from).changes;
  if (changed === 0) return false;
  insertPayout(db, hold, payout);
  return true;
}

/** Returns the whole hold to the buyer, delivery included. */
export function refundHoldTx(db: Db, holdId: string, reason: string, from: HoldStatus[] = ["HELD"]): boolean {
  const hold = holdById(holdId, db);
  if (!hold || !from.includes(hold.status)) return false;
  const changed = db
    .prepare(
      `UPDATE escrow_holds SET status = 'REFUNDED', refund_minor = gross_minor, payout_minor = 0, settled_at = ?, settled_reason = ?, updated_at = ?
        WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`,
    )
    .run(nowIso(), reason, nowIso(), holdId, ...from).changes;
  if (changed === 0) return false;
  insertRefund(db, hold, hold.gross_minor, reason);
  return true;
}

/**
 * Part refund after a dispute. The fee is charged only on the part released,
 * so the buyer's refund plus the Winger's payout plus the fee equals the hold.
 */
export function splitHoldTx(db: Db, holdId: string, refundMinor: number, reason: string): { payoutMinor: number; feeMinor: number } {
  const hold = holdById(holdId, db);
  if (!hold || hold.status !== "DISPUTED") throw errors.invalidState("Only a disputed hold can be split.");
  if (!Number.isInteger(refundMinor) || refundMinor <= 0 || refundMinor >= hold.gross_minor) {
    throw errors.validation("A part refund must be more than zero and less than the amount held.", {
      refundMinor: "Choose an amount between zero and the amount held.",
    });
  }
  const released = hold.gross_minor - refundMinor;
  const feeMinor = hold.gross_minor === 0 ? 0 : Math.round((hold.fee_minor * released) / hold.gross_minor);
  const payoutMinor = released - feeMinor;
  db.prepare(
    `UPDATE escrow_holds SET status = 'SPLIT', refund_minor = ?, payout_minor = ?, settled_at = ?, settled_reason = ?, updated_at = ?
      WHERE id = ? AND status = 'DISPUTED'`,
  ).run(refundMinor, payoutMinor, nowIso(), reason, nowIso(), holdId);
  insertRefund(db, hold, refundMinor, reason);
  insertPayout(db, hold, payoutMinor);
  return { payoutMinor, feeMinor };
}

/**
 * The order was cancelled (Winger rejected, did not accept, or an admin
 * cancelled). Every hold whose items were not handed over goes back to the
 * buyer; other Wingers on the order stop work on it.
 */
export function refundUnhandedHoldsTx(db: Db, orderId: string, reason: string): number {
  const holds = db
    .prepare("SELECT id FROM escrow_holds WHERE order_id = ? AND status = 'HELD' AND handed_over_at IS NULL")
    .all(orderId) as { id: string }[];
  let refunded = 0;
  for (const hold of holds) {
    if (refundHoldTx(db, hold.id, reason)) refunded += 1;
  }
  if (refunded > 0) {
    db.prepare(
      `UPDATE seller_orders SET status = 'CANCELLED', updated_at = ?
        WHERE order_id = ? AND status IN ('AWAITING_SELLER_ACCEPTANCE','ACCEPTED','READY')
          AND id IN (SELECT seller_order_id FROM escrow_holds WHERE order_id = ? AND status = 'REFUNDED')`,
    ).run(nowIso(), orderId, orderId);
  }
  return refunded;
}

/**
 * Cancels one Winger's part of an order (the Winger rejected it, did not accept
 * in time, or cancelled it). Only that Winger's hold goes back to the buyer;
 * other Wingers on the order carry on. When no part is left, the whole order
 * is cancelled. Runs inside the caller's transaction. Returns null if the
 * seller order was not in a state that can be cancelled.
 */
export function cancelSellerOrderTx(
  db: Db,
  sellerOrderId: string,
  status: "CANCELLED" | "REJECTED",
  reason: string,
): { refunded: boolean; orderCancelled: boolean } | null {
  const sellerOrder = db.prepare("SELECT order_id FROM seller_orders WHERE id = ?").get(sellerOrderId) as
    | { order_id: string }
    | undefined;
  if (!sellerOrder) return null;
  const timestamp = nowIso();
  const changed = db
    .prepare(
      `UPDATE seller_orders SET status = ?, updated_at = ?
        WHERE id = ? AND status IN ('AWAITING_SELLER_ACCEPTANCE','ACCEPTED','READY')`,
    )
    .run(status, timestamp, sellerOrderId).changes;
  if (changed === 0) return null;
  db.prepare(
    `UPDATE deliveries SET status = 'CANCELLED', updated_at = ?
      WHERE seller_order_id = ? AND status IN ('AWAITING_ASSIGNMENT','BOOKED','FAILED_ATTEMPT')`,
  ).run(timestamp, sellerOrderId);

  const hold = getHoldBySellerOrder(sellerOrderId, db);
  const refunded = Boolean(hold && !hold.handed_over_at && refundHoldTx(db, hold.id, reason));
  if (refunded) {
    db.prepare(
      "UPDATE orders SET payment_status = 'REFUND_PENDING', updated_at = ? WHERE id = ? AND payment_status = 'PAID'",
    ).run(timestamp, sellerOrder.order_id);
  }
  const remaining = (
    db
      .prepare("SELECT COUNT(*) AS c FROM seller_orders WHERE order_id = ? AND status NOT IN ('CANCELLED','REJECTED')")
      .get(sellerOrder.order_id) as { c: number }
  ).c;
  let orderCancelled = false;
  if (remaining === 0) {
    orderCancelled =
      db
        .prepare(
          `UPDATE orders SET status = 'CANCELLED', cancelled_at = COALESCE(cancelled_at, ?), cancellation_reason = COALESCE(cancellation_reason, ?), updated_at = ?
            WHERE id = ? AND status IN ('PAID','PROCESSING','SHIPPED')`,
        )
        .run(timestamp, reason, timestamp, sellerOrder.order_id).changes > 0;
    if (orderCancelled) releaseReservations(sellerOrder.order_id, db);
  }
  return { refunded, orderCancelled };
}

/**
 * Support records the handover when the buyer's code cannot be used (for
 * example it is locked after too many wrong tries). Needs two-factor sign-in
 * and a written reason, and starts the normal checking window.
 */
export async function adminConfirmHandover(
  actor: Actor,
  input: { sellerOrderId: string; reason: string },
  db: Db = getDb(),
): Promise<{ releaseAfter: string }> {
  requireAdminTwoFactor(actor);
  const reason = input.reason.trim();
  if (reason.length < 10) {
    throw errors.validation("Record how the handover was checked, in at least 10 characters.", {
      reason: "Say how you know the buyer has the items.",
    });
  }
  const row = db
    .prepare(
      `SELECT so.status AS so_status, o.customer_id, o.order_number, w.user_id AS seller_user_id
         FROM seller_orders so JOIN orders o ON o.id = so.order_id
         JOIN winger_profiles w ON w.id = so.winger_id WHERE so.id = ?`,
    )
    .get(input.sellerOrderId) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound("That seller order was not found.");
  const hold = getHoldBySellerOrder(input.sellerOrderId, db);
  if (!hold) throw errors.invalidState("This order has no payment hold.");
  if (hold.status !== "HELD" || hold.handed_over_at) {
    throw errors.invalidState("The handover for this order is already recorded or the money is settled.");
  }
  if (!["ACCEPTED", "READY"].includes(String(row.so_status))) {
    throw errors.invalidState("The Winger has not accepted this order, so it cannot be handed over.");
  }
  let releaseAfter = "";
  db.transaction(() => {
    releaseAfter = recordHandover(db, hold, "ADMIN", actor, reason);
  })();
  rollupOrderStatus(hold.order_id, db);
  logAudit(
    {
      actorId: actor.id,
      actorRole: "ADMIN",
      action: "hold.handover_confirmed_by_admin",
      entityType: "seller_order",
      entityId: input.sellerOrderId,
      metadata: { holdId: hold.id, reason, wrongCodeAttempts: hold.handover_attempts, releaseAfter },
    },
    db,
  );
  for (const userId of [String(row.customer_id), String(row.seller_user_id)]) {
    await notifySafely(
      {
        userId,
        channel: "IN_APP",
        templateKey: "hold.handover_confirmed",
        subject: `Handover recorded for order ${String(row.order_number)}`,
        body: "Support recorded that the buyer has the items. The payment stays held while the buyer checks them, and the buyer can still report a problem before the checking time ends.",
      },
      db,
    );
  }
  return { releaseAfter };
}

/** Marks the order completed once it is delivered and every hold is settled. */
export function completeOrderIfSettled(orderId: string, db: Db = getDb()): boolean {
  const order = db.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string } | undefined;
  if (!order || order.status !== "DELIVERED") return false;
  const holds = db.prepare("SELECT status FROM escrow_holds WHERE order_id = ?").all(orderId) as { status: HoldStatus }[];
  if (holds.length === 0 || !holds.every((h) => SETTLED.includes(h.status))) return false;
  db.prepare("UPDATE orders SET status = 'COMPLETED', updated_at = ? WHERE id = ? AND status = 'DELIVERED'").run(
    nowIso(),
    orderId,
  );
  logAudit({ action: "order.completed", entityType: "order", entityId: orderId, metadata: { by: "payment_hold" } }, db);
  return true;
}

/** Buyer confirmed receipt of the whole order: release every handed-over hold. */
export function releaseHandedOverHolds(orderId: string, reason: string, db: Db = getDb()): number {
  const holds = db
    .prepare("SELECT id FROM escrow_holds WHERE order_id = ? AND status = 'HELD' AND handed_over_at IS NOT NULL")
    .all(orderId) as { id: string }[];
  let released = 0;
  db.transaction(() => {
    for (const hold of holds) if (releaseHoldTx(db, hold.id, reason)) released += 1;
  })();
  return released;
}

// ---------------------------------------------------------------------------
// Scheduled jobs
// ---------------------------------------------------------------------------

/**
 * A Winger who does not accept a paid order in time: that Winger's part of the
 * order is cancelled and its hold refunded. Other Wingers on the same order
 * carry on; the order is cancelled only when no part is left. Returns the
 * number of seller orders cancelled.
 */
export function runAcceptanceTimeouts(db: Db = getDb(), now: Date = new Date()): number {
  const hours = getNumberSetting("hold.seller_accept_hours", db) || 24;
  const cutoff = new Date(now.getTime() - hours * 3_600_000).toISOString();
  const late = db
    .prepare(
      `SELECT so.id AS seller_order_id, so.order_id, o.customer_id, o.order_number, w.user_id AS seller_user_id, w.shop_name
         FROM seller_orders so JOIN orders o ON o.id = so.order_id
         JOIN winger_profiles w ON w.id = so.winger_id
        WHERE so.status = 'AWAITING_SELLER_ACCEPTANCE'
          AND o.status IN ('PAID','PROCESSING','SHIPPED') AND o.paid_at IS NOT NULL AND o.paid_at <= ?`,
    )
    .all(cutoff) as {
    seller_order_id: string;
    order_id: string;
    customer_id: string;
    order_number: string;
    seller_user_id: string;
    shop_name: string;
  }[];

  let cancelled = 0;
  for (const part of late) {
    const reason = `${part.shop_name} did not accept the order within ${hours} hours`;
    const result = db.transaction(() => cancelSellerOrderTx(db, part.seller_order_id, "CANCELLED", reason))();
    if (!result) continue;
    cancelled += 1;
    rollupOrderStatus(part.order_id, db);
    logAudit(
      {
        action: "seller_order.acceptance_timeout",
        entityType: "seller_order",
        entityId: part.seller_order_id,
        metadata: { hours, orderId: part.order_id, refunded: result.refunded, orderCancelled: result.orderCancelled },
      },
      db,
    );
    if (result.orderCancelled) {
      logAudit({ action: "order.acceptance_timeout", entityType: "order", entityId: part.order_id, metadata: { hours } }, db);
    }
    void notifySafely(
      {
        userId: part.customer_id,
        channel: "IN_APP",
        templateKey: "order.acceptance_timeout",
        subject: result.orderCancelled ? "Order cancelled and refunded" : "Part of your order was cancelled",
        body: result.orderCancelled
          ? `${part.shop_name} did not accept order ${part.order_number} in time, so it was cancelled. Your money is being returned to you.`
          : `${part.shop_name} did not accept their part of order ${part.order_number} in time. The money for their items is being returned to you; the rest of your order carries on.`,
      },
      db,
    );
    void notifySafely(
      {
        userId: part.seller_user_id,
        channel: "IN_APP",
        templateKey: "seller_order.acceptance_timeout",
        subject: `Order ${part.order_number} was cancelled`,
        body: `The order was not accepted within ${hours} hours, so it was cancelled and the buyer refunded.`,
      },
      db,
    );
  }
  return cancelled;
}

/**
 * Releases holds whose checking window has ended. Disputed holds are skipped.
 * Running it twice pays once: the release is a guarded state change and a hold
 * can only ever have one payout row.
 */
export function runAutoRelease(db: Db = getDb(), now: Date = new Date()): { released: number; payoutsReady: number } {
  const due = db
    .prepare(
      `SELECT id, order_id FROM escrow_holds
        WHERE status = 'HELD' AND handed_over_at IS NOT NULL AND release_after IS NOT NULL AND release_after <= ?`,
    )
    .all(now.toISOString()) as { id: string; order_id: string }[];
  let released = 0;
  for (const hold of due) {
    const ok = db.transaction(() => releaseHoldTx(db, hold.id, "Checking window ended with no problem reported"))();
    if (!ok) continue;
    released += 1;
    logAudit({ action: "hold.auto_released", entityType: "escrow_hold", entityId: hold.id }, db);
    completeOrderIfSettled(hold.order_id, db);
  }
  return { released, payoutsReady: attachPayoutAccounts(db, now) };
}

/** Payouts that were waiting for an approved number get one once it is usable. */
function attachPayoutAccounts(db: Db, now: Date): number {
  const waiting = db.prepare("SELECT id, winger_id FROM payouts WHERE status = 'AWAITING_ACCOUNT'").all() as {
    id: string;
    winger_id: string;
  }[];
  let ready = 0;
  for (const payout of waiting) {
    const account = usablePayoutAccount(payout.winger_id, db, now);
    if (!account) continue;
    ready += db
      .prepare(
        `UPDATE payouts SET status = 'QUEUED', payout_account_id = ?, msisdn = ?, updated_at = ?
          WHERE id = ? AND status = 'AWAITING_ACCOUNT'`,
      )
      .run(account.id, account.msisdn, nowIso(), payout.id).changes;
  }
  return ready;
}

function devSimulationActive(): boolean {
  const status = paymentProviderStatus();
  return status.devSimulation && !status.configured;
}

/**
 * Marks a transfer failed on the send path. Only a row still SENT changes, so a
 * success webhook that arrived while the send call was running is never undone.
 */
function markTransferFailed(db: Db, table: "payouts" | "refunds", id: string, reason: string): boolean {
  const changed = db
    .prepare(`UPDATE ${table} SET status = 'FAILED', failure_reason = ?, updated_at = ? WHERE id = ? AND status = 'SENT'`)
    .run(reason, nowIso(), id).changes;
  if (changed === 0) return false;
  logAudit(
    {
      action: table === "payouts" ? "payout.failed" : "refund.failed",
      entityType: table === "payouts" ? "payout" : "refund",
      entityId: id,
      metadata: { reason },
    },
    db,
  );
  return true;
}

/**
 * Sends every queued payout and refund to the provider once. With the
 * development simulator on and no provider configured, transfers are marked
 * done immediately and labelled as simulated; no money moves.
 */
export async function sendQueuedMoney(db: Db = getDb()): Promise<{ sent: number; simulated: number; failed: number }> {
  const result = { sent: 0, simulated: 0, failed: 0 };
  const simulate = devSimulationActive();

  const payouts = db.prepare("SELECT * FROM payouts WHERE status = 'QUEUED' ORDER BY created_at").all() as Record<
    string,
    unknown
  >[];
  for (const payout of payouts) {
    const id = String(payout.id);
    const claimed = db
      .prepare("UPDATE payouts SET status = 'SENT', attempts = attempts + 1, sent_at = ?, updated_at = ? WHERE id = ? AND status = 'QUEUED'")
      .run(nowIso(), nowIso(), id).changes;
    if (claimed === 0) continue;
    if (simulate) {
      db.prepare(
        `UPDATE payouts SET status = 'SUCCEEDED', provider = ?, provider_reference = COALESCE(provider_reference, ?), completed_at = ?, updated_at = ? WHERE id = ?`,
      ).run(DEV_PROVIDER, `dev_payout_${id}`, nowIso(), nowIso(), id);
      logAudit({ action: "payout.dev_simulated", entityType: "payout", entityId: id, metadata: { note: "No money moved" } }, db);
      result.simulated += 1;
      continue;
    }
    const provider = getPaymentProvider();
    if (!provider.configured) {
      markTransferFailed(db, "payouts", id, "No payout provider is configured");
      result.failed += 1;
      continue;
    }
    try {
      const sent = await provider.sendMoney({
        transferId: id,
        kind: "PAYOUT",
        amountMinor: Number(payout.amount_minor),
        currency: String(payout.currency),
        msisdn: (payout.msisdn as string | null) ?? null,
        paymentReference: null,
        idempotencyKey: id,
      });
      db.prepare("UPDATE payouts SET provider = ?, provider_reference = ?, updated_at = ? WHERE id = ?").run(
        provider.name,
        sent.providerReference,
        nowIso(),
        id,
      );
      result.sent += 1;
    } catch (error) {
      markTransferFailed(db, "payouts", id, error instanceof Error ? error.message.slice(0, 300) : "Payout failed");
      result.failed += 1;
    }
  }

  const refunds = db
    .prepare(
      `SELECT r.*, p.provider AS payment_provider, p.provider_reference AS payment_reference
         FROM refunds r LEFT JOIN payments p ON p.id = r.payment_id
        WHERE r.status = 'QUEUED' ORDER BY r.created_at`,
    )
    .all() as Record<string, unknown>[];
  for (const refund of refunds) {
    const id = String(refund.id);
    const claimed = db
      .prepare("UPDATE refunds SET status = 'SENT', attempts = attempts + 1, sent_at = ?, updated_at = ? WHERE id = ? AND status = 'QUEUED'")
      .run(nowIso(), nowIso(), id).changes;
    if (claimed === 0) continue;
    const paymentProvider = (refund.payment_provider as string | null) ?? null;
    if (paymentProvider === DEV_PROVIDER || (simulate && !paymentProvider)) {
      if (!simulate) {
        markTransferFailed(db, "refunds", id, "This payment was simulated; there is nothing to refund");
        result.failed += 1;
        continue;
      }
      db.prepare(
        `UPDATE refunds SET status = 'SUCCEEDED', provider = ?, provider_reference = COALESCE(provider_reference, ?), completed_at = ?, updated_at = ? WHERE id = ?`,
      ).run(DEV_PROVIDER, `dev_refund_${id}`, nowIso(), nowIso(), id);
      logAudit({ action: "refund.dev_simulated", entityType: "refund", entityId: id, metadata: { note: "No money moved" } }, db);
      refreshOrderRefundStatus(String(refund.order_id), db);
      result.simulated += 1;
      continue;
    }
    if (!paymentProvider || paymentProvider === "MANUAL_RECONCILIATION") {
      markTransferFailed(
        db,
        "refunds",
        id,
        paymentProvider ? "The payment was recorded by hand, so support must return it by hand" : "No provider payment is recorded for this order; return it by hand",
      );
      result.failed += 1;
      continue;
    }
    const provider = getPaymentProvider(paymentProvider);
    if (!provider.configured) {
      markTransferFailed(db, "refunds", id, "The provider that took this payment is not configured");
      result.failed += 1;
      continue;
    }
    try {
      const sent = await provider.sendMoney({
        transferId: id,
        kind: "REFUND",
        amountMinor: Number(refund.amount_minor),
        currency: String(refund.currency),
        msisdn: (refund.msisdn as string | null) ?? null,
        paymentReference: (refund.payment_reference as string | null) ?? null,
        idempotencyKey: id,
      });
      db.prepare("UPDATE refunds SET provider = ?, provider_reference = ?, updated_at = ? WHERE id = ?").run(
        provider.name,
        sent.providerReference,
        nowIso(),
        id,
      );
      result.sent += 1;
    } catch (error) {
      markTransferFailed(db, "refunds", id, error instanceof Error ? error.message.slice(0, 300) : "Refund failed");
      result.failed += 1;
    }
  }
  return result;
}

/**
 * Sets payment statuses once refunds have gone through. A returned late payment
 * marks that payment refunded (and the order, only if the order is closed); hold
 * refunds decide the order's own payment status.
 */
export function refreshOrderRefundStatus(orderId: string, db: Db = getDb()): void {
  const late = db
    .prepare("SELECT payment_id FROM refunds WHERE order_id = ? AND kind = 'LATE_PAYMENT' AND status = 'SUCCEEDED'")
    .all(orderId) as { payment_id: string }[];
  for (const refund of late) {
    const changed = db
      .prepare("UPDATE payments SET status = 'REFUNDED', updated_at = ? WHERE id = ? AND status = 'REFUND_PENDING'")
      .run(nowIso(), refund.payment_id).changes;
    if (changed > 0) {
      db.prepare(
        `UPDATE orders SET payment_status = 'REFUNDED', updated_at = ?
          WHERE id = ? AND status IN ('EXPIRED','CANCELLED','REFUNDED') AND payment_status = 'REFUND_PENDING'
            AND NOT EXISTS (SELECT 1 FROM refunds WHERE order_id = ? AND kind = 'HOLD' AND status <> 'SUCCEEDED')`,
      ).run(nowIso(), orderId, orderId);
    }
  }
  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status = 'SUCCEEDED' THEN amount_minor ELSE 0 END), 0) AS done,
              COUNT(*) AS total, SUM(CASE WHEN status = 'SUCCEEDED' THEN 1 ELSE 0 END) AS succeeded
         FROM refunds WHERE order_id = ? AND kind = 'HOLD'`,
    )
    .get(orderId) as { done: number; total: number; succeeded: number };
  if (totals.total === 0 || totals.succeeded !== totals.total) return;
  const order = db.prepare("SELECT grand_total_minor FROM orders WHERE id = ?").get(orderId) as
    | { grand_total_minor: number }
    | undefined;
  if (!order) return;
  const status = totals.done >= order.grand_total_minor ? "REFUNDED" : "PARTIALLY_REFUNDED";
  db.prepare("UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?").run(status, nowIso(), orderId);
}

// ---------------------------------------------------------------------------
// Provider confirmations for payouts and refunds
// ---------------------------------------------------------------------------

export function handleMoneyWebhook(
  providerName: string,
  event: NormalizedWebhookEvent,
  db: Db = getDb(),
): { received: true; duplicate: boolean; status?: string } {
  const duplicate = db.prepare("SELECT id FROM money_events WHERE provider_event_id = ?").get(event.eventId);
  if (duplicate) return { received: true, duplicate: true };

  const kind = event.eventType.startsWith("payout.") ? "PAYOUT" : "REFUND";
  const table = kind === "PAYOUT" ? "payouts" : "refunds";
  const row = db
    .prepare(`SELECT * FROM ${table} WHERE provider_reference = ? AND provider = ?`)
    .get(event.providerReference, providerName) as Record<string, unknown> | undefined;
  if (!row) {
    logAudit(
      {
        action: `${table === "payouts" ? "payout" : "refund"}.webhook.unmatched`,
        entityType: kind.toLowerCase(),
        metadata: { provider: providerName, eventId: event.eventId, reference: event.providerReference },
      },
      db,
    );
    throw errors.notFound(`No ${kind.toLowerCase()} matches that provider reference.`);
  }
  const record = (summary: Record<string, unknown>) =>
    db
      .prepare(
        `INSERT INTO money_events (id, provider, provider_event_id, event_type, entity_type, entity_id, payload_summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(newId(), providerName, event.eventId, event.eventType, kind, String(row.id), JSON.stringify(summary), nowIso());

  const succeeded = event.eventType.endsWith(".succeeded");
  // A success must say how much moved and in which currency, and both must
  // match the row. A failure may leave them out, but if it gives them they
  // must match too.
  if (succeeded && (event.amountMinor === null || !event.currency)) {
    record({ rejected: "amount or currency missing" });
    throw errors.validation("A success webhook must include the amount and the currency.");
  }
  if (event.amountMinor !== null && event.amountMinor !== Number(row.amount_minor)) {
    record({ rejected: "amount mismatch", expected: Number(row.amount_minor), received: event.amountMinor });
    throw errors.validation("Webhook amount does not match the recorded amount.");
  }
  if (event.currency && event.currency !== String(row.currency)) {
    record({ rejected: "currency mismatch", expected: String(row.currency), received: event.currency });
    throw errors.validation("Webhook currency does not match the recorded currency.");
  }

  let changed = 0;
  db.transaction(() => {
    record({ amount: event.amountMinor, currency: event.currency, reason: event.reason });
    if (succeeded) {
      // A late success after a failure still counts: the money went.
      changed = db
        .prepare(
          `UPDATE ${table} SET status = 'SUCCEEDED', failure_reason = NULL, completed_at = ?, updated_at = ?
            WHERE id = ? AND status IN ('SENT','FAILED','QUEUED')`,
        )
        .run(nowIso(), nowIso(), String(row.id)).changes;
    } else {
      changed = db
        .prepare(`UPDATE ${table} SET status = 'FAILED', failure_reason = ?, updated_at = ? WHERE id = ? AND status = 'SENT'`)
        .run(event.reason ?? "Provider reported failure", nowIso(), String(row.id)).changes;
    }
  })();
  if (kind === "REFUND" && succeeded) refreshOrderRefundStatus(String(row.order_id), db);
  logAudit(
    {
      action: `${kind === "PAYOUT" ? "payout" : "refund"}.webhook.${succeeded ? "succeeded" : "failed"}`,
      entityType: kind.toLowerCase(),
      entityId: String(row.id),
      metadata: { provider: providerName, eventId: event.eventId, changed: changed > 0 },
    },
    db,
  );
  const current = db.prepare(`SELECT status FROM ${table} WHERE id = ?`).get(String(row.id)) as { status: string };
  return { received: true, duplicate: false, status: current.status };
}

// ---------------------------------------------------------------------------
// Admin actions on failed transfers
// ---------------------------------------------------------------------------

export function retryTransfer(
  actor: Actor,
  input: { kind: "PAYOUT" | "REFUND"; id: string; note: string },
  db: Db = getDb(),
): void {
  if (!hasRole(actor, "ADMIN")) throw errors.forbidden();
  if (input.note.trim().length < 5) throw errors.validation("Add a short note on why it is being retried.");
  const table = input.kind === "PAYOUT" ? "payouts" : "refunds";
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(input.id) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound();
  if (row.status !== "FAILED") throw errors.invalidState("Only a failed transfer can be retried.");
  if (input.kind === "PAYOUT") {
    const account = usablePayoutAccount(String(row.winger_id), db);
    if (!account) throw errors.invalidState("This Winger has no approved payout number that is ready to use.");
    // The same payout id, and so the same provider reference, is reused: the
    // provider treats the retry as the same transfer.
    const changed = db
      .prepare(
        `UPDATE payouts SET status = 'QUEUED', payout_account_id = ?, msisdn = ?, failure_reason = NULL, updated_at = ?
          WHERE id = ? AND status = 'FAILED'`,
      )
      .run(account.id, account.msisdn, nowIso(), input.id).changes;
    if (changed === 0) throw errors.conflict("This transfer was changed by someone else. Reload and check it.");
  } else {
    const changed = db
      .prepare("UPDATE refunds SET status = 'QUEUED', failure_reason = NULL, updated_at = ? WHERE id = ? AND status = 'FAILED'")
      .run(nowIso(), input.id).changes;
    if (changed === 0) throw errors.conflict("This transfer was changed by someone else. Reload and check it.");
  }
  logAudit(
    {
      actorId: actor.id,
      actorRole: "ADMIN",
      action: `${input.kind === "PAYOUT" ? "payout" : "refund"}.retried`,
      entityType: input.kind.toLowerCase(),
      entityId: input.id,
      metadata: { note: input.note.trim(), previousReason: row.failure_reason ?? null },
    },
    db,
  );
}

/** Support returned the money outside the platform; record it so the queue clears. */
export function markRefundedByHand(
  actor: Actor,
  input: { refundId: string; reference: string; note: string },
  db: Db = getDb(),
): void {
  if (!hasRole(actor, "ADMIN")) throw errors.forbidden();
  if (input.note.trim().length < 10) throw errors.validation("Record a note of at least 10 characters.");
  if (input.reference.trim().length < 3) throw errors.validation("Record the reference of the manual refund.");
  const row = db.prepare("SELECT * FROM refunds WHERE id = ?").get(input.refundId) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound();
  if (row.status !== "FAILED") throw errors.invalidState("Only a failed refund can be recorded as returned by hand.");
  const changed = db
    .prepare(
      `UPDATE refunds SET status = 'SUCCEEDED', provider = 'MANUAL', provider_reference = ?, failure_reason = NULL, completed_at = ?, updated_at = ?
        WHERE id = ? AND status = 'FAILED'`,
    )
    .run(`manual_${input.refundId}_${input.reference.trim()}`, nowIso(), nowIso(), input.refundId).changes;
  if (changed === 0) throw errors.conflict("This refund was changed by someone else. Reload and check it.");
  refreshOrderRefundStatus(String(row.order_id), db);
  logAudit(
    {
      actorId: actor.id,
      actorRole: "ADMIN",
      action: "refund.recorded_manually",
      entityType: "refund",
      entityId: input.refundId,
      metadata: { reference: input.reference.trim(), note: input.note.trim() },
    },
    db,
  );
}

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------

export async function openDispute(
  actor: Actor,
  input: { sellerOrderId: string; reason: DisputeReason; description: string; evidenceKeys?: string[] },
  db: Db = getDb(),
): Promise<{ disputeId: string; decideBy: string }> {
  const row = db
    .prepare(
      `SELECT o.customer_id, o.order_number, w.user_id AS seller_user_id, w.shop_name
         FROM seller_orders so JOIN orders o ON o.id = so.order_id
         JOIN winger_profiles w ON w.id = so.winger_id WHERE so.id = ?`,
    )
    .get(input.sellerOrderId) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound("That seller order was not found.");
  if (String(row.customer_id) !== actor.id) throw errors.forbidden();
  const hold = getHoldBySellerOrder(input.sellerOrderId, db);
  if (!hold) throw errors.invalidState("This order has no payment hold.");
  if (hold.status === "DISPUTED") throw errors.invalidState("A problem is already reported for these items.");
  if (hold.status !== "HELD") throw errors.invalidState("The money for these items has already been settled.");
  if (hold.release_after && new Date(hold.release_after).getTime() <= Date.now()) {
    throw errors.invalidState("The checking time for these items has ended.");
  }
  const description = input.description.trim();
  if (description.length < 10) {
    throw errors.validation("Tell us what is wrong in at least 10 characters.", { description: "Describe the problem." });
  }
  const evidence = (input.evidenceKeys ?? []).slice(0, 4);
  for (const key of evidence) assertOwnedObjectKey(key, actor.id, "PRIVATE");

  const disputeId = newId();
  const decideBy = addWorkingDays(getNumberSetting("hold.dispute_decision_days", db) || 5);
  db.transaction(() => {
    const changed = db
      .prepare("UPDATE escrow_holds SET status = 'DISPUTED', updated_at = ? WHERE id = ? AND status = 'HELD'")
      .run(nowIso(), hold.id).changes;
    if (changed === 0) throw errors.invalidState("The money for these items has already been settled.");
    db.prepare(
      `INSERT INTO disputes (id, hold_id, order_id, opened_by, reason, description, evidence_keys, status, decide_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)`,
    ).run(disputeId, hold.id, hold.order_id, actor.id, input.reason, description, JSON.stringify(evidence), decideBy, nowIso());
  })();

  logAudit(
    {
      actorId: actor.id,
      actorRole: "CUSTOMER",
      action: "dispute.opened",
      entityType: "dispute",
      entityId: disputeId,
      metadata: { holdId: hold.id, reason: input.reason, evidenceCount: evidence.length },
    },
    db,
  );
  await notifySafely(
    {
      userId: String(row.seller_user_id),
      channel: "IN_APP",
      templateKey: "dispute.opened",
      subject: `A buyer reported a problem with order ${String(row.order_number)}`,
      body: "The payment for these items is paused while our team looks at it. We may contact you for your side.",
    },
    db,
  );
  return { disputeId, decideBy };
}

export async function resolveDispute(
  actor: Actor,
  input: { disputeId: string; outcome: DisputeOutcome; refundMinor?: number; note: string },
  db: Db = getDb(),
): Promise<{ refundMinor: number; payoutMinor: number }> {
  if (!hasRole(actor, "ADMIN")) throw errors.forbidden("Only an administrator can decide a dispute.");
  const note = input.note.trim();
  if (note.length < 10) throw errors.validation("Record the reason for the decision in at least 10 characters.");
  const dispute = db.prepare("SELECT * FROM disputes WHERE id = ?").get(input.disputeId) as
    | Record<string, unknown>
    | undefined;
  if (!dispute) throw errors.notFound("That dispute was not found.");
  if (dispute.status !== "OPEN") throw errors.invalidState("This dispute is already decided.");
  const hold = holdById(String(dispute.hold_id), db);
  if (!hold || hold.status !== "DISPUTED") throw errors.invalidState("The payment for this dispute is not on hold.");

  const reason = `Dispute decided: ${input.outcome.toLowerCase()}`;
  let refundMinor = 0;
  let payoutMinor = 0;
  const alreadyDecided = () => errors.conflict("This dispute was decided by someone else. Reload to see the decision.");
  db.transaction(() => {
    // The dispute row is claimed first, so two admins deciding at once get one
    // decision and one conflict, never two settlements.
    const claimed = db
      .prepare(
        `UPDATE disputes SET status = 'RESOLVED', outcome = ?, decided_by = ?, decision_note = ?, decided_at = ?
          WHERE id = ? AND status = 'OPEN'`,
      )
      .run(input.outcome, actor.id, note, nowIso(), input.disputeId).changes;
    if (claimed === 0) throw alreadyDecided();
    if (input.outcome === "REFUND") {
      if (!refundHoldTx(db, hold.id, reason, ["DISPUTED"])) throw alreadyDecided();
      refundMinor = hold.gross_minor;
    } else if (input.outcome === "RELEASE") {
      if (!releaseHoldTx(db, hold.id, reason, ["DISPUTED"])) throw alreadyDecided();
      payoutMinor = hold.gross_minor - hold.fee_minor;
    } else {
      const split = splitHoldTx(db, hold.id, Number(input.refundMinor), reason);
      refundMinor = Number(input.refundMinor);
      payoutMinor = split.payoutMinor;
    }
    db.prepare("UPDATE disputes SET refund_minor = ? WHERE id = ?").run(refundMinor, input.disputeId);
    if (refundMinor > 0) {
      db.prepare(
        "UPDATE orders SET payment_status = 'REFUND_PENDING', updated_at = ? WHERE id = ? AND payment_status = 'PAID'",
      ).run(nowIso(), hold.order_id);
    }
  })();
  rollupOrderStatus(hold.order_id, db);
  completeOrderIfSettled(hold.order_id, db);

  logAudit(
    {
      actorId: actor.id,
      actorRole: "ADMIN",
      action: "dispute.resolved",
      entityType: "dispute",
      entityId: input.disputeId,
      metadata: { holdId: hold.id, outcome: input.outcome, refundMinor, payoutMinor, grossMinor: hold.gross_minor, note },
    },
    db,
  );
  const parties = db
    .prepare(
      `SELECT o.customer_id, o.order_number, w.user_id AS seller_user_id
         FROM orders o JOIN winger_profiles w ON w.id = ? WHERE o.id = ?`,
    )
    .get(hold.winger_id, hold.order_id) as { customer_id: string; order_number: string; seller_user_id: string };
  const summary =
    input.outcome === "REFUND"
      ? `The buyer gets a full refund of ${formatMoney(refundMinor, hold.currency)}.`
      : input.outcome === "RELEASE"
        ? `The Winger is paid ${formatMoney(payoutMinor, hold.currency)}.`
        : `The buyer gets ${formatMoney(refundMinor, hold.currency)} back and the Winger is paid ${formatMoney(payoutMinor, hold.currency)}.`;
  for (const userId of [parties.customer_id, parties.seller_user_id]) {
    await notifySafely(
      {
        userId,
        channel: "IN_APP",
        templateKey: "dispute.resolved",
        subject: `Decision on order ${parties.order_number}`,
        body: `${summary} Reason: ${note}`,
      },
      db,
    );
  }
  return { refundMinor, payoutMinor };
}

// ---------------------------------------------------------------------------
// Payout numbers
// ---------------------------------------------------------------------------

export function normaliseMsisdn(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, "");
  const normalised = digits.startsWith("0") ? `+255${digits.slice(1)}` : digits.startsWith("255") ? `+${digits}` : digits;
  return /^\+255[67]\d{8}$/.test(normalised) ? normalised : null;
}

function maskMsisdn(msisdn: string): string {
  return `${msisdn.slice(0, 4)} ••• ${msisdn.slice(-4)}`;
}

export async function submitPayoutAccount(
  actor: Actor,
  input: { msisdn: string; accountName: string; network?: string },
  db: Db = getDb(),
): Promise<{ id: string }> {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller || !isSellerApproved(seller)) throw errors.forbidden("Only approved Wingers can add a payout number.");
  const msisdn = normaliseMsisdn(input.msisdn);
  if (!msisdn) {
    throw errors.validation("Enter a Tanzanian mobile number, for example 0712 345 678.", {
      msisdn: "Use a Tanzanian mobile money number.",
    });
  }
  const accountName = input.accountName.trim();
  if (accountName.length < 3) {
    throw errors.validation("Enter the name the mobile money account is registered in.", {
      accountName: "Use the registered name.",
    });
  }
  const id = newId();
  db.transaction(() => {
    db.prepare("UPDATE payout_accounts SET status = 'WITHDRAWN' WHERE winger_id = ? AND status = 'PENDING_APPROVAL'").run(
      seller.id,
    );
    db.prepare(
      `INSERT INTO payout_accounts (id, winger_id, msisdn, account_name, network, status, requested_by, created_at)
       VALUES (?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?, ?)`,
    ).run(id, seller.id, msisdn, accountName, input.network?.trim() || null, actor.id, nowIso());
  })();
  logAudit(
    {
      actorId: actor.id,
      actorRole: "WINGER",
      action: "payout_account.requested",
      entityType: "payout_account",
      entityId: id,
      metadata: { wingerId: seller.id, number: maskMsisdn(msisdn) },
    },
    db,
  );
  await notifySafely(
    {
      userId: actor.id,
      channel: "IN_APP",
      templateKey: "payout_account.requested",
      subject: "New payout number requested",
      body: `A new payout number ending ${msisdn.slice(-4)} was added to your shop. If this was not you, contact support now.`,
    },
    db,
  );
  return { id };
}

export async function decidePayoutAccount(
  actor: Actor,
  input: { accountId: string; approve: boolean; note: string },
  db: Db = getDb(),
): Promise<{ usableAfter: string | null }> {
  if (!hasRole(actor, "ADMIN")) throw errors.forbidden();
  const note = input.note.trim();
  if (note.length < 10) {
    throw errors.validation("Record how the name was checked against the Winger's verified identity (at least 10 characters).");
  }
  const account = db
    .prepare(
      `SELECT pa.*, w.user_id AS seller_user_id FROM payout_accounts pa
         JOIN winger_profiles w ON w.id = pa.winger_id WHERE pa.id = ?`,
    )
    .get(input.accountId) as Record<string, unknown> | undefined;
  if (!account) throw errors.notFound("That payout number was not found.");
  if (account.status !== "PENDING_APPROVAL") throw errors.invalidState("This payout number is already decided.");
  if (String(account.requested_by) === actor.id) {
    throw errors.forbidden("A payout number cannot be approved by the person who added it.");
  }
  const waitHours = getNumberSetting("payout.number_wait_hours", db) || 48;
  const usableAfter = input.approve ? addHours(waitHours) : null;
  const changed = db
    .prepare(
      `UPDATE payout_accounts SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, usable_after = ?
        WHERE id = ? AND status = 'PENDING_APPROVAL'`,
    )
    .run(input.approve ? "APPROVED" : "REJECTED", actor.id, nowIso(), note, usableAfter, input.accountId).changes;
  if (changed === 0) throw errors.conflict("This payout number was decided by someone else. Reload and check it.");
  logAudit(
    {
      actorId: actor.id,
      actorRole: "ADMIN",
      action: input.approve ? "payout_account.approved" : "payout_account.rejected",
      entityType: "payout_account",
      entityId: input.accountId,
      metadata: { note, usableAfter },
    },
    db,
  );
  await notifySafely(
    {
      userId: String(account.seller_user_id),
      channel: "IN_APP",
      templateKey: input.approve ? "payout_account.approved" : "payout_account.rejected",
      subject: input.approve ? "Payout number approved" : "Payout number not approved",
      body: input.approve
        ? `Your payout number ending ${String(account.msisdn).slice(-4)} can receive payouts from ${new Date(String(usableAfter)).toUTCString()}.`
        : `Your payout number ending ${String(account.msisdn).slice(-4)} was not approved. Reason: ${note}`,
    },
    db,
  );
  return { usableAfter };
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export interface HoldView {
  id: string;
  status: HoldStatus;
  grossMinor: number;
  feeMinor: number;
  payoutMinor: number;
  refundMinor: number;
  currency: string;
  handedOverAt: string | null;
  releaseAfter: string | null;
  handoverCode: string | null;
  handoverLocked: boolean;
  payoutStatus: string | null;
  refundStatus: string | null;
  dispute: {
    id: string;
    status: string;
    reason: string;
    description: string;
    decideBy: string;
    outcome: string | null;
    decisionNote: string | null;
  } | null;
  canBuyerConfirm: boolean;
  canDispute: boolean;
}

export function holdViewForSellerOrder(
  sellerOrderId: string,
  sellerOrderStatus: string,
  viewer: { isCustomer: boolean },
  db: Db = getDb(),
): HoldView | null {
  const hold = getHoldBySellerOrder(sellerOrderId, db);
  if (!hold) return null;
  const payout = db.prepare("SELECT status FROM payouts WHERE hold_id = ?").get(hold.id) as { status: string } | undefined;
  const refund = db.prepare("SELECT status FROM refunds WHERE hold_id = ?").get(hold.id) as { status: string } | undefined;
  const dispute = db
    .prepare("SELECT * FROM disputes WHERE hold_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(hold.id) as Record<string, unknown> | undefined;
  const windowOpen = !hold.release_after || new Date(hold.release_after).getTime() > Date.now();
  const accepted = ["ACCEPTED", "READY", "FULFILLED"].includes(sellerOrderStatus);
  return {
    id: hold.id,
    status: hold.status,
    grossMinor: hold.gross_minor,
    feeMinor: hold.fee_minor,
    payoutMinor: hold.payout_minor,
    refundMinor: hold.refund_minor,
    currency: hold.currency,
    handedOverAt: hold.handed_over_at,
    releaseAfter: hold.release_after,
    // Only the buyer ever sees the code: whoever enters it proves they met them.
    handoverCode: viewer.isCustomer && hold.status === "HELD" && !hold.handed_over_at ? hold.handover_code : null,
    handoverLocked: hold.handover_attempts >= MAX_HANDOVER_ATTEMPTS,
    payoutStatus: payout?.status ?? null,
    refundStatus: refund?.status ?? null,
    dispute: dispute
      ? {
          id: String(dispute.id),
          status: String(dispute.status),
          reason: String(dispute.reason),
          description: String(dispute.description),
          decideBy: String(dispute.decide_by),
          outcome: (dispute.outcome as string | null) ?? null,
          decisionNote: (dispute.decision_note as string | null) ?? null,
        }
      : null,
    canBuyerConfirm: viewer.isCustomer && hold.status === "HELD" && accepted,
    canDispute: viewer.isCustomer && hold.status === "HELD" && windowOpen,
  };
}

export interface SellerMoneyView {
  totals: { heldMinor: number; checkingMinor: number; disputedMinor: number; payingMinor: number; paidMinor: number; refundedMinor: number };
  accounts: {
    id: string;
    number: string;
    accountName: string;
    network: string | null;
    status: string;
    usableAfter: string | null;
    decisionNote: string | null;
    createdAt: string;
    inUse: boolean;
  }[];
  hasUsableAccount: boolean;
  payouts: { id: string; orderNumber: string; amountMinor: number; status: string; failureReason: string | null; updatedAt: string }[];
}

export function getSellerMoney(actor: Actor, db: Db = getDb()): SellerMoneyView {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller) throw errors.forbidden("Submit a Winger application first.");
  const sums = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'HELD' AND handed_over_at IS NULL THEN gross_minor - fee_minor END), 0) AS held,
         COALESCE(SUM(CASE WHEN status = 'HELD' AND handed_over_at IS NOT NULL THEN gross_minor - fee_minor END), 0) AS checking,
         COALESCE(SUM(CASE WHEN status = 'DISPUTED' THEN gross_minor - fee_minor END), 0) AS disputed,
         COALESCE(SUM(refund_minor), 0) AS refunded
       FROM escrow_holds WHERE winger_id = ?`,
    )
    .get(seller.id) as { held: number; checking: number; disputed: number; refunded: number };
  const payoutSums = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status = 'SUCCEEDED' THEN amount_minor END), 0) AS paid,
              COALESCE(SUM(CASE WHEN status <> 'SUCCEEDED' THEN amount_minor END), 0) AS paying
         FROM payouts WHERE winger_id = ?`,
    )
    .get(seller.id) as { paid: number; paying: number };
  const usable = usablePayoutAccount(seller.id, db);
  const accounts = db
    .prepare("SELECT * FROM payout_accounts WHERE winger_id = ? AND status <> 'WITHDRAWN' ORDER BY created_at DESC LIMIT 10")
    .all(seller.id) as Record<string, unknown>[];
  const payouts = db
    .prepare(
      `SELECT p.id, p.amount_minor, p.status, p.failure_reason, p.updated_at, o.order_number
         FROM payouts p JOIN escrow_holds h ON h.id = p.hold_id JOIN orders o ON o.id = h.order_id
        WHERE p.winger_id = ? ORDER BY p.created_at DESC LIMIT 20`,
    )
    .all(seller.id) as Record<string, unknown>[];
  return {
    totals: {
      heldMinor: sums.held,
      checkingMinor: sums.checking,
      disputedMinor: sums.disputed,
      payingMinor: payoutSums.paying,
      paidMinor: payoutSums.paid,
      refundedMinor: sums.refunded,
    },
    accounts: accounts.map((a) => ({
      id: String(a.id),
      number: maskMsisdn(String(a.msisdn)),
      accountName: String(a.account_name),
      network: (a.network as string | null) ?? null,
      status: String(a.status),
      usableAfter: (a.usable_after as string | null) ?? null,
      decisionNote: (a.decision_note as string | null) ?? null,
      createdAt: String(a.created_at),
      inUse: usable?.id === String(a.id),
    })),
    hasUsableAccount: Boolean(usable),
    payouts: payouts.map((p) => ({
      id: String(p.id),
      orderNumber: String(p.order_number),
      amountMinor: Number(p.amount_minor),
      status: String(p.status),
      failureReason: (p.failure_reason as string | null) ?? null,
      updatedAt: String(p.updated_at),
    })),
  };
}

export interface AdminMoneyView {
  totals: { heldMinor: number; disputedMinor: number; payingMinor: number; refundingMinor: number };
  disputes: {
    id: string;
    orderId: string;
    orderNumber: string;
    sellerName: string;
    buyerName: string;
    reason: string;
    description: string;
    evidenceKeys: string[];
    grossMinor: number;
    currency: string;
    decideBy: string;
    createdAt: string;
  }[];
  failedPayouts: { id: string; orderNumber: string; sellerName: string; amountMinor: number; reason: string | null; attempts: number }[];
  failedRefunds: { id: string; orderNumber: string; amountMinor: number; reason: string | null; attempts: number }[];
  waitingForNumber: { sellerName: string; count: number; amountMinor: number }[];
  /** Holds whose handover code is locked after too many wrong tries. */
  lockedHandovers: {
    sellerOrderId: string;
    orderNumber: string;
    sellerName: string;
    buyerName: string;
    grossMinor: number;
    currency: string;
    attempts: number;
  }[];
  /** Every refund not yet confirmed, oldest first, including late payments. */
  openRefunds: {
    id: string;
    kind: "HOLD" | "LATE_PAYMENT";
    orderNumber: string;
    amountMinor: number;
    currency: string;
    status: string;
    reason: string;
    createdAt: string;
  }[];
  pendingAccounts: {
    id: string;
    sellerName: string;
    legalName: string | null;
    msisdn: string;
    accountName: string;
    network: string | null;
    createdAt: string;
  }[];
}

export function getAdminMoney(db: Db = getDb()): AdminMoneyView {
  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status = 'HELD' THEN gross_minor END), 0) AS held,
              COALESCE(SUM(CASE WHEN status = 'DISPUTED' THEN gross_minor END), 0) AS disputed
         FROM escrow_holds`,
    )
    .get() as { held: number; disputed: number };
  const paying = db
    .prepare("SELECT COALESCE(SUM(amount_minor), 0) AS total FROM payouts WHERE status <> 'SUCCEEDED'")
    .get() as { total: number };
  const refunding = db
    .prepare("SELECT COALESCE(SUM(amount_minor), 0) AS total FROM refunds WHERE status <> 'SUCCEEDED'")
    .get() as { total: number };
  const disputes = db
    .prepare(
      `SELECT d.*, h.gross_minor, h.currency, o.order_number, w.shop_name, u.full_name AS buyer_name
         FROM disputes d JOIN escrow_holds h ON h.id = d.hold_id JOIN orders o ON o.id = d.order_id
         JOIN winger_profiles w ON w.id = h.winger_id JOIN users u ON u.id = d.opened_by
        WHERE d.status = 'OPEN' ORDER BY d.decide_by`,
    )
    .all() as Record<string, unknown>[];
  const failedPayouts = db
    .prepare(
      `SELECT p.*, o.order_number, w.shop_name FROM payouts p JOIN escrow_holds h ON h.id = p.hold_id
         JOIN orders o ON o.id = h.order_id JOIN winger_profiles w ON w.id = p.winger_id
        WHERE p.status = 'FAILED' ORDER BY p.updated_at`,
    )
    .all() as Record<string, unknown>[];
  const failedRefunds = db
    .prepare(
      `SELECT r.*, o.order_number FROM refunds r JOIN orders o ON o.id = r.order_id
        WHERE r.status = 'FAILED' ORDER BY r.updated_at`,
    )
    .all() as Record<string, unknown>[];
  const waiting = db
    .prepare(
      `SELECT w.shop_name, COUNT(*) AS count, SUM(p.amount_minor) AS amount FROM payouts p
         JOIN winger_profiles w ON w.id = p.winger_id WHERE p.status = 'AWAITING_ACCOUNT' GROUP BY w.id`,
    )
    .all() as Record<string, unknown>[];
  const locked = db
    .prepare(
      `SELECT h.seller_order_id, h.gross_minor, h.currency, h.handover_attempts, o.order_number, w.shop_name, u.full_name AS buyer_name
         FROM escrow_holds h JOIN orders o ON o.id = h.order_id JOIN winger_profiles w ON w.id = h.winger_id
         JOIN users u ON u.id = o.customer_id JOIN seller_orders so ON so.id = h.seller_order_id
        WHERE h.status = 'HELD' AND h.handed_over_at IS NULL AND h.handover_attempts >= ?
          AND so.status IN ('ACCEPTED','READY')
        ORDER BY h.updated_at`,
    )
    .all(MAX_HANDOVER_ATTEMPTS) as Record<string, unknown>[];
  const openRefunds = db
    .prepare(
      `SELECT r.id, r.kind, r.amount_minor, r.currency, r.status, r.reason, r.created_at, o.order_number
         FROM refunds r JOIN orders o ON o.id = r.order_id
        WHERE r.status <> 'SUCCEEDED' ORDER BY r.created_at`,
    )
    .all() as Record<string, unknown>[];
  const accounts = db
    .prepare(
      `SELECT pa.*, w.shop_name, u.full_name AS legal_name FROM payout_accounts pa
         JOIN winger_profiles w ON w.id = pa.winger_id JOIN users u ON u.id = w.user_id
        WHERE pa.status = 'PENDING_APPROVAL' ORDER BY pa.created_at`,
    )
    .all() as Record<string, unknown>[];
  return {
    totals: { heldMinor: totals.held, disputedMinor: totals.disputed, payingMinor: paying.total, refundingMinor: refunding.total },
    disputes: disputes.map((d) => ({
      id: String(d.id),
      orderId: String(d.order_id),
      orderNumber: String(d.order_number),
      sellerName: String(d.shop_name),
      buyerName: String(d.buyer_name),
      reason: String(d.reason),
      description: String(d.description),
      evidenceKeys: JSON.parse(String(d.evidence_keys ?? "[]")) as string[],
      grossMinor: Number(d.gross_minor),
      currency: String(d.currency),
      decideBy: String(d.decide_by),
      createdAt: String(d.created_at),
    })),
    failedPayouts: failedPayouts.map((p) => ({
      id: String(p.id),
      orderNumber: String(p.order_number),
      sellerName: String(p.shop_name),
      amountMinor: Number(p.amount_minor),
      reason: (p.failure_reason as string | null) ?? null,
      attempts: Number(p.attempts),
    })),
    failedRefunds: failedRefunds.map((r) => ({
      id: String(r.id),
      orderNumber: String(r.order_number),
      amountMinor: Number(r.amount_minor),
      reason: (r.failure_reason as string | null) ?? null,
      attempts: Number(r.attempts),
    })),
    waitingForNumber: waiting.map((w) => ({
      sellerName: String(w.shop_name),
      count: Number(w.count),
      amountMinor: Number(w.amount),
    })),
    lockedHandovers: locked.map((h) => ({
      sellerOrderId: String(h.seller_order_id),
      orderNumber: String(h.order_number),
      sellerName: String(h.shop_name),
      buyerName: String(h.buyer_name),
      grossMinor: Number(h.gross_minor),
      currency: String(h.currency),
      attempts: Number(h.handover_attempts),
    })),
    openRefunds: openRefunds.map((r) => ({
      id: String(r.id),
      kind: String(r.kind) === "LATE_PAYMENT" ? ("LATE_PAYMENT" as const) : ("HOLD" as const),
      orderNumber: String(r.order_number),
      amountMinor: Number(r.amount_minor),
      currency: String(r.currency),
      status: String(r.status),
      reason: String(r.reason),
      createdAt: String(r.created_at),
    })),
    pendingAccounts: accounts.map((a) => ({
      id: String(a.id),
      sellerName: String(a.shop_name),
      legalName: (a.legal_name as string | null) ?? null,
      msisdn: String(a.msisdn),
      accountName: String(a.account_name),
      network: (a.network as string | null) ?? null,
      createdAt: String(a.created_at),
    })),
  };
}

/** Exposed for the jobs route: one pass of everything time-based. */
export async function runHoldJobs(db: Db = getDb(), now: Date = new Date()) {
  const acceptanceTimeouts = runAcceptanceTimeouts(db, now);
  const release = runAutoRelease(db, now);
  const money = await sendQueuedMoney(db);
  const overdueDisputes = (
    db.prepare("SELECT COUNT(*) AS c FROM disputes WHERE status = 'OPEN' AND decide_by < ?").get(now.toISOString()) as {
      c: number;
    }
  ).c;
  return { acceptanceTimeouts, released: release.released, payoutsReady: release.payoutsReady, ...money, overdueDisputes };
}
