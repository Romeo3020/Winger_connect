import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { removeCartItem, updateCartItem } from "@/lib/modules/cart";
import { requireCustomer } from "@/lib/auth/guards";

const schema = z.object({ quantity: z.number().int().min(0).max(20) });

export const PATCH = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireCustomer(actor);
  const body = schema.parse(await readJson(req));
  return { body: { cart: updateCartItem(resolved, params.id, body.quantity) } };
});

export const DELETE = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireCustomer(actor);
  return { body: { cart: removeCartItem(resolved, params.id) } };
});
