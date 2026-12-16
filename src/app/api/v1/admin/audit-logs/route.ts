import { withApi } from "@/lib/http";
import { listAuditLogs } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/guards";

export const GET = withApi(async ({ req, actor }) => {
  requireStaff(actor);
  const url = new URL(req.url);
  return {
    body: listAuditLogs({
      limit: Number(url.searchParams.get("limit") ?? 50),
      offset: Number(url.searchParams.get("offset") ?? 0),
      action: url.searchParams.get("action") ?? undefined,
      entityType: url.searchParams.get("entityType") ?? undefined,
    }),
  };
});
