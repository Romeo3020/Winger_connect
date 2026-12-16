import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { createReview } from "@/lib/modules/trust";
import { requireCustomer } from "@/lib/auth/guards";
import { checkRateLimit, rateLimitKey } from "@/lib/rate-limit";

const schema = z.object({
  orderItemId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  title: z.string().max(120).optional(),
  comment: z.string().max(1000).optional(),
});

export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireCustomer(actor);
  checkRateLimit(rateLimitKey("review", resolved.id), 10, 3600);
  const body = schema.parse(await readJson(req));
  return { status: 201, body: { review: await createReview(resolved, body) } };
});
