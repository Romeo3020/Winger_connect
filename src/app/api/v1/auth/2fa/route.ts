import { z } from "zod";
import { withApi, readJson, assertSameOrigin, setSessionCookie } from "@/lib/http";
import {
  completeTotpLogin,
  confirmTotpEnrollment,
  startTotpEnrollment,
} from "@/lib/modules/identity";
import { requireActor } from "@/lib/auth/guards";
import { errors } from "@/lib/errors";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("login"),
    userId: z.string().uuid(),
    code: z.string().min(6).max(6),
    challenge: z.string().min(16).max(200),
  }),
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("confirm"), code: z.string().min(6).max(6) }),
]);

export const POST = withApi(async ({ req, actor, ip }) => {
  assertSameOrigin(req);
  const body = schema.parse(await readJson(req));
  if (body.action === "login") {
    const session = completeTotpLogin({ userId: body.userId, code: body.code, challenge: body.challenge, ip });
    await setSessionCookie(session.token, session.expiresAt);
    return { body: { status: "SESSION_CREATED" } };
  }
  if (body.action === "start") {
    const resolved = requireActor(actor);
    return { body: startTotpEnrollment(resolved) };
  }
  const resolved = requireActor(actor);
  if (resolved.totpEnabled) throw errors.conflict("Two-factor authentication is already enabled.");
  confirmTotpEnrollment(resolved, body.code);
  return { body: { status: "TOTP_ENABLED" } };
});
