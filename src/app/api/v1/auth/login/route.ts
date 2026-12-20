import { z } from "zod";
import { withApi, readJson, assertSameOrigin, setSessionCookie } from "@/lib/http";
import { authenticate } from "@/lib/modules/identity";

const schema = z.object({
  identifier: z.string().min(3).max(200),
  password: z.string().min(1).max(200),
});

export const POST = withApi(async ({ req, ip }) => {
  assertSameOrigin(req);
  const body = schema.parse(await readJson(req));
  const result = authenticate({ ...body, ip });
  if (result.token && result.expiresAt) {
    await setSessionCookie(result.token, result.expiresAt);
  }
  return {
    body: {
      status: result.status,
      userId: result.userId,
      roles: result.roles,
      totpEnrollmentRequired: result.totpEnrollmentRequired ?? false,
      ...(result.challenge ? { challenge: result.challenge } : {}),
    },
  };
});
