import type { Metadata } from "next";
import { listAuditLogs } from "@/lib/audit";
import { requirePageStaff } from "@/lib/page-auth";
import { Badge, formatDateTime } from "@/components/ui";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; action?: string; entityType?: string }>;
}) {
  await requirePageStaff();
  const params = await searchParams;
  const page = Math.max(1, Number(params.page ?? 1));
  const { rows, total } = listAuditLogs({
    limit: 50,
    offset: (page - 1) * 50,
    action: params.action,
    entityType: params.entityType,
  });
  const pages = Math.max(1, Math.ceil(total / 50));

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <div className="row-between">
        <p className="note" style={{ margin: 0, maxWidth: "70ch" }}>
          Append-only record of privileged and financially meaningful actions. Passwords,
          OTPs and identity document contents are never written here.
        </p>
        <Badge tone="muted">{total} events</Badge>
      </div>

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>When</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Entity</th>
              <th>Metadata</th>
              <th>IP</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(row.created_at)}</td>
                <td>
                  {row.actor_name ?? "system"}
                  <div className="tiny muted">{row.actor_role ?? "—"}</div>
                </td>
                <td>
                  <span className="mono tiny">{row.action}</span>
                </td>
                <td>
                  {row.entity_type}
                  <div className="tiny muted mono">{row.entity_id?.slice(0, 8) ?? "—"}</div>
                </td>
                <td className="tiny muted" style={{ maxWidth: "320px", wordBreak: "break-word" }}>
                  {row.metadata ?? "—"}
                </td>
                <td className="mono tiny">{row.ip ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pages > 1 ? (
        <div className="pagination">
          {Array.from({ length: Math.min(pages, 8) }, (_, index) => index + 1).map((number) => (
            <a
              key={number}
              className={`page-link ${number === page ? "is-active" : ""}`}
              href={`/admin/audit-logs?page=${number}`}
            >
              {number}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
