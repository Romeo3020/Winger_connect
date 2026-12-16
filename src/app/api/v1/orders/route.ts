import { withApi } from "@/lib/http";
import { listCustomerOrders } from "@/lib/modules/orders";
import { requireActor } from "@/lib/auth/guards";

export const GET = withApi(async ({ actor }) => {
  const resolved = requireActor(actor);
  return { body: { orders: listCustomerOrders(resolved) } };
});
