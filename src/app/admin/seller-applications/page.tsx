import Link from "next/link";
import type { Metadata } from "next";
import { listApplications, type VerificationStatus } from "@/lib/modules/sellers";
import { requirePageStaff } from "@/lib/page-auth";
import { Badge, StatusPill, formatDateTime } from "@/components/ui";

export const metadata: Metadata = { title: "Seller applications" };

const FILTERS: { label: string; value: VerificationStatus | "ALL" }[] = [
  { label: "Pending", value: "PENDING" },
  { label: "Approved", value: "APPROVED" },
  { label: "Changes requested", value: "CHANGES_REQUESTED" },
  { label: "Rejected", value: "REJECTED" },
  { label: "All", value: "ALL" },
];

export default async function SellerApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  await requirePageStaff();
  const params = await searchParams;
  const status = (params.status ?? "PENDING") as VerificationStatus | "ALL";
  const page = Math.max(1, Number(params.page ?? 1));
  const { rows, total } = listApplications({ status, limit: 25, offset: (page - 1) * 25 });

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <div className="cluster">
        {FILTERS.map((filter) => (
          <Link
            key={filter.value}
            href={`/admin/seller-applications?status=${filter.value}`}
            className={`nav-link ${status === filter.value ? "is-active" : ""}`}
          >
            {filter.label}
          </Link>
        ))}
        <span className="note" style={{ marginLeft: "auto" }}>{total} case{total === 1 ? "" : "s"}</span>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state">
          <h3>Nothing in this queue</h3>
          <p className="muted small">New applications appear here as soon as a Winger submits them.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Shop</th>
                <th>Applicant</th>
                <th>Location</th>
                <th>Documents</th>
                <th>Submitted</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.caseId}>
                  <td>
                    <strong>{row.shopName}</strong>
                    <div className="tiny muted">/{row.slug}</div>
                  </td>
                  <td>
                    {row.applicantName}
                    <div className="tiny muted">{row.applicantEmail}</div>
                  </td>
                  <td className="muted">
                    {row.district}, {row.region}
                  </td>
                  <td>
                    <Badge tone={row.pendingDocuments > 0 ? "gold" : "muted"}>
                      {row.documentCount} uploaded
                    </Badge>
                  </td>
                  <td>{formatDateTime(row.submittedAt)}</td>
                  <td>
                    <StatusPill status={row.status} />
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <Link className="btn btn-ghost btn-sm" href={`/admin/seller-applications/${row.caseId}`}>
                      Review
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
