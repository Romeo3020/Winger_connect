import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { errors } from "@/lib/errors";
import type { Actor } from "@/lib/auth/session";
import { hasRole } from "@/lib/auth/guards";
import { logAudit } from "@/lib/audit";
import { notifySafely } from "@/lib/providers/notifications";
import { assertHandoverOverrideAllowed, rollupOrderStatus } from "@/lib/modules/orders";
import {
  HANDOVER_REQUIRED_MESSAGE,
  getHoldBySellerOrder,
  handoverRequired,
  isAssignedCourier,
  startCheckingWindow,
} from "@/lib/modules/escrow";

export type DeliveryStatus =
  | "NOT_REQUIRED"
  | "AWAITING_ASSIGNMENT"
  | "BOOKED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "FAILED_ATTEMPT"
  | "CANCELLED"
  | "RETURN_TO_SELLER"
  | "LOST"
  | "DAMAGED";

const TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  NOT_REQUIRED: [],
  AWAITING_ASSIGNMENT: ["BOOKED", "CANCELLED", "FAILED_ATTEMPT"],
  BOOKED: ["PICKED_UP", "FAILED_ATTEMPT", "CANCELLED"],
  PICKED_UP: ["IN_TRANSIT", "FAILED_ATTEMPT", "LOST", "DAMAGED", "RETURN_TO_SELLER"],
  IN_TRANSIT: ["OUT_FOR_DELIVERY", "FAILED_ATTEMPT", "LOST", "DAMAGED", "RETURN_TO_SELLER"],
  OUT_FOR_DELIVERY: ["DELIVERED", "FAILED_ATTEMPT", "RETURN_TO_SELLER"],
  DELIVERED: ["RETURN_TO_SELLER"],
  FAILED_ATTEMPT: ["AWAITING_ASSIGNMENT", "CANCELLED", "RETURN_TO_SELLER"],
  CANCELLED: [],
  RETURN_TO_SELLER: [],
  LOST: [],
  DAMAGED: [],
};

export const DELIVERY_TRANSITIONS = TRANSITIONS;

/**
 * Manual delivery workflow for V01: no courier API is selected (OPEN_DECISIONS
 * D-07/D-14), so each event is recorded with source MANUAL and an actor. It is
 * never presented as a live courier tracking feed.
 */
export async function updateDeliveryStatus(
  actor: Actor,
  input: {
    deliveryId: string;
    status: DeliveryStatus;
    note?: string;
    courierName?: string;
    trackingRef?: string;
    /** The courier account that may update this delivery and enter the code. */
    courierUserId?: string;
  },
  db: Db = getDb(),
): Promise<void> {
  const delivery = db
    .prepare(
      `SELECT d.*, so.winger_id, so.id AS seller_order_id, so.order_id, o.customer_id, o.order_number,
              w.user_id AS seller_user_id, w.shop_name
         FROM deliveries d
         JOIN seller_orders so ON so.id = d.seller_order_id
         JOIN orders o ON o.id = so.order_id
         JOIN winger_profiles w ON w.id = so.winger_id
        WHERE d.id = ?`,
    )
    .get(input.deliveryId) as Record<string, unknown> | undefined;
  if (!delivery) throw errors.notFound("That delivery was not found.");

  const isAdmin = hasRole(actor, "ADMIN");
  const isOwnerSeller = String(delivery.seller_user_id) === actor.id;
  // A courier may act only on the delivery they are assigned to.
  const isCourier = isAssignedCourier(actor, String(delivery.seller_order_id), db);
  if (!isAdmin && !isOwnerSeller && !isCourier) {
    throw errors.forbidden("Only the Winger, the courier assigned to this delivery or support can update it.");
  }
  if (input.courierUserId !== undefined) {
    if (!isAdmin && !isOwnerSeller) throw errors.forbidden("Only the Winger or support can assign the courier.");
    const courier = db
      .prepare(
        `SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id
          WHERE u.id = ? AND ur.role = 'COURIER' AND u.status = 'ACTIVE'`,
      )
      .get(input.courierUserId);
    if (!courier) throw errors.validation("That courier account was not found.", { courierUserId: "Choose an active courier." });
  }

  const current = String(delivery.status) as DeliveryStatus;
  const allowed = TRANSITIONS[current] ?? [];
  if (!allowed.includes(input.status)) {
    throw errors.invalidState(
      `Delivery cannot move from ${current.replaceAll("_", " ")} to ${input.status.replaceAll("_", " ")}.`,
    );
  }
  if (input.status === "BOOKED" && !input.courierName?.trim() && !delivery.courier_name) {
    throw errors.validation("Record the courier or rider name when booking a delivery.");
  }
  // While the buyer's money is held, only the buyer's handover code (or the
  // buyer's own confirmation) marks the items delivered. Admins may override.
  const override = input.status === "DELIVERED" && handoverRequired(String(delivery.seller_order_id), db);
  if (override) {
    if (!isAdmin) throw errors.invalidState(HANDOVER_REQUIRED_MESSAGE);
    assertHandoverOverrideAllowed(actor, String(delivery.seller_order_id), input.note, db);
  }

  const timestamp = nowIso();
  db.transaction(() => {
    const changed = db
      .prepare(
        `UPDATE deliveries SET status = ?, courier_name = COALESCE(?, courier_name), tracking_ref = COALESCE(?, tracking_ref),
           courier_user_id = COALESCE(?, courier_user_id),
           assigned_at = CASE WHEN ? = 'BOOKED' THEN ? ELSE assigned_at END,
           delivered_at = CASE WHEN ? = 'DELIVERED' THEN ? ELSE delivered_at END,
           updated_at = ?
         WHERE id = ? AND status = ?`,
      )
      .run(
        input.status,
        input.courierName?.trim() || null,
        input.trackingRef?.trim() || null,
        input.courierUserId ?? null,
        input.status,
        timestamp,
        input.status,
        timestamp,
        timestamp,
        input.deliveryId,
        current,
      ).changes;
    if (changed === 0) throw errors.conflict("This delivery was changed by someone else. Reload and check it.");
    db.prepare(
      `INSERT INTO delivery_events (id, delivery_id, status, actor_id, source, note, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newId(),
      input.deliveryId,
      input.status,
      actor.id,
      isAdmin ? "ADMIN" : "MANUAL",
      input.note?.trim() || null,
      timestamp,
    );

    if (input.status === "DELIVERED") {
      db.prepare("UPDATE seller_orders SET status = 'FULFILLED', updated_at = ? WHERE id = ?").run(
        timestamp,
        String(delivery.seller_order_id),
      );
      const hold = getHoldBySellerOrder(String(delivery.seller_order_id), db);
      if (hold && hold.status === "HELD" && !hold.handed_over_at) startCheckingWindow(db, hold, "ADMIN");
    }
    if (["RETURN_TO_SELLER", "LOST", "DAMAGED"].includes(input.status)) {
      db.prepare("UPDATE seller_orders SET status = 'FULFILLED', updated_at = ? WHERE id = ?").run(
        timestamp,
        String(delivery.seller_order_id),
      );
    }
  })();

  rollupOrderStatus(String(delivery.order_id), db);

  if (override) {
    logAudit(
      {
        actorId: actor.id,
        actorRole: "ADMIN",
        action: "hold.handover_overridden",
        entityType: "seller_order",
        entityId: String(delivery.seller_order_id),
        metadata: { via: "delivery_status", deliveryId: input.deliveryId, reason: input.note?.trim() ?? "" },
      },
      db,
    );
  }

  logAudit(
    {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "delivery.status_changed",
      entityType: "delivery",
      entityId: input.deliveryId,
      metadata: { from: current, to: input.status, note: input.note ?? null },
    },
    db,
  );

  await notifySafely(
    {
      userId: String(delivery.customer_id),
      channel: "IN_APP",
      templateKey: "delivery.status_changed",
      subject: `Delivery update for ${String(delivery.order_number)}`,
      body: `Delivery status is now ${input.status.replaceAll("_", " ").toLowerCase()} (recorded manually, not a live courier feed).`,
    },
    db,
  );
}

export function getDeliveryForActor(actor: Actor, deliveryId: string, db: Db = getDb()) {
  const row = db
    .prepare(
      `SELECT d.*, so.winger_id, so.order_id, o.order_number, o.customer_id, w.shop_name, w.user_id AS seller_user_id
         FROM deliveries d
         JOIN seller_orders so ON so.id = d.seller_order_id
         JOIN orders o ON o.id = so.order_id
         JOIN winger_profiles w ON w.id = so.winger_id
        WHERE d.id = ?`,
    )
    .get(deliveryId) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound("That delivery was not found.");
  const allowed =
    String(row.customer_id) === actor.id ||
    String(row.seller_user_id) === actor.id ||
    hasRole(actor, "ADMIN", "SUPPORT");
  if (!allowed) throw errors.forbidden();
  const events = db
    .prepare("SELECT * FROM delivery_events WHERE delivery_id = ? ORDER BY occurred_at")
    .all(deliveryId) as Record<string, unknown>[];
  return {
    id: deliveryId,
    orderId: String(row.order_id),
    orderNumber: String(row.order_number),
    sellerName: String(row.shop_name),
    method: String(row.method),
    status: String(row.status),
    courierName: (row.courier_name as string | null) ?? null,
    trackingRef: (row.tracking_ref as string | null) ?? null,
    feeMinor: Number(row.fee_minor),
    address: (row.address_snapshot as string | null) ?? null,
    events: events.map((e) => ({
      id: String(e.id),
      status: String(e.status),
      note: (e.note as string | null) ?? null,
      source: String(e.source),
      occurredAt: String(e.occurred_at),
    })),
  };
}
