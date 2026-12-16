import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { addToCart, getCart } from "@/lib/modules/cart";
import { requireCustomer } from "@/lib/auth/guards";

const schema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1).max(20).optional(),
});

export const GET = withApi(async ({ actor }) => {
  const resolved = requireCustomer(actor);
  return { body: { cart: getCart(resolved.id) } };
});

export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireCustomer(actor);
  const body = schema.parse(await readJson(req));
  return { status: 201, body: { cart: addToCart(resolved, body) } };
});
