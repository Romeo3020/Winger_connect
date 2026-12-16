import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { createCertificate } from "@/lib/modules/trust";
import { requireActor } from "@/lib/auth/guards";

const schema = z.object({
  certificateNo: z.string().min(2).max(80),
  issuer: z.string().min(2).max(160),
  issuedAt: z.string().max(30).optional().nullable(),
  expiresAt: z.string().max(30).optional().nullable(),
  objectKey: z.string().min(5).max(300),
});

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  const certificate = await createCertificate(resolved, { productId: params.id, ...body });
  return { status: 201, body: { certificate } };
});
