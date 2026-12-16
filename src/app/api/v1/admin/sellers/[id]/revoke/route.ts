import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { revokeVerification } from "@/lib/modules/sellers";
import { requireAdminTwoFactor } from "@/lib/auth/guards";

const schema = z.object({ reason: z.string().min(10).max(600) });

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  await revokeVerification(resolved, { wingerId: params.id, reason: body.reason });
  return { body: { status: "REVOKED" } };
});
