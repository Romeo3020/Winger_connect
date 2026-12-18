import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { errors } from "@/lib/errors";
import type { Actor } from "@/lib/auth/session";
import { hasRole } from "@/lib/auth/guards";
import { logAudit } from "@/lib/audit";
import { notifySafely } from "@/lib/providers/notifications";
import { getPaymentProvider, paymentProviderStatus } from "@/lib/providers/payment";
import { expireOrder, settleOrderAsPaid } from "@/lib/modules/orders";
import { handleMoneyWebhook, normaliseMsisdn, queueLatePaymentRefundTx } from "@/lib/modules/escrow";

export interface PaymentView {
  id: string;
  orderId: string;
  provider: string;
  providerReference: string | null;
  amountMinor: number;
  currency: string;
  status: string;
  checkoutUrl: string | null;
  nextStep: string | null;
  createdAt: string;
  paidAt: string | null;
  failureReason: string | null;
}

function mapPayment(row: Record<string, unknown>): PaymentView {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    provider: String(row.provider),
    providerReference: (row.provider_reference as string | null) ?? null,
    amountMinor: Number(row.amount_minor),
    currency: String(row.currency),
    status: String(row.status),
    checkoutUrl: (row.checkout_url as string | null) ?? null,
    nextStep: null,
    createdAt: String(row.created_at),
    paidAt: (row.paid_at as string | null) ?? null,
    failureReason: (row.failure_reason as string | null) ?? null,
  };
}

export function getOrderPayment(orderId: string, db: Db = getDb()): PaymentView | null {
  const row = db
    .prepare("SELECT * FROM payments WHERE order_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(orderId) as Record<string, unknown> | undefined;
  return row ? mapPayment(row) : null;
}

export async function initiatePayment(
  actor: Actor,
  orderId: string,
  db: Db = getDb(),
): Promise<PaymentView> {
  const order = db
    .prepare("SELECT * FROM orders WHERE id = ?")
    .get(orderId) as Record<string, unknown> | undefined;
  if (!order) throw errors.notFound("That order was not found.");
  if (String(order.customer_id) !== actor.id && !hasRole(actor, "ADMIN")) throw errors.forbidden();
  if (order.status !== "PENDING_PAYMENT") {
    throw errors.invalidState("This order is not awaiting payment.");
  }

  const provider = getPaymentProvider();
  if (!provider.configured) {
    throw errors.providerUnconfigured(
      "Payment is not configured yet (OPEN_DECISIONS D-03). The order stays pending payment and no money has moved.",
    );
  }

  const existing = db
    .prepare("SELECT * FROM payments WHERE order_id = ? AND status IN ('INITIATED','PENDING') ORDER BY created_at DESC LIMIT 1")
    .get(orderId) as Record<string, unknown> | undefined;
  if (existing) return mapPayment(existing);

  const paymentId = newId();
  const timestamp = nowIso();
  db.prepare(
    `INSERT INTO payments (id, order_id, provider, provider_reference, amount_minor, currency, status, payer_msisdn, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, 'INITIATED', ?, ?, ?)`,
  ).run(
    paymentId,
    orderId,
    provider.name,
    Number(order.grand_total_minor),
    String(order.currency),
    // The number the buyer pays from is kept so a refund can go back to it.
    // The provider's confirmation replaces it if it reports another number.
    actor.phone ? normaliseMsisdn(actor.phone) : null,
    timestamp,
    timestamp,
  );

  const intent = await provider.createIntent({
    paymentId,
    orderId,
    orderNumber: String(order.order_number),
    amountMinor: Number(order.grand_total_minor),
    currency: String(order.currency),
    customerPhone: actor.phone,
    idempotencyKey: `pay_${orderId}`,
  });

  db.prepare(
    "UPDATE payments SET provider_reference = ?, status = 'PENDING', checkout_url = ?, updated_at = ? WHERE id = ?",
  ).run(intent.providerReference, intent.checkoutUrl, nowIso(), paymentId);
  db.prepare("UPDATE orders SET payment_status = 'PENDING_PROVIDER', updated_at = ? WHERE id = ?").run(
    nowIso(),
    orderId,
  );
  logAudit(
    {
      actorId: actor.id,
      actorRole: "CUSTOMER",
      action: "payment.initiated",
      entityType: "payment",
      entityId: paymentId,
      metadata: { orderId, provider: provider.name, amountMinor: Number(order.grand_total_minor) },
    },
    db,
  );

  return {
    ...mapPayment(db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId) as Record<string, unknown>),
    nextStep: intent.nextStep,
  };
}

export interface WebhookResult {
  received: true;
  duplicate: boolean;
  orderId?: string;
  paymentStatus?: string;
  transferStatus?: string;
}

function recordPaymentEvent(
  db: Db,
  input: { paymentId: string; provider: string; eventId: string; eventType: string; summary: Record<string, unknown> },
): void {
  db.prepare(
    `INSERT INTO payment_events (id, payment_id, provider, provider_event_id, event_type, signature_valid, source, payload_summary, processed_at, created_at)
     VALUES (?, ?, ?, ?, ?, 1, 'WEBHOOK', ?, ?, ?)`,
  ).run(
    newId(),
    input.paymentId,
    input.provider,
    input.eventId,
    input.eventType,
    JSON.stringify(input.summary),
    nowIso(),
    nowIso(),
  );
}

/**
 * Money arrived for an order that can no longer be fulfilled (its stock hold
 * expired or it was cancelled), or for an order another payment already paid.
 * The payment is kept as received and flagged REFUND_PENDING, and a refund row
 * is queued in the same transaction so the money is tracked until it is back
 * with the buyer: it shows on the admin Held money page with its age. An order
 * that another payment paid keeps its own payment status. The provider gets a
 * success response so it stops retrying.
 */
function flagLatePayment(db: Db, payment: Record<string, unknown>, reason: string): void {
  const orderId = String(payment.order_id);
  const timestamp = nowIso();
  let refundId: string | null = null;
  db.transaction(() => {
    db.prepare(
      "UPDATE payments SET status = 'REFUND_PENDING', failure_reason = ?, updated_at = ? WHERE id = ?",
    ).run(reason, timestamp, String(payment.id));
    db.prepare(
      `UPDATE orders SET payment_status = 'REFUND_PENDING', updated_at = ?
        WHERE id = ? AND status IN ('EXPIRED','CANCELLED','REFUNDED')`,
    ).run(timestamp, orderId);
    refundId = queueLatePaymentRefundTx(db, String(payment.id), reason);
  })();
  logAudit(
    {
      action: "payment.late_refund_required",
      entityType: "order",
      entityId: orderId,
      metadata: { paymentId: String(payment.id), amountMinor: Number(payment.amount_minor), reason, refundId },
    },
    db,
  );
  const order = db.prepare("SELECT customer_id, order_number FROM orders WHERE id = ?").get(orderId) as
    | { customer_id: string; order_number: string }
    | undefined;
  if (order) {
    void notifySafely(
      {
        userId: order.customer_id,
        channel: "IN_APP",
        templateKey: "payment.late_refund_required",
        subject: "Your payment arrived after the order closed",
        body: `We received your payment for order ${order.order_number} after the order had closed. Our team will refund it or contact you to complete the order.`,
      },
      db,
    );
  }
}

/**
 * Verify signature, reject replays by unique provider event id, validate the
 * amount and currency against our own record, then transition state. A browser
 * redirect can never call this path.
 */
export function handlePaymentWebhook(
  providerName: string,
  rawBody: string,
  signature: string | null,
  db: Db = getDb(),
): WebhookResult {
  const provider = getPaymentProvider(providerName);
  if (!provider.configured) throw errors.providerUnconfigured("Unknown or unconfigured payment provider.");
  const event = provider.verifyWebhook(rawBody, signature);

  // Payout and refund confirmations belong to the payment hold.
  if (event.eventType.startsWith("payout.") || event.eventType.startsWith("refund.")) {
    const result = handleMoneyWebhook(provider.name, event, db);
    return { received: true, duplicate: result.duplicate, transferStatus: result.status };
  }

  const duplicate = db
    .prepare("SELECT id FROM payment_events WHERE provider_event_id = ?")
    .get(event.eventId);
  if (duplicate) return { received: true, duplicate: true };

  const payment = db
    .prepare("SELECT * FROM payments WHERE provider_reference = ? AND provider = ?")
    .get(event.providerReference, provider.name) as Record<string, unknown> | undefined;
  if (!payment) {
    // A signed event we cannot match is kept in the audit log for investigation.
    // It is never attached to an unrelated payment and never changes state.
    logAudit(
      {
        action: "payment.webhook.unmatched",
        entityType: "payment",
        metadata: {
          provider: provider.name,
          eventId: event.eventId,
          eventType: event.eventType,
          reference: event.providerReference,
        },
      },
      db,
    );
    throw errors.notFound("No payment matches that provider reference.");
  }

  const reject = (message: string, summary: Record<string, unknown>): never => {
    recordPaymentEvent(db, {
      paymentId: String(payment.id),
      provider: provider.name,
      eventId: event.eventId,
      eventType: event.eventType,
      summary: { rejected: message, ...summary },
    });
    throw errors.validation(message);
  };

  if (event.eventType === "payment.succeeded" && (event.amountMinor === null || !event.currency)) {
    reject("A successful payment webhook must state the amount and currency.", {
      received: { amount: event.amountMinor, currency: event.currency },
    });
  }
  if (event.amountMinor !== null && event.amountMinor !== Number(payment.amount_minor)) {
    reject("Webhook amount does not match the recorded payment amount.", {
      expected: payment.amount_minor,
      received: event.amountMinor,
    });
  }
  if (event.currency && event.currency !== String(payment.currency)) {
    reject("Webhook currency does not match the recorded payment currency.", {
      expected: payment.currency,
      received: event.currency,
    });
  }

  const orderId = String(payment.order_id);
  const payerMsisdn = event.payerMsisdn ? normaliseMsisdn(event.payerMsisdn) : null;
  // Payment status only moves forward. A success can follow a failure (the
  // money went after all), but a failure or cancellation never undoes a
  // success: such a late message is recorded and changes nothing.
  let changed = 0;
  db.transaction(() => {
    if (event.eventType === "payment.succeeded") {
      changed = db
        .prepare(
          `UPDATE payments SET status = 'SUCCEEDED', paid_at = ?, payer_msisdn = COALESCE(?, payer_msisdn), failure_reason = NULL, updated_at = ?
            WHERE id = ? AND status IN ('INITIATED','PENDING','FAILED','CANCELLED')`,
        )
        .run(nowIso(), payerMsisdn, nowIso(), String(payment.id)).changes;
    } else if (event.eventType === "payment.failed") {
      changed = db
        .prepare(
          "UPDATE payments SET status = 'FAILED', failure_reason = ?, updated_at = ? WHERE id = ? AND status IN ('INITIATED','PENDING')",
        )
        .run("Provider reported failure", nowIso(), String(payment.id)).changes;
      if (changed > 0) {
        db.prepare(
          "UPDATE orders SET payment_status = 'FAILED', updated_at = ? WHERE id = ? AND status = 'PENDING_PAYMENT'",
        ).run(nowIso(), orderId);
      }
    } else {
      changed = db
        .prepare(
          "UPDATE payments SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND status IN ('INITIATED','PENDING','FAILED')",
        )
        .run(nowIso(), String(payment.id)).changes;
      if (changed > 0) {
        db.prepare(
          "UPDATE orders SET payment_status = 'CANCELLED', updated_at = ? WHERE id = ? AND status = 'PENDING_PAYMENT'",
        ).run(nowIso(), orderId);
      }
    }
    recordPaymentEvent(db, {
      paymentId: String(payment.id),
      provider: provider.name,
      eventId: event.eventId,
      eventType: event.eventType,
      summary:
        changed > 0
          ? { amount: event.amountMinor, currency: event.currency }
          : { amount: event.amountMinor, currency: event.currency, ignored: `payment was already ${String(payment.status)}` },
    });
  })();

  if (changed === 0) {
    logAudit(
      {
        action: "payment.webhook.ignored",
        entityType: "payment",
        entityId: String(payment.id),
        metadata: { provider: provider.name, eventId: event.eventId, eventType: event.eventType, status: String(payment.status) },
      },
      db,
    );
    return { received: true, duplicate: false, orderId, paymentStatus: String(payment.status) };
  }

  let paymentStatus: string =
    event.eventType === "payment.succeeded"
      ? "SUCCEEDED"
      : event.eventType === "payment.failed"
        ? "FAILED"
        : "CANCELLED";

  if (event.eventType === "payment.succeeded") {
    const order = db.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string } | undefined;
    if (order?.status === "PENDING_PAYMENT") {
      try {
        settleOrderAsPaid(orderId, db);
      } catch (error) {
        // The stock hold ran out before the money arrived: close the order,
        // release anything still held, and flag the money for refund.
        expireOrder(orderId, db, "Payment arrived after the stock hold expired");
        flagLatePayment(db, payment, error instanceof Error ? error.message : "Settlement failed");
        paymentStatus = "REFUND_PENDING";
      }
    } else if (order) {
      const closed = ["EXPIRED", "CANCELLED", "REFUNDED"].includes(order.status);
      const paidElsewhere = db
        .prepare("SELECT 1 FROM payments WHERE order_id = ? AND id <> ? AND status = 'SUCCEEDED'")
        .get(orderId, String(payment.id));
      if (closed || paidElsewhere) {
        flagLatePayment(
          db,
          payment,
          closed ? `Payment arrived for an order in status ${order.status}` : "Order was already paid by another payment",
        );
        paymentStatus = "REFUND_PENDING";
      }
    }
  }

  logAudit(
    {
      action: `payment.webhook.${event.eventType}`,
      entityType: "payment",
      entityId: String(payment.id),
      metadata: { provider: provider.name, eventId: event.eventId },
    },
    db,
  );

  return { received: true, duplicate: false, orderId, paymentStatus };
}

/**
 * Development-only simulator. Guarded by DEV_PAYMENT_SIMULATION and NODE_ENV.
 * It is recorded as a DEV_SIMULATOR event with signature_valid = 0 so it can
 * never be confused with a provider confirmation.
 */
export async function simulateDevPayment(
  actor: Actor,
  orderId: string,
  db: Db = getDb(),
): Promise<{ orderId: string; status: string }> {
  const config = getConfig();
  if (config.NODE_ENV === "production" || !config.DEV_PAYMENT_SIMULATION) {
    throw errors.forbidden("The development payment simulator is disabled.");
  }
  if (paymentProviderStatus().configured) {
    throw errors.invalidState("A real payment provider is configured; the simulator is not allowed.");
  }
  const order = db
    .prepare("SELECT * FROM orders WHERE id = ?")
    .get(orderId) as Record<string, unknown> | undefined;
  if (!order) throw errors.notFound("That order was not found.");
  if (String(order.customer_id) !== actor.id && !hasRole(actor, "ADMIN")) throw errors.forbidden();
  if (order.status !== "PENDING_PAYMENT") throw errors.invalidState("This order is not awaiting payment.");

  const timestamp = nowIso();
  const paymentId = newId();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO payments (id, order_id, provider, provider_reference, amount_minor, currency, status, method, checkout_url, payer_msisdn, created_at, updated_at, paid_at)
       VALUES (?, ?, 'DEVELOPMENT_SIMULATOR', ?, ?, ?, 'SUCCEEDED', 'SANDBOX', NULL, ?, ?, ?, ?)`,
    ).run(
      paymentId,
      orderId,
      `dev_${orderId}`,
      Number(order.grand_total_minor),
      String(order.currency),
      actor.phone ? normaliseMsisdn(actor.phone) : null,
      timestamp,
      timestamp,
      timestamp,
    );
    db.prepare(
      `INSERT INTO payment_events (id, payment_id, provider, provider_event_id, event_type, signature_valid, source, payload_summary, processed_at, created_at)
       VALUES (?, ?, 'DEVELOPMENT_SIMULATOR', ?, 'payment.succeeded', 0, 'DEV_SIMULATOR', ?, ?, ?)`,
    ).run(
      newId(),
      paymentId,
      `dev_event_${paymentId}`,
      JSON.stringify({ note: "Development simulator - no money moved", actorId: actor.id }),
      timestamp,
      timestamp,
    );
  })();
  settleOrderAsPaid(orderId, db);

  logAudit(
    {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "payment.dev_simulated",
      entityType: "payment",
      entityId: paymentId,
      metadata: { orderId, note: "Development simulator. Not a verified provider payment." },
    },
    db,
  );
  await notifySafely(
    {
      userId: String(order.customer_id),
      channel: "IN_APP",
      templateKey: "payment.dev_simulated",
      subject: "Sandbox payment recorded",
      body: "This order was marked paid by the development simulator. No real money moved.",
    },
    db,
  );
  return { orderId, status: "PAID" };
}

/** Audited manual reconciliation for support staff (e.g. bank transfer confirmed). */
export function reconcileManually(
  actor: Actor,
  input: { orderId: string; providerReference: string; note: string },
  db: Db = getDb(),
): void {
  if (!hasRole(actor, "ADMIN")) throw errors.forbidden("Only an administrator can reconcile a payment.");
  if (!paymentProviderStatus().manualReconciliation) {
    // Real customer money must arrive through a licensed gateway's confirmed
    // payment. Marking an order paid by hand is for test and demo databases
    // only (MANUAL_RECONCILIATION_ENABLED, never in production).
    throw errors.forbidden(
      "Marking an order paid by hand is turned off. Real payments must be confirmed by the payment gateway.",
    );
  }
  if (input.note.trim().length < 15) {
    throw errors.validation("Record a reconciliation note of at least 15 characters.");
  }
  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(input.orderId) as
    | Record<string, unknown>
    | undefined;
  if (!order) throw errors.notFound("That order was not found.");
  if (order.status !== "PENDING_PAYMENT") throw errors.invalidState("This order is not awaiting payment.");
  if (!input.providerReference.trim()) throw errors.validation("Record the bank/provider reference.");

  const paymentId = newId();
  const timestamp = nowIso();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO payments (id, order_id, provider, provider_reference, amount_minor, currency, status, method, created_at, updated_at, paid_at)
       VALUES (?, ?, 'MANUAL_RECONCILIATION', ?, ?, ?, 'SUCCEEDED', 'MANUAL', ?, ?, ?)`,
    ).run(
      paymentId,
      input.orderId,
      input.providerReference.trim(),
      Number(order.grand_total_minor),
      String(order.currency),
      timestamp,
      timestamp,
      timestamp,
    );
    db.prepare(
      `INSERT INTO payment_events (id, payment_id, provider, provider_event_id, event_type, signature_valid, source, payload_summary, processed_at, created_at)
       VALUES (?, ?, 'MANUAL_RECONCILIATION', ?, 'payment.succeeded', 0, 'MANUAL_RECONCILIATION', ?, ?, ?)`,
    ).run(
      newId(),
      paymentId,
      `manual_${paymentId}`,
      JSON.stringify({ actorId: actor.id, note: input.note.trim() }),
      timestamp,
      timestamp,
    );
  })();
  settleOrderAsPaid(input.orderId, db);
  logAudit(
    {
      actorId: actor.id,
      actorRole: "ADMIN",
      action: "payment.manually_reconciled",
      entityType: "payment",
      entityId: paymentId,
      metadata: { orderId: input.orderId, note: input.note.trim() },
    },
    db,
  );
}

export function paymentSetupReport() {
  const status = paymentProviderStatus();
  return {
    ...status,
    configuredForCheckout: status.configured,
    message: status.configured
      ? "Provider adapter active. Webhooks must verify HMAC signatures before state changes."
      : "No payment provider selected (OPEN_DECISIONS D-03). Orders are created in PENDING_PAYMENT and nothing is charged.",
  };
}
