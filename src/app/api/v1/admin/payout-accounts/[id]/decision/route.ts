import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requireAdminTwoFactor } from "@/lib/auth/guards";
import { decidePayoutAccount } from "@/lib/modules/escrow";

const schema = z.object({
  approve: z.boolean(),
  note: z.string().trim().min(10).max(600),
});

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const admin = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  const result = await decidePayoutAccount(admin, { accountId: params.id, ...body });
  return { body: { status: body.approve ? "APPROVED" : "REJECTED", ...result } };
});
