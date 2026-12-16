import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { resendPhoneOtp, verifyPhoneWithOtp } from "@/lib/modules/identity";
import { requireActor } from "@/lib/auth/guards";
import { errors } from "@/lib/errors";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("verify"), userId: z.string().uuid(), code: z.string().min(4).max(8) }),
  z.object({ action: z.literal("resend"), userId: z.string().uuid() }),
]);

export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const body = schema.parse(await readJson(req));
  const resolved = requireActor(actor);
  if (resolved.id !== body.userId) {
    throw errors.forbidden("You can only verify your own phone number.");
  }
  if (body.action === "verify") {
    verifyPhoneWithOtp({ userId: body.userId, code: body.code });
    return { body: { status: "PHONE_VERIFIED" } };
  }
  const result = await resendPhoneOtp(body.userId);
  return { body: { status: "OTP_SENT", ...(result.devOtp ? { devOtp: result.devOtp } : {}) } };
});
