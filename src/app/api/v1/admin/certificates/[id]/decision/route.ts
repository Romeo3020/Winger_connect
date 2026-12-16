import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { decideCertificate } from "@/lib/modules/trust";
import { requireStaff, requireAdminTwoFactor } from "@/lib/auth/guards";

const schema = z.object({
  decision: z.enum(["APPROVED", "REJECTED", "EXPIRED"]),
  reason: z.string().min(10).max(600),
});

export const POST = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const staff = requireStaff(actor);
  // Certificate decisions are moderation actions; admins additionally need 2FA.
  if (staff.roles.includes("ADMIN")) requireAdminTwoFactor(staff);
  const body = schema.parse(await readJson(req));
  await decideCertificate(staff, { certificateId: params.id, ...body });
  return { body: { status: body.decision } };
});
