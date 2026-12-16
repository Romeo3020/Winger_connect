import Link from "next/link";
import type { Metadata } from "next";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getSellerByUserId, publicVerification } from "@/lib/modules/sellers";
import { getDb } from "@/lib/db";
import { Badge, StatusPill, formatDateTime, formatDate, VerifiedMark } from "@/components/ui";
import { ShieldIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Verification" };

export default async function SellerVerificationPage() {
  const actor = await requirePageUser("/seller/verification");
  const seller = getSellerByUserId(actor.id);
  const history = seller
    ? (getDb()
        .prepare(
          "SELECT status, submitted_at, reviewed_at, decision_reason FROM verification_cases WHERE winger_id = ? ORDER BY submitted_at DESC",
        )
        .all(seller.id) as { status: string; submitted_at: string; reviewed_at: string | null; decision_reason: string | null }[])
    : [];

  return (
    <DashShell
      variant="seller"
      title="Verification"
      subtitle="Uploading documents is not verification. Each case is decided by a moderator with a recorded reason."
      nav={[]}
      headerActions={
        <Link className="btn btn-outline btn-sm" href="/seller/onboarding">
          {seller && ["PENDING", "APPROVED"].includes(seller.status) ? "View shop profile" : "Edit application"}
        </Link>
      }
    >
      {!seller ? (
        <div className="card stack">
          <h3>No application yet</h3>
          <p className="note" style={{ margin: 0 }}>
            You need a Winger shop before you can list products. Start an application to
            submit your shop details and evidence.
          </p>
          <Link className="btn btn-primary btn-sm" href="/seller/onboarding">
            Start application
          </Link>
        </div>
      ) : (
        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="grid grid-2" style={{ gap: "1.25rem", alignItems: "start" }}>
            <div className="card stack">
              <div className="row-between">
                <div>
                  <span className="eyebrow">Current case</span>
                  <h3 style={{ marginTop: "0.25rem" }}>{seller.shopName}</h3>
                </div>
                <StatusPill status={seller.verification.status ?? seller.status} />
              </div>
              <div className="spec-list">
                <div className="spec-row">
                  <span>Submitted</span>
                  <span>{formatDateTime(seller.verification.submittedAt)}</span>
                </div>
                <div className="spec-row">
                  <span>Reviewed</span>
                  <span>{formatDateTime(seller.verification.reviewedAt)}</span>
                </div>
                <div className="spec-row">
                  <span>Valid until</span>
                  <span>{formatDate(seller.verification.expiresAt)}</span>
                </div>
                <div className="spec-row">
                  <span>Public badge</span>
                  <span>
                    <VerifiedMark state={publicVerification(seller).state} label={publicVerification(seller).label} />
                  </span>
                </div>
              </div>
              {seller.verification.decisionReason ? (
                <div className="panel" style={{ padding: "0.8rem" }}>
                  <span className="label">Reviewer note</span>
                  <p className="small" style={{ margin: "0.3rem 0 0" }}>
                    {seller.verification.decisionReason}
                  </p>
                </div>
              ) : null}
              {seller.isDemo ? (
                <div className="alert alert-warn">
                  <span>
                    This is a seeded demo shop. Approval is simulated for the development
                    catalogue and the public verified badge is disabled.
                  </span>
                </div>
              ) : null}
            </div>

            <div className="card stack">
              <div className="row" style={{ gap: "0.5rem" }}>
                <ShieldIcon width={16} height={16} />
                <h3 style={{ fontSize: "1.1rem" }}>What reviewers check</h3>
              </div>
              <div className="spec-list small">
                <div className="spec-row">
                  <span>Identity</span>
                  <span>National ID or passport</span>
                </div>
                <div className="spec-row">
                  <span>Workshop</span>
                  <span>Photo of the shop or workspace</span>
                </div>
                <div className="spec-row">
                  <span>Business</span>
                  <span>Licence or TIN when available</span>
                </div>
                <div className="spec-row">
                  <span>Validity</span>
                  <span>12 months, then re-review</span>
                </div>
              </div>
              <p className="note" style={{ margin: 0 }}>
                Decisions are logged with the reviewer, timestamp and reason, and shown in
                the audit trail. Revocation instantly removes the badge and pauses listings.
              </p>
              <Badge tone="muted">Open decision D-09 / D-10: evidence checklist and retention</Badge>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Reviewed</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry, index) => (
                  <tr key={`${entry.submitted_at}-${index}`}>
                    <td>#{history.length - index}</td>
                    <td>
                      <StatusPill status={entry.status} />
                    </td>
                    <td>{formatDateTime(entry.submitted_at)}</td>
                    <td>{formatDateTime(entry.reviewed_at)}</td>
                    <td className="muted">{entry.decision_reason ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </DashShell>
  );
}
