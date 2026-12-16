import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { updateSellerOrderStatus } from "@/lib/modules/orders";
import { requireActor } from "@/lib/auth/guards";

const schema = z.object({
  status: z.enum(["ACCEPTED", "READY", "FULFILLED", "REJECTED", "CANCELLED"]),
  note: z.string().max(300).optional(),
});

export const PATCH = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  await updateSellerOrderStatus(resolved, { sellerOrderId: params.id, ...body });
  return { body: { status: body.status } };
});
