import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { adjustInventory } from "@/lib/modules/catalog";
import { requireActor } from "@/lib/auth/guards";

const schema = z.object({
  mode: z.enum(["SET", "DELTA"]),
  value: z.number().int().min(-100_000).max(100_000),
  note: z.string().max(200).optional(),
});

export const PATCH = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  const result = adjustInventory(resolved, { productId: params.id, ...body });
  return { body: result };
});
