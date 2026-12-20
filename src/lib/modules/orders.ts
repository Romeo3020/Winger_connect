import { addMinutes, getDb, newId, nowIso, type Db } from "@/lib/db";
import { errors } from "@/lib/errors";
import type { Actor } from "@/lib/auth/session";
import { hasRole, requireAdminTwoFactor } from "@/lib/auth/guards";
import { logAudit } from "@/lib/audit";
import { notifySafely } from "@/lib/providers/notifications";
import { getBooleanSetting, getNumberSetting } from "@/lib/settings";
import { percentOf } from "@/lib/money";
import { getAddressForUser } from "@/lib/modules/identity";
import {
  HANDOVER_REQUIRED_MESSAGE,
  cancelSellerOrderTx,
  createHoldsForOrder,
  getHoldBySellerOrder,
  handoverRequired,
  holdViewForSellerOrder,
  refundUnhandedHoldsTx,
  releaseHandedOverHolds,
  startCheckingWindow,
  type HoldView,
} from "@/lib/modules/escrow";
import { getSellerByUserId } from "@/lib/modules/sellers";

export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "COMPLETED"
  | "CANCELLED"
  | "EXPIRED"
  | "REFUNDED";

export type SellerOrderStatus =
  | "AWAITING_SELLER_ACCEPTANCE"
  | "ACCEPTED"
  | "READY"
  | "FULFILLED"
  | "REJECTED"
  | "CANCELLED";

const ACTIVE_RESERVATION_STATUSES = ["PENDING_PAYMENT"];

function orderNumber(): string {
  const date = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const random = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `WC-${date}-${random}`;
}

export interface CheckoutInput {
  addressId?: string | null;
  deliveryMethod: "DELIVERY" | "PICKUP";
  customerNote?: string;
  idempotencyKey: string;
}

export interface CheckoutResult {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  amountDue: number;
  currency: string;
  reservationExpiresAt: string;
  sellerCount: number;
}

/**
 * Server-authoritative checkout:
 *  - prices, stock and totals are read from the database, never the browser
 *  - stock is reserved inside one transaction with a conditional update, so two
 *    simultaneous buyers cannot oversell the last unit
 *  - order/line price snapshots are immutable after creation
 */
export function checkout(actor: Actor, input: CheckoutInput, db: Db = getDb()): CheckoutResult {
  if (!input.idempotencyKey || input.idempotencyKey.length < 8) {
    throw errors.validation("A client idempotency key is required.");
  }
  const replay = db
    .prepare("SELECT * FROM orders WHERE idempotency_key = ? AND customer_id = ?")
    .get(input.idempotencyKey, actor.id) as Record<string, unknown> | undefined;
  if (replay) {
    // A retried checkout returns the same answer as the first call: the real
    // stock-hold expiry and the real number of sellers in the order.
    const hold = db
      .prepare("SELECT MAX(expires_at) AS expires_at FROM stock_reservations WHERE order_id = ?")
      .get(replay.id) as { expires_at: string | null };
    const sellers = db
      .prepare("SELECT COUNT(*) AS n FROM seller_orders WHERE order_id = ?")
      .get(replay.id) as { n: number };
    return {
      orderId: String(replay.id),
      orderNumber: String(replay.order_number),
      status: replay.status as OrderStatus,
      amountDue: Number(replay.grand_total_minor),
      currency: String(replay.currency),
      reservationExpiresAt: hold.expires_at ?? String(replay.created_at),
      sellerCount: sellers.n,
    };
  }

  const cart = db.prepare("SELECT id FROM carts WHERE user_id = ?").get(actor.id) as { id: string } | undefined;
  if (!cart) throw errors.invalidState("Your bag is empty.");
  const lines = db
    .prepare(
      `SELECT ci.id AS cart_item_id, ci.quantity, p.id AS product_id, p.title, p.slug, p.sku,
              p.price_minor, p.currency, p.quantity AS stock, p.reserved_quantity, p.status,
              w.id AS winger_id, w.status AS seller_status,
              (SELECT object_key FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order LIMIT 1) AS image_key
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         JOIN winger_profiles w ON w.id = p.winger_id
        WHERE ci.cart_id = ?`,
    )
    .all(cart.id) as Record<string, unknown>[];
  if (lines.length === 0) throw errors.invalidState("Your bag is empty.");

  for (const line of lines) {
    if (String(line.status) !== "ACTIVE" || String(line.seller_status) !== "APPROVED") {
      throw errors.invalidState(`"${String(line.title)}" is no longer available. Remove it to continue.`);
    }
    const available = Number(line.stock) - Number(line.reserved_quantity);
    if (available < Number(line.quantity)) {
      throw errors.insufficientStock(
        available === 0
          ? `"${String(line.title)}" just sold out.`
          : `Only ${available} of "${String(line.title)}" remain.`,
      );
    }
  }

  const deliveryMethod = input.deliveryMethod;
  if (deliveryMethod === "PICKUP" && !getBooleanSetting("delivery.pickup_enabled", db)) {
    throw errors.invalidState("Pickup is not available at this time.");
  }
  let addressSnapshot: string | null = null;
  if (deliveryMethod === "DELIVERY") {
    if (!input.addressId) throw errors.validation("Choose a delivery address.");
    const address = getAddressForUser(actor.id, input.addressId, db);
    if (!address) throw errors.validation("That delivery address was not found.");
    addressSnapshot = JSON.stringify(address);
  }

  const sellerGroups = new Map<string, Record<string, unknown>[]>();
  for (const line of lines) {
    const key = String(line.winger_id);
    sellerGroups.set(key, [...(sellerGroups.get(key) ?? []), line]);
  }

  const deliveryFeePerSeller =
    deliveryMethod === "PICKUP"
      ? getNumberSetting("delivery.pickup_fee_minor", db)
      : getNumberSetting("delivery.flat_fee_minor", db);
  const commissionBps = getNumberSetting("platform.commission_bps", db);
  const reservationMinutes = getNumberSetting("orders.reservation_minutes", db) || 15;
  const currency = String(lines[0].currency ?? "TZS");

  const subtotalMinor = lines.reduce(
    (sum, line) => sum + Number(line.price_minor) * Number(line.quantity),
    0,
  );
  const deliveryTotalMinor = deliveryFeePerSeller * sellerGroups.size;
  const grandTotalMinor = subtotalMinor + deliveryTotalMinor;
  const reservationExpiresAt = addMinutes(reservationMinutes);
  const orderId = newId();
  const createdAt = nowIso();

  const run = db.transaction(() => {
    const reserve = db.prepare(
      `UPDATE products SET reserved_quantity = reserved_quantity + ?, updated_at = ?
        WHERE id = ? AND quantity - reserved_quantity >= ?`,
    );
    for (const line of lines) {
      const result = reserve.run(Number(line.quantity), createdAt, String(line.product_id), Number(line.quantity));
      if (result.changes !== 1) {
        throw errors.insufficientStock(`"${String(line.title)}" sold out while you were checking out.`);
      }
    }

    db.prepare(
      `INSERT INTO orders (id, order_number, customer_id, status, payment_status, currency, subtotal_minor,
         delivery_total_minor, discount_total_minor, grand_total_minor, delivery_method, address_snapshot,
         customer_note, idempotency_key, created_at, updated_at)
       VALUES (?, ?, ?, 'PENDING_PAYMENT', 'PENDING', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      orderId,
      orderNumber(),
      actor.id,
      currency,
      subtotalMinor,
      deliveryTotalMinor,
      grandTotalMinor,
      deliveryMethod,
      addressSnapshot,
      input.customerNote?.trim() || null,
      input.idempotencyKey,
      createdAt,
      createdAt,
    );

    const insertItem = db.prepare(
      `INSERT INTO order_items (id, seller_order_id, product_id, winger_id, product_title, product_slug, sku,
         unit_price_minor, quantity, line_total_minor, currency, image_object_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertReservation = db.prepare(
      `INSERT INTO stock_reservations (id, order_id, product_id, quantity, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`,
    );
    const insertDelivery = db.prepare(
      `INSERT INTO deliveries (id, seller_order_id, method, status, address_snapshot, fee_minor, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const [wingerId, groupLines] of sellerGroups) {
      const sellerOrderId = newId();
      const groupSubtotal = groupLines.reduce(
        (sum, line) => sum + Number(line.price_minor) * Number(line.quantity),
        0,
      );
      db.prepare(
        `INSERT INTO seller_orders (id, order_id, winger_id, status, subtotal_minor, delivery_fee_minor, commission_minor, created_at, updated_at)
         VALUES (?, ?, ?, 'AWAITING_SELLER_ACCEPTANCE', ?, ?, ?, ?, ?)`,
      ).run(
        sellerOrderId,
        orderId,
        wingerId,
        groupSubtotal,
        deliveryFeePerSeller,
        percentOf(groupSubtotal, commissionBps),
        createdAt,
        createdAt,
      );
      for (const line of groupLines) {
        insertItem.run(
          newId(),
          sellerOrderId,
          String(line.product_id),
          wingerId,
          String(line.title),
          String(line.slug),
          String(line.sku),
          Number(line.price_minor),
          Number(line.quantity),
          Number(line.price_minor) * Number(line.quantity),
          String(line.currency),
          (line.image_key as string | null) ?? null,
          createdAt,
        );
        insertReservation.run(
          newId(),
          orderId,
          String(line.product_id),
          Number(line.quantity),
          reservationExpiresAt,
          createdAt,
        );
      }
      insertDelivery.run(
        newId(),
        sellerOrderId,
        deliveryMethod,
        deliveryMethod === "PICKUP" ? "NOT_REQUIRED" : "AWAITING_ASSIGNMENT",
        addressSnapshot,
        deliveryFeePerSeller,
        createdAt,
        createdAt,
      );
    }

    db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
  });

  run();

  logAudit(
    {
      actorId: actor.id,
      actorRole: "CUSTOMER",
      action: "order.created",
      entityType: "order",
      entityId: orderId,
      metadata: { subtotalMinor, deliveryTotalMinor, grandTotalMinor, sellerCount: sellerGroups.size },
    },
    db,
  );

  void notifySafely(
    {
      userId: actor.id,
      channel: "IN_APP",
      templateKey: "order.created",
      subject: "Order created - awaiting payment",
      body: `We reserved your items for ${reservationMinutes} minutes. Complete payment to confirm the order.`,
    },
    db,
  );

  return {
    orderId,
    orderNumber: String(
      (db.prepare("SELECT order_number FROM orders WHERE id = ?").get(orderId) as { order_number: string })
        .order_number,
    ),
    status: "PENDING_PAYMENT",
    amountDue: grandTotalMinor,
    currency,
    reservationExpiresAt,
    sellerCount: sellerGroups.size,
  };
}

/** Release reservations and mark the order expired (unpaid timeout). */
export function expireOrder(orderId: string, db: Db = getDb(), reason = "Payment window expired"): void {
  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as
    | Record<string, unknown>
    | undefined;
  if (!order) return;
  if (!ACTIVE_RESERVATION_STATUSES.includes(String(order.status))) return;
  const timestamp = nowIso();
  db.transaction(() => {
    releaseReservations(orderId, db);
    db.prepare(
      "UPDATE orders SET status = 'EXPIRED', updated_at = ?, cancelled_at = ?, cancellation_reason = ? WHERE id = ?",
    ).run(timestamp, timestamp, reason, orderId);
    db.prepare(
      "UPDATE seller_orders SET status = 'CANCELLED', updated_at = ? WHERE order_id = ? AND status = 'AWAITING_SELLER_ACCEPTANCE'",
    ).run(timestamp, orderId);
  })();
  logAudit(
    { action: "order.expired", entityType: "order", entityId: orderId, metadata: { reason } },
    db,
  );
}

export function releaseReservations(orderId: string, db: Db = getDb()): void {
  const reservations = db
    .prepare("SELECT id, product_id, quantity FROM stock_reservations WHERE order_id = ? AND status = 'ACTIVE'")
    .all(orderId) as { id: string; product_id: string; quantity: number }[];
  for (const reservation of reservations) {
    db.prepare(
      "UPDATE products SET reserved_quantity = MAX(0, reserved_quantity - ?), updated_at = ? WHERE id = ?",
    ).run(reservation.quantity, nowIso(), reservation.product_id);
    db.prepare("UPDATE stock_reservations SET status = 'RELEASED', settled_at = ? WHERE id = ?").run(
      nowIso(),
      reservation.id,
    );
  }
}

export function expireStaleReservations(db: Db = getDb()): number {
  const rows = db
    .prepare(
      `SELECT DISTINCT order_id FROM stock_reservations
        WHERE status = 'ACTIVE' AND expires_at < ?`,
    )
    .all(nowIso()) as { order_id: string }[];
  for (const row of rows) expireOrder(row.order_id, db, "Payment was not completed in time");
  return rows.length;
}

/**
 * Called only by a verified provider webhook, an audited manual reconciliation,
 * or (non-production) the dev simulator. Converts reservations into sales.
 */
export function settleOrderAsPaid(orderId: string, db: Db = getDb()): void {
  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as
    | Record<string, unknown>
    | undefined;
  if (!order) throw errors.notFound("Order not found.");
  if (order.status !== "PENDING_PAYMENT") return; // idempotent no-op

  const timestamp = nowIso();
  const reservations = db
    .prepare("SELECT * FROM stock_reservations WHERE order_id = ? AND status = 'ACTIVE'")
    .all(orderId) as { id: string; product_id: string; quantity: number; expires_at: string }[];
  if (reservations.length === 0) {
    throw errors.invalidState("The stock reservation for this order has expired. Cancel and re-order.");
  }
  const expired = reservations.some((r) => new Date(r.expires_at).getTime() < Date.now());
  if (expired) {
    throw errors.invalidState("The stock reservation for this order expired before payment was confirmed.");
  }

  db.transaction(() => {
    for (const reservation of reservations) {
      db.prepare(
        `UPDATE products SET quantity = quantity - ?, reserved_quantity = MAX(0, reserved_quantity - ?), updated_at = ?
          WHERE id = ? AND quantity >= ?`,
      ).run(
        reservation.quantity,
        reservation.quantity,
        timestamp,
        reservation.product_id,
        reservation.quantity,
      );
      const balanceRow = db
        .prepare("SELECT quantity FROM products WHERE id = ?")
        .get(reservation.product_id) as { quantity: number };
      db.prepare(
        `INSERT INTO inventory_movements (id, product_id, delta, balance_after, reason, actor_id, note, created_at)
         VALUES (?, ?, ?, ?, 'SALE', NULL, ?, ?)`,
      ).run(
        newId(),
        reservation.product_id,
        -reservation.quantity,
        balanceRow.quantity,
        `Order ${String(order.order_number)}`,
        timestamp,
      );
      db.prepare("UPDATE stock_reservations SET status = 'CONSUMED', settled_at = ? WHERE id = ?").run(
        timestamp,
        reservation.id,
      );
    }
    db.prepare(
      "UPDATE orders SET status = 'PAID', payment_status = 'PAID', paid_at = ?, updated_at = ? WHERE id = ?",
    ).run(timestamp, timestamp, orderId);
    // The money is held per Winger until the buyer has the items.
    createHoldsForOrder(orderId, db);
  })();

  logAudit(
    { action: "order.paid", entityType: "order", entityId: orderId, metadata: { orderNumber: String(order.order_number) } },
    db,
  );
  void notifySafely(
    {
      userId: String(order.customer_id),
      channel: "IN_APP",
      templateKey: "order.paid",
      subject: "Payment received",
      body: `Payment for order ${String(order.order_number)} is confirmed. We told your Winger to prepare it.`,
    },
    db,
  );
}

export interface OrderLineView {
  id: string;
  productId: string;
  productTitle: string;
  productSlug: string;
  sku: string;
  unitPriceMinor: number;
  quantity: number;
  lineTotalMinor: number;
  imageUrl: string | null;
  review: { rating: number; comment: string | null } | null;
  eligibleForReview: boolean;
}

export interface SellerOrderView {
  id: string;
  wingerId: string;
  sellerName: string;
  sellerSlug: string;
  status: SellerOrderStatus;
  subtotalMinor: number;
  deliveryFeeMinor: number;
  items: OrderLineView[];
  delivery: {
    id: string;
    method: string;
    status: string;
    courierName: string | null;
    trackingRef: string | null;
    events: { status: string; note: string | null; source: string; occurredAt: string }[];
  } | null;
  hold: HoldView | null;
  handoverRequired: boolean;
}

export interface OrderView {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: string;
  currency: string;
  subtotalMinor: number;
  deliveryTotalMinor: number;
  grandTotalMinor: number;
  deliveryMethod: string;
  customerNote: string | null;
  cancellationReason: string | null;
  createdAt: string;
  paidAt: string | null;
  address: Record<string, string> | null;
  customerName: string;
  customerEmail: string | null;
  commissions: { sellerName: string; commissionMinor: number }[];
  sellerOrders: SellerOrderView[];
  canCancel: boolean;
  canReview: boolean;
  canConfirmReceipt: boolean;
}

function addressObject(raw: string | null): Record<string, string> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return null;
  }
}

export function getOrderForActor(actor: Actor, orderId: string, db: Db = getDb()): OrderView {
  const order = db
    .prepare(
      `SELECT o.*, u.full_name AS customer_name, u.email AS customer_email
         FROM orders o JOIN users u ON u.id = o.customer_id WHERE o.id = ?`,
    )
    .get(orderId) as Record<string, unknown> | undefined;
  if (!order) throw errors.notFound("That order was not found.");

  const isCustomer = String(order.customer_id) === actor.id;
  const isStaff = hasRole(actor, "ADMIN", "SUPPORT");
  const seller = getSellerByUserId(actor.id, db);
  if (!isCustomer && !isStaff && !seller) throw errors.forbidden();

  if (seller && !isCustomer && !isStaff) {
    const belongs = db
      .prepare("SELECT 1 FROM seller_orders WHERE order_id = ? AND winger_id = ?")
      .get(orderId, seller.id);
    if (!belongs) throw errors.forbidden();
  }

  const sellerOrderRows = db
    .prepare(
      `SELECT so.*, w.shop_name, w.slug AS seller_slug
         FROM seller_orders so JOIN winger_profiles w ON w.id = so.winger_id
        WHERE so.order_id = ? ${seller && !isStaff && !isCustomer ? "AND so.winger_id = ?" : ""}`,
    )
    .all(orderId, ...(seller && !isStaff && !isCustomer ? [seller.id] : [])) as Record<string, unknown>[];

  const sellerOrders: SellerOrderView[] = sellerOrderRows.map((so) => {
    const items = db
      .prepare(
        `SELECT oi.*, r.rating AS review_rating, r.comment AS review_comment,
                (SELECT d.status FROM deliveries d WHERE d.seller_order_id = oi.seller_order_id) AS delivery_status
           FROM order_items oi LEFT JOIN reviews r ON r.order_item_id = oi.id
          WHERE oi.seller_order_id = ?`,
      )
      .all(String(so.id)) as Record<string, unknown>[];
    const delivery = db.prepare("SELECT * FROM deliveries WHERE seller_order_id = ?").get(String(so.id)) as
      | Record<string, unknown>
      | undefined;
    const events = delivery
      ? (db
          .prepare("SELECT status, note, source, occurred_at FROM delivery_events WHERE delivery_id = ? ORDER BY occurred_at")
          .all(String(delivery.id)) as Record<string, unknown>[])
      : [];
    const delivered = delivery?.status === "DELIVERED" || delivery?.status === "NOT_REQUIRED";
    return {
      id: String(so.id),
      wingerId: String(so.winger_id),
      sellerName: String(so.shop_name),
      sellerSlug: String(so.seller_slug),
      status: so.status as SellerOrderStatus,
      subtotalMinor: Number(so.subtotal_minor),
      deliveryFeeMinor: Number(so.delivery_fee_minor),
      items: items.map((item) => ({
        id: String(item.id),
        productId: String(item.product_id),
        productTitle: String(item.product_title),
        productSlug: String(item.product_slug),
        sku: String(item.sku),
        unitPriceMinor: Number(item.unit_price_minor),
        quantity: Number(item.quantity),
        lineTotalMinor: Number(item.line_total_minor),
        imageUrl: item.image_object_key
          ? `/api/v1/files?key=${encodeURIComponent(String(item.image_object_key))}`
          : null,
        review: item.review_rating
          ? { rating: Number(item.review_rating), comment: (item.review_comment as string | null) ?? null }
          : null,
        eligibleForReview: delivered && so.status === "FULFILLED" && !item.review_rating,
      })),
      delivery: delivery
        ? {
            id: String(delivery.id),
            method: String(delivery.method),
            status: String(delivery.status),
            courierName: (delivery.courier_name as string | null) ?? null,
            trackingRef: (delivery.tracking_ref as string | null) ?? null,
            events: events.map((e) => ({
              status: String(e.status),
              note: (e.note as string | null) ?? null,
              source: String(e.source),
              occurredAt: String(e.occurred_at),
            })),
          }
        : null,
      hold: holdViewForSellerOrder(String(so.id), String(so.status), { isCustomer }, db),
      handoverRequired: handoverRequired(String(so.id), db),
    };
  });

  const status = order.status as OrderStatus;
  const cancellable =
    isCustomer &&
    status === "PENDING_PAYMENT" &&
    Date.now() - new Date(String(order.created_at)).getTime() <
      (getNumberSetting("orders.cancellation_window_minutes", db) || 60) * 60_000;

  return {
    id: String(order.id),
    orderNumber: String(order.order_number),
    status,
    paymentStatus: String(order.payment_status),
    currency: String(order.currency),
    subtotalMinor: Number(order.subtotal_minor),
    deliveryTotalMinor: Number(order.delivery_total_minor),
    grandTotalMinor: Number(order.grand_total_minor),
    deliveryMethod: String(order.delivery_method),
    customerNote: (order.customer_note as string | null) ?? null,
    cancellationReason: (order.cancellation_reason as string | null) ?? null,
    createdAt: String(order.created_at),
    paidAt: (order.paid_at as string | null) ?? null,
    address: addressObject((order.address_snapshot as string | null) ?? null),
    customerName: String(order.customer_name),
    customerEmail: (order.customer_email as string | null) ?? null,
    commissions: sellerOrderRows.map((so) => ({
      sellerName: String(so.shop_name),
      commissionMinor: Number(so.commission_minor),
    })),
    sellerOrders,
    canCancel: cancellable,
    canReview: isCustomer && sellerOrders.some((so) => so.items.some((i) => i.eligibleForReview)),
    canConfirmReceipt:
      isCustomer && status === "DELIVERED",
  };
}

export function listCustomerOrders(
  actor: Actor,
  db: Db = getDb(),
): { id: string; orderNumber: string; status: string; paymentStatus: string; grandTotalMinor: number; createdAt: string; itemCount: number; sellerNames: string }[] {
  const rows = db
    .prepare(
      `SELECT o.*,
              (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi
                 JOIN seller_orders so ON so.id = oi.seller_order_id WHERE so.order_id = o.id) AS item_count,
              (SELECT GROUP_CONCAT(DISTINCT w.shop_name) FROM seller_orders so
                 JOIN winger_profiles w ON w.id = so.winger_id WHERE so.order_id = o.id) AS seller_names
         FROM orders o WHERE o.customer_id = ? ORDER BY o.created_at DESC LIMIT 100`,
    )
    .all(actor.id) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    orderNumber: String(row.order_number),
    status: String(row.status),
    paymentStatus: String(row.payment_status),
    grandTotalMinor: Number(row.grand_total_minor),
    createdAt: String(row.created_at),
    itemCount: Number(row.item_count),
    sellerNames: String(row.seller_names ?? ""),
  }));
}

export function cancelOrder(actor: Actor, input: { orderId: string; reason: string }, db: Db = getDb()): void {
  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(input.orderId) as
    | Record<string, unknown>
    | undefined;
  if (!order) throw errors.notFound("That order was not found.");
  const isOwner = String(order.customer_id) === actor.id;
  const isStaff = hasRole(actor, "ADMIN");
  if (!isOwner && !isStaff) throw errors.forbidden();
  if (input.reason.trim().length < 5) throw errors.validation("Give a short reason for the cancellation.");
  if (!["PENDING_PAYMENT", "PAID", "PROCESSING"].includes(String(order.status))) {
    throw errors.invalidState("This order can no longer be cancelled online. Contact support.");
  }
  if (isOwner && !isStaff && order.status === "PENDING_PAYMENT") {
    const windowMinutes = getNumberSetting("orders.cancellation_window_minutes", db) || 60;
    if (Date.now() - new Date(String(order.created_at)).getTime() > windowMinutes * 60_000) {
      throw errors.invalidState("The self-service cancellation window has passed. Contact support.");
    }
  }
  const moneyTaken = ["PAID", "REFUND_PENDING", "PARTIALLY_REFUNDED"].includes(String(order.payment_status));
  if (order.status !== "PENDING_PAYMENT" && moneyTaken && !isStaff) {
    throw errors.invalidState("Paid orders need support to arrange a refund.");
  }

  const timestamp = nowIso();
  db.transaction(() => {
    releaseReservations(input.orderId, db);
    // Held money for items not yet handed over goes back to the buyer.
    const refunded = refundUnhandedHoldsTx(db, input.orderId, `Order cancelled: ${input.reason.trim()}`);
    db.prepare(
      "UPDATE seller_orders SET status = 'CANCELLED', updated_at = ? WHERE order_id = ? AND status IN ('AWAITING_SELLER_ACCEPTANCE','ACCEPTED','READY')",
    ).run(timestamp, input.orderId);
    // The payment status says "refund pending" only when a refund was really queued.
    const paymentStatus = !moneyTaken
      ? "CANCELLED"
      : refunded > 0 && order.payment_status === "PAID"
        ? "REFUND_PENDING"
        : String(order.payment_status);
    db.prepare(
      `UPDATE orders SET status = 'CANCELLED', payment_status = ?, cancelled_at = ?, cancellation_reason = ?, updated_at = ? WHERE id = ?`,
    ).run(paymentStatus, timestamp, input.reason.trim(), timestamp, input.orderId);
  })();

  logAudit(
    {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "order.cancelled",
      entityType: "order",
      entityId: input.orderId,
      metadata: { reason: input.reason.trim(), previousStatus: String(order.status) },
    },
    db,
  );
  void notifySafely(
    {
      userId: String(order.customer_id),
      channel: "IN_APP",
      templateKey: "order.cancelled",
      subject: "Order cancelled",
      body: `Order ${String(order.order_number)} was cancelled. Reason: ${input.reason.trim()}`,
    },
    db,
  );
}

/**
 * Checks an admin's override of the handover code (marking items collected or
 * delivered without it). Needs two-factor sign-in and a written reason, and is
 * refused while a dispute is open: the dispute decision settles that money.
 */
export function assertHandoverOverrideAllowed(actor: Actor, sellerOrderId: string, note: string | undefined, db: Db): void {
  requireAdminTwoFactor(actor);
  if (!note || note.trim().length < 10) {
    throw errors.validation("Record why the handover is being confirmed without the buyer's code (at least 10 characters).", {
      note: "Say how you know the buyer has the items.",
    });
  }
  const hold = getHoldBySellerOrder(sellerOrderId, db);
  if (hold?.status === "DISPUTED") {
    throw errors.invalidState("The buyer reported a problem with these items. Decide the dispute instead.");
  }
}

/** Seller fulfilment transitions. Only the owning seller (or admin) may advance. */
export async function updateSellerOrderStatus(
  actor: Actor,
  input: { sellerOrderId: string; status: SellerOrderStatus; note?: string },
  db: Db = getDb(),
): Promise<void> {
  const row = db
    .prepare(
      `SELECT so.*, o.order_number, o.customer_id, o.status AS order_status, w.shop_name, w.user_id AS seller_user_id
         FROM seller_orders so JOIN orders o ON o.id = so.order_id
         JOIN winger_profiles w ON w.id = so.winger_id WHERE so.id = ?`,
    )
    .get(input.sellerOrderId) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound("That seller order was not found.");
  const isAdmin = hasRole(actor, "ADMIN");
  if (!isAdmin && String(row.seller_user_id) !== actor.id) throw errors.forbidden();

  const transitions: Record<string, SellerOrderStatus[]> = {
    AWAITING_SELLER_ACCEPTANCE: ["ACCEPTED", "REJECTED"],
    ACCEPTED: ["READY", "CANCELLED"],
    READY: ["FULFILLED", "CANCELLED"],
    FULFILLED: [],
    REJECTED: [],
    CANCELLED: [],
  };
  const allowed = transitions[String(row.status)] ?? [];
  if (!allowed.includes(input.status)) {
    throw errors.invalidState(
      `Cannot move this order from ${String(row.status)} to ${input.status}.`,
    );
  }
  // SHIPPED is included: a collection order that is READY rolls up to SHIPPED,
  // and it still has to be collected or cancelled from there.
  if (!["PAID", "PROCESSING", "SHIPPED"].includes(String(row.order_status))) {
    throw errors.invalidState("This order is not paid yet, so fulfilment cannot start.");
  }

  // Marking items collected needs the buyer's handover code while money is
  // held. Support may override, but only with two-factor sign-in and a reason,
  // because the override starts the clock that releases the Winger's money.
  const override = input.status === "FULFILLED" && handoverRequired(input.sellerOrderId, db);
  if (override) {
    if (!isAdmin) throw errors.invalidState(HANDOVER_REQUIRED_MESSAGE);
    assertHandoverOverrideAllowed(actor, input.sellerOrderId, input.note, db);
  }

  const timestamp = nowIso();
  db.transaction(() => {
    if (input.status === "REJECTED" || input.status === "CANCELLED") {
      // Only this Winger's part of the order is cancelled and refunded.
      const reason = `${String(row.shop_name)} ${input.status === "REJECTED" ? "rejected" : "cancelled"} their part of the order`;
      if (!cancelSellerOrderTx(db, input.sellerOrderId, input.status, reason)) {
        throw errors.conflict("This order was changed by someone else. Reload and check it.");
      }
      return;
    }
    const changed = db
      .prepare(
        "UPDATE seller_orders SET status = ?, updated_at = ?, accepted_at = COALESCE(accepted_at, ?) WHERE id = ? AND status = ?",
      )
      .run(input.status, timestamp, input.status === "ACCEPTED" ? timestamp : null, input.sellerOrderId, String(row.status))
      .changes;
    if (changed === 0) throw errors.conflict("This order was changed by someone else. Reload and check it.");
    if (input.status === "FULFILLED") {
      const hold = getHoldBySellerOrder(input.sellerOrderId, db);
      if (hold && hold.status === "HELD" && !hold.handed_over_at) startCheckingWindow(db, hold, "ADMIN");
    }
  })();
  rollupOrderStatus(String(row.order_id), db);
  if (override) {
    logAudit(
      {
        actorId: actor.id,
        actorRole: "ADMIN",
        action: "hold.handover_overridden",
        entityType: "seller_order",
        entityId: input.sellerOrderId,
        metadata: { via: "seller_order_status", reason: input.note?.trim() ?? "" },
      },
      db,
    );
  }

  logAudit(
    {
      actorId: actor.id,
      actorRole: isAdmin ? "ADMIN" : "WINGER",
      action: "seller_order.status_changed",
      entityType: "seller_order",
      entityId: input.sellerOrderId,
      metadata: { from: String(row.status), to: input.status, note: input.note ?? null },
    },
    db,
  );
  await notifySafely(
    {
      userId: String(row.customer_id),
      channel: "IN_APP",
      templateKey: "seller_order.status_changed",
      subject: `Order ${String(row.order_number)} update`,
      body: `${String(row.shop_name)} moved your items to ${input.status.replaceAll("_", " ").toLowerCase()}.`,
    },
    db,
  );
}

export function rollupOrderStatus(orderId: string, db: Db = getDb()): void {
  const order = db.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string } | undefined;
  if (!order) return;
  if (!["PAID", "PROCESSING", "SHIPPED", "DELIVERED"].includes(order.status)) return;

  // A Winger's part that was cancelled or rejected no longer counts towards the
  // order's progress; the order moves on with the parts that are left.
  const sellerOrders = db
    .prepare("SELECT status FROM seller_orders WHERE order_id = ? AND status NOT IN ('CANCELLED','REJECTED')")
    .all(orderId) as { status: SellerOrderStatus }[];
  if (sellerOrders.length === 0) return;
  const deliveries = db
    .prepare(
      `SELECT d.status FROM deliveries d JOIN seller_orders so ON so.id = d.seller_order_id
        WHERE so.order_id = ? AND so.status NOT IN ('CANCELLED','REJECTED')`,
    )
    .all(orderId) as { status: string }[];

  let next: OrderStatus = "PAID";
  const allFulfilled = sellerOrders.every((so) => so.status === "FULFILLED");
  const anyActive = sellerOrders.some((so) => ["ACCEPTED", "READY"].includes(so.status));
  const deliveryStatuses = deliveries.map((d) => d.status);
  const anyInTransit = deliveryStatuses.some((s) =>
    ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(s),
  );
  const allDelivered = deliveryStatuses.every((s) => s === "DELIVERED" || s === "NOT_REQUIRED");

  if (allFulfilled && allDelivered) next = "DELIVERED";
  else if (anyInTransit || sellerOrders.some((so) => so.status === "READY")) next = "SHIPPED";
  else if (anyActive || sellerOrders.some((so) => so.status === "FULFILLED")) next = "PROCESSING";

  if (next !== order.status) {
    db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").run(next, nowIso(), orderId);
  }
}

export function confirmReceipt(actor: Actor, orderId: string, db: Db = getDb()): void {
  const order = db
    .prepare("SELECT customer_id, status, order_number FROM orders WHERE id = ?")
    .get(orderId) as { customer_id: string; status: string; order_number: string } | undefined;
  if (!order) throw errors.notFound("That order was not found.");
  if (order.customer_id !== actor.id) throw errors.forbidden();
  if (order.status !== "DELIVERED") throw errors.invalidState("This order is not marked delivered yet.");
  const disputed = db
    .prepare("SELECT 1 FROM escrow_holds WHERE order_id = ? AND status = 'DISPUTED'")
    .get(orderId);
  if (disputed) {
    throw errors.invalidState("A problem you reported on this order is still being decided.");
  }
  // Confirming receipt of the whole order releases every held payment on it.
  releaseHandedOverHolds(orderId, "Buyer confirmed receipt of the order", db);
  db.prepare("UPDATE orders SET status = 'COMPLETED', updated_at = ? WHERE id = ?").run(nowIso(), orderId);
  logAudit(
    { actorId: actor.id, actorRole: "CUSTOMER", action: "order.completed", entityType: "order", entityId: orderId },
    db,
  );
}

export interface SellerOrderListRow {
  id: string;
  orderId: string;
  orderNumber: string;
  status: SellerOrderStatus;
  subtotalMinor: number;
  createdAt: string;
  customerName: string;
  deliveryStatus: string;
  itemSummary: string;
  itemCount: number;
}

export function listSellerOrders(
  actor: Actor,
  options: { status?: string } = {},
  db: Db = getDb(),
): SellerOrderListRow[] {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller) throw errors.forbidden("Submit a Winger application first.");
  const rows = db
    .prepare(
      `SELECT so.id, so.order_id, so.status, so.subtotal_minor, so.created_at,
              o.order_number, u.full_name AS customer_name,
              d.status AS delivery_status,
              (SELECT SUM(oi.quantity) FROM order_items oi WHERE oi.seller_order_id = so.id) AS item_count,
              (SELECT GROUP_CONCAT(oi.product_title, ' • ') FROM order_items oi WHERE oi.seller_order_id = so.id) AS item_summary
         FROM seller_orders so
         JOIN orders o ON o.id = so.order_id
         JOIN users u ON u.id = o.customer_id
         LEFT JOIN deliveries d ON d.seller_order_id = so.id
        WHERE so.winger_id = ? ${options.status ? "AND so.status = ?" : ""}
        ORDER BY so.created_at DESC LIMIT 100`,
    )
    .all(seller.id, ...(options.status ? [options.status] : [])) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    orderId: String(row.order_id),
    orderNumber: String(row.order_number),
    status: row.status as SellerOrderStatus,
    subtotalMinor: Number(row.subtotal_minor),
    createdAt: String(row.created_at),
    customerName: String(row.customer_name),
    deliveryStatus: String(row.delivery_status ?? "NOT_REQUIRED"),
    itemSummary: String(row.item_summary ?? ""),
    itemCount: Number(row.item_count ?? 0),
  }));
}
