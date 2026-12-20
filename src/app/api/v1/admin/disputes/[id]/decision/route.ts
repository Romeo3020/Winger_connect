import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requireAdminTwoFactor } from "@/lib/auth/guards";
import { resolveDispute, sendQueuedMoney } from "@/lib/modules/escrow";

const schema = z.object({
  outcome: z.enum(["REFUND", "RELEASE", "SPLIT"]),
  refundMinor: z.number().int().positive().optional(),
  note: z.string().trim().min(10).max(1000),
});

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const admin = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  const result = await resolveDispute(admin, { disputeId: params.id, ...body });
  await sendQueuedMoney();
  return { body: { status: "RESOLVED", ...result } };
});
