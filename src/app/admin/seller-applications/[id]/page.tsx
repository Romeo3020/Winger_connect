import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getApplicationDetail } from "@/lib/modules/sellers";
import { privateUrl } from "@/lib/providers/storage";
import { requirePageStaff } from "@/lib/page-auth";
import { ApplicationDecision } from "@/components/admin/AdminTools";
import { Badge, StatusPill, formatDateTime } from "@/components/ui";
import { FileIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Review application" };

export default async function ApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requirePageStaff();
  const { id } = await params;
  const application = getApplicationDetail(id);
  if (!application) notFound();
  const canDecide = staff.roles.includes("ADMIN") && application.status === "PENDING";

  return (
    <div className="stack" style={{ gap: "1.25rem" }}>
      <div className="row-between">
        <div>
          <Link href="/admin/seller-applications" className="eyebrow">
            ← Application queue
          </Link>
          <h1 style={{ fontSize: "clamp(1.7rem, 3vw, 2.2rem)", marginTop: "0.3rem" }}>
            {application.shopName}
          </h1>
          <div className="cluster" style={{ marginTop: "0.5rem" }}>
            <StatusPill status={application.status} />
            <Badge tone="muted">{application.district}, {application.region}</Badge>
            <span className="note">Submitted {formatDateTime(application.submittedAt)}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-2" style={{ gap: "1.25rem", alignItems: "start" }}>
        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Applicant</h3>
            <div className="spec-list">
              <div className="spec-row">
                <span>Name</span>
                <span>{application.applicantName}</span>
              </div>
              <div className="spec-row">
                <span>Email</span>
                <span>{application.applicantEmail ?? "—"}</span>
              </div>
              <div className="spec-row">
                <span>Phone</span>
                <span>{application.applicantPhone ?? "—"}</span>
              </div>
              <div className="spec-row">
                <span>Shop slug</span>
                <span className="mono">/{application.slug}</span>
              </div>
            </div>
            <p className="small" style={{ margin: 0 }}>{application.description}</p>
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Documents</h3>
            <p className="note" style={{ margin: 0 }}>
              Private files. Links below are signed for five minutes and only work for
              authorised staff.
            </p>
            {application.documents.map((document) => (
              <div key={document.id} className="row-between panel" style={{ padding: "0.7rem" }}>
                <div className="row" style={{ gap: "0.5rem" }}>
                  <FileIcon width={16} height={16} />
                  <div>
                    <strong className="small">{document.documentType.replaceAll("_", " ")}</strong>
                    <div className="tiny muted">
                      {document.originalName} · {(document.sizeBytes / 1024).toFixed(0)} KB
                    </div>
                  </div>
                </div>
                <a className="btn btn-outline btn-sm" href={privateUrl(document.objectKey)} target="_blank" rel="noreferrer">
                  Open
                </a>
              </div>
            ))}
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Case history</h3>
            <div className="stack" style={{ gap: "0.6rem" }}>
              {application.history.map((entry, index) => (
                <div key={`${entry.submittedAt}-${index}`} className="row-between" style={{ fontSize: "0.85rem" }}>
                  <div>
                    <StatusPill status={entry.status} />
                    <div className="tiny muted" style={{ marginTop: "0.2rem" }}>
                      Submitted {formatDateTime(entry.submittedAt)}
                      {entry.reviewedAt ? ` · reviewed ${formatDateTime(entry.reviewedAt)}` : ""}
                    </div>
                    {entry.reason ? <div className="tiny muted">{entry.reason}</div> : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Decision</h3>
            {canDecide ? (
              <ApplicationDecision caseId={application.caseId} />
            ) : (
              <div className="alert alert-info">
                <span>
                  {application.status === "PENDING"
                    ? "Only an administrator with two-factor enabled can decide this case."
                    : `This case is ${application.status.toLowerCase().replaceAll("_", " ")}.`}
                  {application.reviewerName ? ` Reviewed by ${application.reviewerName}.` : ""}
                  {application.decisionReason ? ` Note: ${application.decisionReason}` : ""}
                </span>
              </div>
            )}
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Reviewer checklist</h3>
            <div className="spec-list small">
              <div className="spec-row">
                <span>Identity document matches</span>
                <span>Manual check</span>
              </div>
              <div className="spec-row">
                <span>Shop photo plausible</span>
                <span>Manual check</span>
              </div>
              <div className="spec-row">
                <span>Location consistent</span>
                <span>Manual check</span>
              </div>
              <div className="spec-row">
                <span>Duplicate shop name</span>
                <span>Check seller list</span>
              </div>
            </div>
            <p className="note" style={{ margin: 0 }}>
              The final checklist and evidence policy are open decisions (D-09, D-10) and
              must be approved before production enabling of verification.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
