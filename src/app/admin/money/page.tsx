import type { Metadata } from "next";
import { getAdminMoney } from "@/lib/modules/escrow";
import { privateUrl } from "@/lib/providers/storage";
import { requirePageStaff } from "@/lib/page-auth";
import { formatMoney } from "@/lib/money";
import { DisputeDecision, LockedHandoverConfirm, PayoutAccountDecision, TransferAction } from "@/components/admin/MoneyTools";
import { Badge, Stat, formatDateTime } from "@/components/ui";
import { DISPUTE_REASONS } from "@/components/orders/holdText";

export const metadata: Metadata = { title: "Held money" };

const REASON_LABEL = Object.fromEntries(DISPUTE_REASONS.map((r) => [r.value, r.label]));

export default async function AdminMoneyPage() {
  const staff = await requirePageStaff();
  const canDecide = staff.roles.includes("ADMIN");
  const money = getAdminMoney();
  const now = Date.now();

  return (
    <div className="stack" style={{ gap: "1.5rem" }}>
      <div className="stat-grid">
        <Stat label="Held for buyers" value={formatMoney(money.totals.heldMinor)} hint="Waiting for handover or checking" />
        <Stat label="Paused by reports" value={formatMoney(money.totals.disputedMinor)} hint={`${money.disputes.length} open`} />
        <Stat label="Payouts in progress" value={formatMoney(money.totals.payingMinor)} />
        <Stat label="Refunds in progress" value={formatMoney(money.totals.refundingMinor)} />
      </div>

      <div className="alert alert-info">
        <span>
          Every decision here is recorded in the audit log and needs two-step sign-in. Decide reports by the date shown,
          and write the reason so both the buyer and the Winger can understand it.
        </span>
      </div>

      <div className="card stack">
        <h3 style={{ fontSize: "1.15rem" }}>Buyer reports</h3>
        {money.disputes.length === 0 ? (
          <p className="note" style={{ margin: 0 }}>No open reports.</p>
        ) : (
          money.disputes.map((dispute) => (
            <div key={dispute.id} className="panel stack" style={{ padding: "0.9rem", gap: "0.4rem" }}>
              <div className="row-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                <strong className="small">
                  Order <span className="mono">{dispute.orderNumber}</span> · {dispute.sellerName}
                </strong>
                <Badge tone={new Date(dispute.decideBy).getTime() < now ? "danger" : "gold"}>
                  Decide by {formatDateTime(dispute.decideBy)}
                </Badge>
              </div>
              <span className="note">
                {dispute.buyerName} · {REASON_LABEL[dispute.reason] ?? dispute.reason} · held{" "}
                {formatMoney(dispute.grossMinor, dispute.currency)}
              </span>
              <p className="small" style={{ margin: 0 }}>
                {dispute.description}
              </p>
              {dispute.evidenceKeys.length > 0 ? (
                <div className="cluster">
                  {dispute.evidenceKeys.map((key, index) => (
                    <a key={key} className="btn btn-outline btn-sm" href={privateUrl(key)} target="_blank" rel="noreferrer">
                      Photo {index + 1}
                    </a>
                  ))}
                </div>
              ) : null}
              {canDecide ? <DisputeDecision disputeId={dispute.id} grossMinor={dispute.grossMinor} /> : null}
            </div>
          ))
        )}
      </div>

      <div className="card stack">
        <h3 style={{ fontSize: "1.15rem" }}>Locked handovers</h3>
        <p className="note" style={{ margin: 0 }}>
          Too many wrong codes were tried on these orders, so the buyer&apos;s code no longer works. Confirm the handover only
          after you have checked with the buyer that the items are in their hands. The checking window then starts as usual.
        </p>
        {money.lockedHandovers.length === 0 ? (
          <p className="note" style={{ margin: 0 }}>None locked.</p>
        ) : (
          money.lockedHandovers.map((locked) => (
            <div key={locked.sellerOrderId} className="panel stack" style={{ padding: "0.8rem", gap: "0.35rem" }}>
              <strong className="small">
                Order <span className="mono">{locked.orderNumber}</span> · {locked.sellerName}
              </strong>
              <span className="note">
                Buyer {locked.buyerName} · held {formatMoney(locked.grossMinor, locked.currency)} · {locked.attempts} wrong
                codes
              </span>
              {canDecide ? <LockedHandoverConfirm sellerOrderId={locked.sellerOrderId} /> : null}
            </div>
          ))
        )}
      </div>

      <div className="card stack">
        <h3 style={{ fontSize: "1.15rem" }}>Refunds not yet confirmed</h3>
        <p className="note" style={{ margin: 0 }}>
          Every refund still waiting for the payment provider, oldest first. A late payment is a payment that arrived after
          its order had closed; it is returned in full.
        </p>
        {money.openRefunds.length === 0 ? (
          <p className="note" style={{ margin: 0 }}>None waiting.</p>
        ) : (
          money.openRefunds.map((refund) => (
            <div key={refund.id} className="row-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
              <span className="small">
                {refund.kind === "LATE_PAYMENT" ? "Late payment" : "Refund"} {formatMoney(refund.amountMinor, refund.currency)} ·{" "}
                <span className="mono">{refund.orderNumber}</span>
              </span>
              <span className="note">
                <Badge tone={refund.status === "FAILED" ? "danger" : "gold"}>{refund.status}</Badge> since{" "}
                {formatDateTime(refund.createdAt)}
              </span>
            </div>
          ))
        )}
      </div>

      <div className="grid grid-2" style={{ alignItems: "start", gap: "1.25rem" }}>
        <div className="card stack">
          <h3 style={{ fontSize: "1.15rem" }}>Transfers that failed</h3>
          {money.failedPayouts.length === 0 && money.failedRefunds.length === 0 ? (
            <p className="note" style={{ margin: 0 }}>Nothing has failed.</p>
          ) : null}
          {money.failedPayouts.map((payout) => (
            <div key={payout.id} className="panel stack" style={{ padding: "0.8rem", gap: "0.35rem" }}>
              <strong className="small">
                Payout {formatMoney(payout.amountMinor)} to {payout.sellerName} · <span className="mono">{payout.orderNumber}</span>
              </strong>
              <span className="note">
                {payout.reason ?? "No reason given"} · tried {payout.attempts} time{payout.attempts === 1 ? "" : "s"}
              </span>
              {canDecide ? <TransferAction kind="payout" id={payout.id} /> : null}
            </div>
          ))}
          {money.failedRefunds.map((refund) => (
            <div key={refund.id} className="panel stack" style={{ padding: "0.8rem", gap: "0.35rem" }}>
              <strong className="small">
                Refund {formatMoney(refund.amountMinor)} · <span className="mono">{refund.orderNumber}</span>
              </strong>
              <span className="note">
                {refund.reason ?? "No reason given"} · tried {refund.attempts} time{refund.attempts === 1 ? "" : "s"}
              </span>
              {canDecide ? <TransferAction kind="refund" id={refund.id} /> : null}
            </div>
          ))}
          {money.waitingForNumber.length > 0 ? (
            <>
              <span className="label">Released, waiting for a payout number</span>
              {money.waitingForNumber.map((row) => (
                <span key={row.sellerName} className="note">
                  {row.sellerName}: {row.count} payout{row.count === 1 ? "" : "s"}, {formatMoney(row.amountMinor)}
                </span>
              ))}
            </>
          ) : null}
        </div>

        <div className="card stack">
          <h3 style={{ fontSize: "1.15rem" }}>Payout numbers to check</h3>
          <p className="note" style={{ margin: 0 }}>
            Check the name on the number matches the Winger&apos;s verified name. Approved numbers can be used after 48 hours.
          </p>
          {money.pendingAccounts.length === 0 ? (
            <p className="note" style={{ margin: 0 }}>None waiting.</p>
          ) : (
            money.pendingAccounts.map((account) => (
              <div key={account.id} className="panel stack" style={{ padding: "0.8rem", gap: "0.35rem" }}>
                <strong className="small">{account.sellerName}</strong>
                <span className="note">
                  <span className="mono">{account.msisdn}</span> · registered to {account.accountName}
                  {account.network ? ` · ${account.network}` : ""} · verified name {account.legalName ?? "unknown"}
                </span>
                <span className="tiny muted">Added {formatDateTime(account.createdAt)}</span>
                {canDecide ? <PayoutAccountDecision accountId={account.id} /> : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
