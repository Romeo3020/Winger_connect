import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requireActor } from "@/lib/auth/guards";
import { buyerConfirm, openDispute, sendQueuedMoney } from "@/lib/modules/escrow";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm"), early: z.boolean().optional() }),
  z.object({
    action: z.literal("dispute"),
    reason: z.enum(["NOT_RECEIVED", "NOT_AS_DESCRIBED", "FAKE_OR_WRONG", "DAMAGED", "OTHER"]),
    description: z.string().trim().min(10).max(1500),
    evidenceKeys: z.array(z.string().max(300)).max(4).optional(),
  }),
]);

/** The buyer's actions on the items from one Winger: "It's right" or "Report a problem". */
export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  if (body.action === "confirm") {
    await buyerConfirm(resolved, params.id, undefined, { early: body.early === true });
    await sendQueuedMoney();
    return { body: { status: "RELEASED" } };
  }
  const result = await openDispute(resolved, {
    sellerOrderId: params.id,
    reason: body.reason,
    description: body.description,
    evidenceKeys: body.evidenceKeys,
  });
  return { status: 201, body: { status: "DISPUTED", ...result } };
});
