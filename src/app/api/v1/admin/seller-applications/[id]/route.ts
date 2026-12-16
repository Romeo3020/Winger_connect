import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { decideApplication, getApplicationDetail } from "@/lib/modules/sellers";
import { requireAdminTwoFactor, requireStaff } from "@/lib/auth/guards";
import { errors } from "@/lib/errors";
import { privateUrl } from "@/lib/providers/storage";

export const GET = withApi<{ id: string }>(async ({ params, actor }) => {
  requireStaff(actor);
  const detail = getApplicationDetail(params.id);
  if (!detail) throw errors.notFound("That application was not found.");
  return {
    body: {
      application: {
        ...detail,
        documents: detail.documents.map((doc) => ({
          ...doc,
          // Short-lived signed link only; identity documents are never public.
          url: privateUrl(doc.objectKey),
        })),
      },
    },
  };
});

const schema = z.object({
  decision: z.enum(["APPROVED", "REJECTED", "CHANGES_REQUESTED"]),
  reason: z.string().min(10).max(600),
  validityMonths: z.number().int().min(1).max(36).optional(),
});

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  await decideApplication(resolved, { caseId: params.id, ...body });
  return { body: { status: body.decision } };
});
