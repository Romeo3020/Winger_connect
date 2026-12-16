import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { errors } from "@/lib/errors";
import type { Actor } from "@/lib/auth/session";
import { hasRole } from "@/lib/auth/guards";
import { logAudit } from "@/lib/audit";
import { notifySafely } from "@/lib/providers/notifications";
import { getPaymentProvider, paymentProviderStatus } from "@/lib/providers/payment";
import { settleOrderAsPaid } from "@/lib/modules/orders";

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
    `INSERT INTO payments (id, order_id, provider, provider_reference, amount_minor, currency, status, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, 'INITIATED', ?, ?)`,
  ).run(
    paymentId,
    orderId,
    provider.name,
    Number(order.grand_total_minor),
    String(order.currency),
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
}

/**
 * Verify signature, reject replays by unique provider event id, validate the
 * amount against our own record, then transition state. A browser redirect can
 * never call this path.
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

  const duplicate = db
    .prepare("SELECT id FROM payment_events WHERE provider_event_id = ?")
    .get(event.eventId);
  if (duplicate) return { received: true, duplicate: true };

  const payment = db
    .prepare("SELECT * FROM payments WHERE provider_reference = ?")
    .get(event.providerReference) as Record<string, unknown> | undefined;
  if (!payment) {
    // Record the event anyway (signature valid) but never mutate an unknown payment.
    db.prepare(
      `INSERT INTO payment_events (id, payment_id, provider, provider_event_id, event_type, signature_valid, source, payload_summary, processed_at, created_at)
       VALUES (?, ?, ?, ?, ?, 1, 'WEBHOOK', ?, ?, ?)`,
    ).run(
      newId(),
      // payment_id is required by the schema; fall back to a sentinel so the
      // unmatched event is still recorded for investigation.
      (db.prepare("SELECT id FROM payments LIMIT 1").get() as { id: string } | undefined)?.id ??
        "unmatched-payment",
      providerName,
      event.eventId,
      event.eventType,
      JSON.stringify({ unmatchedReference: event.providerReference }),
      nowIso(),
      nowIso(),
    );
    throw errors.notFound("No payment matches that provider reference.");
  }

  if (event.amountMinor !== null && event.amountMinor !== Number(payment.amount_minor)) {
    db.prepare(
      `INSERT INTO payment_events (id, payment_id, provider, provider_event_id, event_type, signature_valid, source, payload_summary, processed_at, created_at)
       VALUES (?, ?, ?, ?, ?, 1, 'WEBHOOK', ?, ?, ?)`,
    ).run(
      newId(),
      String(payment.id),
      providerName,
      event.eventId,
      event.eventType,
      JSON.stringify({ rejected: "amount mismatch", expected: payment.amount_minor, received: event.amountMinor }),
      nowIso(),
      nowIso(),
    );
    throw errors.validation("Webhook amount does not match the recorded payment amount.");
  }
  if (event.currency && event.currency !== String(payment.currency)) {
    throw errors.validation("Webhook currency does not match the recorded payment currency.");
  }

  db.transaction(() => {
    db.prepare(
      `INSERT INTO payment_events (id, payment_id, provider, provider_event_id, event_type, signature_valid, source, payload_summary, processed_at, created_at)
       VALUES (?, ?, ?, ?, ?, 1, 'WEBHOOK', ?, ?, ?)`,
    ).run(
      newId(),
      String(payment.id),
      providerName,
      event.eventId,
      event.eventType,
      JSON.stringify({ amount: event.amountMinor, currency: event.currency }),
      nowIso(),
      nowIso(),
    );

    if (event.eventType === "payment.succeeded") {
      db.prepare(
        "UPDATE payments SET status = 'SUCCEEDED', paid_at = ?, updated_at = ? WHERE id = ?",
      ).run(nowIso(), nowIso(), String(payment.id));
    } else if (event.eventType === "payment.failed") {
      db.prepare(
        "UPDATE payments SET status = 'FAILED', failure_reason = ?, updated_at = ? WHERE id = ?",
      ).run("Provider reported failure", nowIso(), String(payment.id));
      db.prepare("UPDATE orders SET payment_status = 'FAILED', updated_at = ? WHERE id = ?").run(
        nowIso(),
        String(payment.order_id),
      );
    } else {
      db.prepare("UPDATE payments SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(
        nowIso(),
        String(payment.id),
      );
      db.prepare("UPDATE orders SET payment_status = 'CANCELLED', updated_at = ? WHERE id = ?").run(
        nowIso(),
        String(payment.order_id),
      );
    }
  })();

  if (event.eventType === "payment.succeeded") {
    settleOrderAsPaid(String(payment.order_id), db);
  }

  logAudit(
    {
      action: `payment.webhook.${event.eventType}`,
      entityType: "payment",
      entityId: String(payment.id),
      metadata: { provider: providerName, eventId: event.eventId },
    },
    db,
  );

  return {
    received: true,
    duplicate: false,
    orderId: String(payment.order_id),
    paymentStatus: event.eventType === "payment.succeeded" ? "SUCCEEDED" : "FAILED",
  };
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
      `INSERT INTO payments (id, order_id, provider, provider_reference, amount_minor, currency, status, method, checkout_url, created_at, updated_at, paid_at)
       VALUES (?, ?, 'DEVELOPMENT_SIMULATOR', ?, ?, ?, 'SUCCEEDED', 'SANDBOX', NULL, ?, ?, ?)`,
    ).run(
      paymentId,
      orderId,
      `dev_${orderId}`,
      Number(order.grand_total_minor),
      String(order.currency),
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
