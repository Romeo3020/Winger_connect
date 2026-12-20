import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { updateDeliveryStatus } from "@/lib/modules/delivery";
import { requireActor } from "@/lib/auth/guards";

const schema = z.object({
  status: z.enum([
    "AWAITING_ASSIGNMENT",
    "BOOKED",
    "PICKED_UP",
    "IN_TRANSIT",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "FAILED_ATTEMPT",
    "CANCELLED",
    "RETURN_TO_SELLER",
    "LOST",
    "DAMAGED",
  ]),
  note: z.string().max(300).optional(),
  courierName: z.string().max(120).optional(),
  trackingRef: z.string().max(120).optional(),
  courierUserId: z.string().min(1).max(64).optional(),
});

export const PATCH = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  await updateDeliveryStatus(resolved, { deliveryId: params.id, ...body });
  return { body: { status: body.status } };
});
