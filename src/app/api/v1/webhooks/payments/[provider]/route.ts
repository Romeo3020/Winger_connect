import { NextResponse } from "next/server";
import { handlePaymentWebhook } from "@/lib/modules/payments";
import { isAppError } from "@/lib/errors";
import { checkRateLimit, rateLimitKey } from "@/lib/rate-limit";
import { clientIp } from "@/lib/http";

export const runtime = "nodejs";

/**
 * Provider callback. The raw body is needed for HMAC verification, so this
 * route deliberately does not use the JSON helper. State only changes after the
 * signature verifies and the provider event id is new.
 */
export async function POST(
  req: Request,
  ctx: { params: Promise<{ provider: string }> },
): Promise<NextResponse> {
  try {
    const { provider } = await ctx.params;
    const ip = clientIp(req as never);
    checkRateLimit(rateLimitKey("payment-webhook", ip), 120, 60);
    const rawBody = await req.text();
    if (rawBody.length > 64 * 1024) {
      return NextResponse.json({ error: { code: "VALIDATION_FAILED", message: "Body too large." } }, { status: 413 });
    }
    const signature = req.headers.get("x-winger-signature");
    const result = handlePaymentWebhook(provider, rawBody, signature);
    return NextResponse.json(result);
  } catch (error) {
    if (isAppError(error)) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status },
      );
    }
    console.error("payment_webhook_error", error);
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "Webhook could not be processed." } },
      { status: 500 },
    );
  }
}
