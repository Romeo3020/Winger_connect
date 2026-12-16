import { withApi } from "@/lib/http";
import { listApplications, type VerificationStatus } from "@/lib/modules/sellers";
import { requireStaff } from "@/lib/auth/guards";

export const GET = withApi(async ({ req, actor }) => {
  requireStaff(actor);
  const url = new URL(req.url);
  const status = (url.searchParams.get("status") ?? "PENDING") as VerificationStatus | "ALL";
  const page = Number(url.searchParams.get("page") ?? 1);
  return {
    body: listApplications({ status, limit: 25, offset: (Math.max(page, 1) - 1) * 25 }),
  };
});
