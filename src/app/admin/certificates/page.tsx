import Link from "next/link";
import type { Metadata } from "next";
import { listCertificates, type CertificateStatus } from "@/lib/modules/trust";
import { privateUrl } from "@/lib/providers/storage";
import { requirePageStaff } from "@/lib/page-auth";
import { CertificateDecision } from "@/components/admin/AdminTools";
import { Badge, StatusPill, formatDate, formatDateTime } from "@/components/ui";
import { FileIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Certificates" };

const FILTERS: { label: string; value: CertificateStatus | "ALL" }[] = [
  { label: "Pending review", value: "PENDING_REVIEW" },
  { label: "Approved", value: "APPROVED" },
  { label: "Rejected", value: "REJECTED" },
  { label: "Expired", value: "EXPIRED" },
  { label: "All", value: "ALL" },
];

export default async function CertificatesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const staff = await requirePageStaff();
  const params = await searchParams;
  const status = (params.status ?? "PENDING_REVIEW") as CertificateStatus | "ALL";
  const certificates = listCertificates({ status });
  const canDecide = staff.roles.includes("ADMIN");

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <div className="cluster">
        {FILTERS.map((filter) => (
          <Link
            key={filter.value}
            href={`/admin/certificates?status=${filter.value}`}
            className={`nav-link ${status === filter.value ? "is-active" : ""}`}
          >
            {filter.label}
          </Link>
        ))}
      </div>

      <div className="alert alert-info">
        <span>
          Uploading a certificate is not verification. Approving confirms the document was
          checked against the recorded fields - it is not an independent gemological
          assessment, and the public page says so.
        </span>
      </div>

      {certificates.length === 0 ? (
        <div className="empty-state">
          <h3>No certificates in this view</h3>
          <p className="muted small">Sellers upload authenticity documents from their listing page.</p>
        </div>
      ) : (
        <div className="stack" style={{ gap: "0.9rem" }}>
          {certificates.map((certificate) => (
            <div key={certificate.id} className="card stack">
              <div className="row-between">
                <div>
                  <span className="eyebrow">{certificate.sellerName}</span>
                  <h3 style={{ fontSize: "1.1rem" }}>
                    <Link href={`/products/${certificate.productSlug}`}>{certificate.productTitle}</Link>
                  </h3>
                  <div className="cluster" style={{ marginTop: "0.35rem" }}>
                    <Badge tone="muted">Cert {certificate.certificateNo}</Badge>
                    <Badge tone="muted">{certificate.issuer}</Badge>
                    <span className="note">Issued {formatDate(certificate.issuedAt)}</span>
                  </div>
                </div>
                <StatusPill status={certificate.status} />
              </div>
              <div className="row-between">
                <div className="row" style={{ gap: "0.5rem" }}>
                  <FileIcon width={16} height={16} />
                  <a
                    className="btn btn-outline btn-sm"
                    href={privateUrl(certificate.objectKey)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open document
                  </a>
                  <span className="tiny muted">Uploaded {formatDateTime(certificate.createdAt)}</span>
                </div>
                {canDecide && certificate.status === "PENDING_REVIEW" ? (
                  <CertificateDecision certificateId={certificate.id} />
                ) : null}
              </div>
              {certificate.decisionReason ? (
                <p className="note" style={{ margin: 0 }}>
                  Reviewer note: {certificate.decisionReason}
                  {certificate.reviewedAt ? ` · ${formatDateTime(certificate.reviewedAt)}` : ""}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
