import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { toggleWishlist, wishlist } from "@/lib/modules/cart";
import { requireActor } from "@/lib/auth/guards";

const schema = z.object({ productId: z.string().uuid() });

export const GET = withApi(async ({ actor }) => {
  const resolved = requireActor(actor);
  return { body: { items: wishlist(resolved.id) } };
});

export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  const saved = toggleWishlist(resolved.id, body.productId);
  return { body: { saved } };
});
