import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { cancelOrder, confirmReceipt, getOrderForActor } from "@/lib/modules/orders";
import { requireActor } from "@/lib/auth/guards";
import { sendQueuedMoney } from "@/lib/modules/escrow";

export const GET = withApi<{ id: string }>(async ({ params, actor }) => {
  const resolved = requireActor(actor);
  return { body: { order: getOrderForActor(resolved, params.id) } };
});

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), reason: z.string().min(5).max(300) }),
  z.object({ action: z.literal("confirm-receipt") }),
]);

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = actionSchema.parse(await readJson(req));
  if (body.action === "cancel") {
    cancelOrder(resolved, { orderId: params.id, reason: body.reason });
  } else {
    confirmReceipt(resolved, params.id);
  }
  // A cancellation queues refunds and a confirmation queues payouts: send them now.
  await sendQueuedMoney();
  return { body: { order: getOrderForActor(resolved, params.id) } };
});
