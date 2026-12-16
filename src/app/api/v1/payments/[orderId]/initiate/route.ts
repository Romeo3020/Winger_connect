import { withApi, assertSameOrigin } from "@/lib/http";
import { initiatePayment } from "@/lib/modules/payments";
import { requireCustomer } from "@/lib/auth/guards";
import { checkRateLimit, rateLimitKey } from "@/lib/rate-limit";

export const POST = withApi<{ orderId: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireCustomer(actor);
  checkRateLimit(rateLimitKey("payment-initiate", resolved.id), 20, 900);
  const payment = await initiatePayment(resolved, params.orderId);
  return { body: { payment } };
});
