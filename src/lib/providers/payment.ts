import { getConfig } from "@/lib/config";
import { hmacSha256, safeEqual } from "@/lib/crypto";
import { errors } from "@/lib/errors";

export interface PaymentIntentInput {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  customerPhone: string | null;
  idempotencyKey: string;
}

export interface PaymentIntentResult {
  providerReference: string;
  status: "PENDING" | "INITIATED";
  checkoutUrl: string | null;
  nextStep: "REDIRECT_TO_PROVIDER" | "AWAITING_CUSTOMER_CONFIRMATION" | "PROVIDER_UNCONFIGURED";
}

export interface NormalizedWebhookEvent {
  eventId: string;
  eventType: "payment.succeeded" | "payment.failed" | "payment.cancelled";
  providerReference: string;
  amountMinor: number | null;
  currency: string | null;
}

export interface PaymentProvider {
  readonly name: string;
  readonly configured: boolean;
  createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult>;
  verifyWebhook(rawBody: string, signature: string | null): NormalizedWebhookEvent;
}

/**
 * Placeholder used until an approved provider is selected (OPEN_DECISIONS D-03).
 * It is honest: no checkout URL is invented, no payment is ever marked paid.
 */
const unconfigured: PaymentProvider = {
  name: "UNCONFIGURED",
  configured: false,
  async createIntent() {
    throw errors.providerUnconfigured(
      "No payment provider is configured. Record the provider decision in OPEN_DECISIONS.md (D-03) and set PAYMENT_PROVIDER.",
    );
  },
  verifyWebhook() {
    throw errors.providerUnconfigured("No payment provider is configured.");
  },
};

/**
 * Generic HMAC provider adapter. It implements the contract any mobile-money or
 * card gateway can satisfy: create an intent, redirect the customer, then send
 * a signed webhook. Vendor-specific payload mapping belongs in a sibling file -
 * the order and payment modules only ever see NormalizedWebhookEvent.
 */
class HmacPaymentProvider implements PaymentProvider {
  readonly configured = true;
  constructor(
    readonly name: string,
    private readonly apiKey: string,
    private readonly webhookSecret: string,
    private readonly checkoutBaseUrl: string | null,
  ) {}

  async createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    if (!this.configured) throw errors.providerUnconfigured();
    // No live vendor call is made until a vendor is selected; the reference is
    // what the provider echoes back on the signed webhook.
    const providerReference = `${this.name.toLowerCase()}_${input.paymentId}`;
    return {
      providerReference,
      status: "INITIATED",
      checkoutUrl: this.checkoutBaseUrl
        ? `${this.checkoutBaseUrl.replace(/\/$/, "")}/${encodeURIComponent(providerReference)}`
        : null,
      nextStep: this.checkoutBaseUrl ? "REDIRECT_TO_PROVIDER" : "AWAITING_CUSTOMER_CONFIRMATION",
    };
  }

  verifyWebhook(rawBody: string, signature: string | null): NormalizedWebhookEvent {
    if (!signature) throw errors.forbidden("Missing webhook signature.");
    const expected = hmacSha256(this.webhookSecret, rawBody);
    if (!safeEqual(expected, signature.replace(/^sha256=/, ""))) {
      throw errors.forbidden("Webhook signature did not verify.");
    }
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      throw errors.validation("Webhook body is not valid JSON.");
    }
    const eventId = typeof payload.id === "string" ? payload.id : "";
    const eventType = typeof payload.type === "string" ? payload.type : "";
    const reference = typeof payload.reference === "string" ? payload.reference : "";
    if (!eventId || !reference) {
      throw errors.validation("Webhook is missing an event id or reference.");
    }
    const normalized: Record<string, NormalizedWebhookEvent["eventType"]> = {
      "payment.succeeded": "payment.succeeded",
      "payment.failed": "payment.failed",
      "payment.cancelled": "payment.cancelled",
    };
    const mapped = normalized[eventType];
    if (!mapped) throw errors.validation(`Unsupported webhook event type: ${eventType}`);
    return {
      eventId,
      eventType: mapped,
      providerReference: reference,
      amountMinor: typeof payload.amount === "number" ? payload.amount : null,
      currency: typeof payload.currency === "string" ? payload.currency : null,
    };
  }
}

export function getPaymentProvider(providerName?: string): PaymentProvider {
  const config = getConfig();
  const name = config.PAYMENT_PROVIDER.trim();
  if (!name || name === "UNCONFIGURED") return unconfigured;
  // Only the one configured provider is accepted. A different name in the
  // webhook address must not reach an adapter that shares this secret.
  if (providerName !== undefined && providerName.trim().toUpperCase() !== name.toUpperCase()) {
    return unconfigured;
  }
  if (!config.PAYMENT_API_KEY || !config.PAYMENT_WEBHOOK_SECRET) return unconfigured;
  const checkoutBase = process.env.PAYMENT_CHECKOUT_BASE_URL ?? null;
  return new HmacPaymentProvider(name, config.PAYMENT_API_KEY, config.PAYMENT_WEBHOOK_SECRET, checkoutBase);
}

export function paymentProviderStatus() {
  const config = getConfig();
  const configured = config.PAYMENT_PROVIDER !== "UNCONFIGURED" && Boolean(config.PAYMENT_API_KEY);
  return {
    provider: config.PAYMENT_PROVIDER,
    configured,
    devSimulation: config.DEV_PAYMENT_SIMULATION && config.NODE_ENV !== "production",
  };
}
