import { withApi } from "@/lib/http";
import { getOrderForActor } from "@/lib/modules/orders";
import { requireActor } from "@/lib/auth/guards";
import { errors } from "@/lib/errors";
import { getDb } from "@/lib/db";

export const GET = withApi<{ id: string }>(async ({ params, actor }) => {
  const resolved = requireActor(actor);
  const row = getDb()
    .prepare("SELECT order_id FROM seller_orders WHERE id = ?")
    .get(params.id) as { order_id: string } | undefined;
  if (!row) throw errors.notFound("That seller order was not found.");
  return { body: { order: getOrderForActor(resolved, row.order_id) } };
});
