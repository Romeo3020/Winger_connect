import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requestPasswordReset, resetPasswordWithOtp } from "@/lib/modules/identity";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("request"), identifier: z.string().min(3).max(200) }),
  z.object({
    action: z.literal("confirm"),
    identifier: z.string().min(3).max(200),
    code: z.string().min(4).max(8),
    newPassword: z.string().min(10).max(128),
  }),
]);

export const POST = withApi(async ({ req, ip }) => {
  assertSameOrigin(req);
  const body = schema.parse(await readJson(req));
  if (body.action === "request") {
    const result = await requestPasswordReset({ identifier: body.identifier, ip });
    return {
      body: {
        status: "RESET_REQUESTED",
        message: "If that account exists, a reset code has been sent.",
        ...(result.devOtp ? { devOtp: result.devOtp } : {}),
      },
    };
  }
  resetPasswordWithOtp({ identifier: body.identifier, code: body.code, newPassword: body.newPassword });
  return { body: { status: "PASSWORD_RESET" } };
});
