import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requireAdminTwoFactor } from "@/lib/auth/guards";
import { retryTransfer, sendQueuedMoney } from "@/lib/modules/escrow";

const schema = z.object({ note: z.string().trim().min(5).max(600) });

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const admin = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  retryTransfer(admin, { kind: "REFUND", id: params.id, note: body.note });
  const sent = await sendQueuedMoney();
  return { body: { status: "QUEUED", ...sent } };
});
