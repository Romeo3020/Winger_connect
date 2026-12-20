import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requireAdminTwoFactor } from "@/lib/auth/guards";
import { markRefundedByHand } from "@/lib/modules/escrow";

const schema = z.object({
  reference: z.string().trim().min(3).max(120),
  note: z.string().trim().min(10).max(600),
});

/** Support returned the money outside the platform (for example by bank transfer). */
export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const admin = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  markRefundedByHand(admin, { refundId: params.id, ...body });
  return { body: { status: "SUCCEEDED" } };
});
