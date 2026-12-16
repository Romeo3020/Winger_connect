import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { reconcileManually } from "@/lib/modules/payments";
import { requireAdminTwoFactor } from "@/lib/auth/guards";

const schema = z.object({
  providerReference: z.string().min(3).max(120),
  note: z.string().min(15).max(600),
});

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const admin = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  reconcileManually(admin, { orderId: params.id, ...body });
  return { body: { status: "PAID" } };
});
