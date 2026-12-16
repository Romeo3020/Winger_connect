import { withApi } from "@/lib/http";
import { listSellerOrders } from "@/lib/modules/orders";
import { requireActor } from "@/lib/auth/guards";

export const GET = withApi(async ({ req, actor }) => {
  const resolved = requireActor(actor);
  const status = new URL(req.url).searchParams.get("status") ?? undefined;
  return { body: { orders: listSellerOrders(resolved, { status }) } };
});
