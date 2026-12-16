import { z } from "zod";
import { withApi, readJson, assertSameOrigin, setSessionCookie } from "@/lib/http";
import { registerUser } from "@/lib/modules/identity";
import { createSession } from "@/lib/auth/session";

const schema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().min(3).max(200),
  phone: z.string().min(9).max(20),
  password: z.string().min(10).max(128),
});

export const POST = withApi(async ({ req, ip }) => {
  assertSameOrigin(req);
  const body = schema.parse(await readJson(req));
  const { user, devOtp } = await registerUser(body, { ip });
  // A fresh registration starts a session so the customer can verify their phone.
  const session = createSession(user.id, { ip });
  await setSessionCookie(session.token, session.expiresAt);
  return {
    status: 201,
    body: { user, requiresPhoneVerification: !user.phoneVerified, ...(devOtp ? { devOtp } : {}) },
  };
});
