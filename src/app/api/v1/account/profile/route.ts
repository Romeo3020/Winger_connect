import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { updateProfile } from "@/lib/modules/identity";
import { requireActor } from "@/lib/auth/guards";

const schema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  email: z.string().min(3).max(200).optional(),
  phone: z.string().min(9).max(20).optional(),
});

export const PATCH = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  return { body: { user: updateProfile(resolved, body) } };
});
