import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { createProduct } from "@/lib/modules/catalog";
import { requireActor } from "@/lib/auth/guards";

const schema = z.object({
  title: z.string().min(4).max(120),
  description: z.string().min(30).max(4000),
  categoryId: z.string().uuid(),
  sku: z.string().min(2).max(60),
  priceMinor: z.number().int().positive(),
  quantity: z.number().int().min(0).max(100_000),
  region: z.string().min(2).max(80),
  district: z.string().min(2).max(80),
  images: z
    .array(z.object({ objectKey: z.string().min(5).max(300), altText: z.string().max(160).optional() }))
    .max(6)
    .optional(),
});

export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  return { status: 201, body: { product: createProduct(resolved, body) } };
});
