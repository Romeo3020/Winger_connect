import { withApi, assertSameOrigin } from "@/lib/http";
import { simulateDevPayment } from "@/lib/modules/payments";
import { requireCustomer } from "@/lib/auth/guards";

/**
 * Only available when DEV_PAYMENT_SIMULATION=true and NODE_ENV !== production.
 * Every event is recorded with source DEV_SIMULATOR and signature_valid = 0.
 */
export const POST = withApi<{ orderId: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireCustomer(actor);
  const result = await simulateDevPayment(resolved, params.orderId);
  return { body: { ...result, note: "Sandbox simulation. No money moved." } };
});
