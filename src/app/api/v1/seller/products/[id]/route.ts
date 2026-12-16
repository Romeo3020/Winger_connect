import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { getSellerProduct, updateProduct } from "@/lib/modules/catalog";
import { requireActor } from "@/lib/auth/guards";

export const GET = withApi<{ id: string }>(async ({ params, actor }) => {
  const resolved = requireActor(actor);
  return { body: { product: getSellerProduct(resolved, params.id) } };
});

const schema = z.object({
  title: z.string().min(4).max(120).optional(),
  description: z.string().min(30).max(4000).optional(),
  categoryId: z.string().uuid().optional(),
  sku: z.string().min(2).max(60).optional(),
  priceMinor: z.number().int().positive().optional(),
  region: z.string().min(2).max(80).optional(),
  district: z.string().min(2).max(80).optional(),
  images: z
    .array(z.object({ objectKey: z.string().min(5).max(300), altText: z.string().max(160).optional() }))
    .max(6)
    .optional(),
});

export const PATCH = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  updateProduct(resolved, params.id, body);
  return { body: { product: getSellerProduct(resolved, params.id) } };
});
