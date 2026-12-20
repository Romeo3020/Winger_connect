import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requireActor } from "@/lib/auth/guards";
import { checkRateLimit, rateLimitKey } from "@/lib/rate-limit";
import { getSellerMoney, submitPayoutAccount } from "@/lib/modules/escrow";

const schema = z.object({
  msisdn: z.string().trim().min(9).max(20),
  accountName: z.string().trim().min(3).max(120),
  network: z.string().trim().max(40).optional(),
});

export const GET = withApi(async ({ actor }) => {
  const resolved = requireActor(actor);
  return { body: getSellerMoney(resolved) };
});

/** Adds a payout number. It waits for admin approval and then a waiting period. */
export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  checkRateLimit(rateLimitKey("payout-account", resolved.id), 5, 86_400);
  const body = schema.parse(await readJson(req));
  const result = await submitPayoutAccount(resolved, body);
  return { status: 201, body: { id: result.id, status: "PENDING_APPROVAL" } };
});
