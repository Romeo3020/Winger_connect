import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { setProductStatus } from "@/lib/modules/catalog";
import { requireActor } from "@/lib/auth/guards";

const schema = z.object({ status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"]) });

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  setProductStatus(resolved, params.id, body.status);
  return { body: { status: body.status } };
});
