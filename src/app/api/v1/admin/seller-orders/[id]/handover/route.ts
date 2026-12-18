import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requireAdminTwoFactor } from "@/lib/auth/guards";
import { adminConfirmHandover } from "@/lib/modules/escrow";

const schema = z.object({
  reason: z.string().trim().min(10).max(600),
});

/** Support records a handover the buyer's code could not confirm, for example a locked code. */
export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const admin = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  const result = await adminConfirmHandover(admin, { sellerOrderId: params.id, reason: body.reason });
  return { body: { status: "HANDED_OVER", ...result } };
});
