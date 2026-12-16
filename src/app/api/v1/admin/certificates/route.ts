import { withApi } from "@/lib/http";
import { listCertificates, type CertificateStatus } from "@/lib/modules/trust";
import { requireStaff } from "@/lib/auth/guards";
import { privateUrl } from "@/lib/providers/storage";

export const GET = withApi(async ({ req, actor }) => {
  requireStaff(actor);
  const status = (new URL(req.url).searchParams.get("status") ?? "PENDING_REVIEW") as CertificateStatus | "ALL";
  const rows = listCertificates({ status });
  return {
    body: {
      certificates: rows.map((row) => ({ ...row, url: privateUrl(row.objectKey) })),
    },
  };
});
