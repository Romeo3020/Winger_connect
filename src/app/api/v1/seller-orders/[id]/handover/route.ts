import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requireActor } from "@/lib/auth/guards";
import { checkRateLimit, rateLimitKey } from "@/lib/rate-limit";
import { confirmHandover } from "@/lib/modules/escrow";

const schema = z.object({ code: z.string().trim().regex(/^\d{4}$/, "Enter the 4-digit code.") });

/** The Winger or courier enters the buyer's handover code when the items change hands. */
export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  checkRateLimit(rateLimitKey("handover", resolved.id), 20, 3600);
  const body = schema.parse(await readJson(req));
  const result = await confirmHandover(resolved, { sellerOrderId: params.id, code: body.code });
  return { body: { status: "HANDED_OVER", releaseAfter: result.releaseAfter } };
});
