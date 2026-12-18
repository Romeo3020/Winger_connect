import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getSellerByUserId } from "@/lib/modules/sellers";
import { getSellerMoney } from "@/lib/modules/escrow";
import { formatMoney } from "@/lib/money";
import { Badge, Stat, StatusPill, formatDateTime } from "@/components/ui";
import { PayoutNumberForm } from "@/components/seller/PayoutNumberForm";

export const metadata: Metadata = { title: "Payouts" };

const ACCOUNT_TONE: Record<string, "gold" | "success" | "danger" | "muted"> = {
  PENDING_APPROVAL: "gold",
  APPROVED: "success",
  REJECTED: "danger",
};

export default async function SellerPayoutsPage() {
  const actor = await requirePageUser("/seller/payouts");
  const seller = getSellerByUserId(actor.id);
  if (!seller) redirect("/seller/onboarding");
  const money = getSellerMoney(actor);
  const now = Date.now();

  return (
    <DashShell
      variant="seller"
      title="Payouts"
      subtitle="Buyers' payments are held until they have the items, then paid to your mobile money number."
      nav={[]}
    >
      <div className="stat-grid" style={{ marginBottom: "1.5rem" }}>
        <Stat label="Held for orders" value={formatMoney(money.totals.heldMinor)} hint="Items not yet handed over" />
        <Stat label="Buyer checking" value={formatMoney(money.totals.checkingMinor)} hint="Released when checking time ends" />
        <Stat label="Being paid" value={formatMoney(money.totals.payingMinor)} hint="Released, payout in progress" />
        <Stat label="Paid to you" value={formatMoney(money.totals.paidMinor)} />
      </div>
      {money.totals.disputedMinor > 0 ? (
        <div className="alert alert-warn" style={{ marginBottom: "1.25rem" }}>
          <span>
            {formatMoney(money.totals.disputedMinor)} is paused while our team looks at a buyer&apos;s report.
          </span>
        </div>
      ) : null}

      <div className="grid grid-2" style={{ gap: "1.25rem", alignItems: "start" }}>
        <div className="card stack">
          <h3 style={{ fontSize: "1.15rem" }}>Payout number</h3>
          {!money.hasUsableAccount ? (
            <div className="alert alert-warn">
              <span>You have no payout number ready yet. Released money waits safely until one is approved.</span>
            </div>
          ) : null}
          {money.accounts.length > 0 ? (
            <div className="spec-list">
              {money.accounts.map((account) => (
                <div key={account.id} className="spec-row">
                  <span>
                    <span className="mono">{account.number}</span> · {account.accountName}
                    {account.network ? ` · ${account.network}` : ""}
                    {account.decisionNote ? (
                      <>
                        <br />
                        <span className="note">{account.decisionNote}</span>
                      </>
                    ) : null}
                  </span>
                  <span>
                    {account.inUse ? (
                      <Badge tone="success">In use</Badge>
                    ) : account.status === "APPROVED" && account.usableAfter && new Date(account.usableAfter).getTime() > now ? (
                      <Badge tone="gold">Usable from {formatDateTime(account.usableAfter)}</Badge>
                    ) : (
                      <Badge tone={ACCOUNT_TONE[account.status] ?? "muted"}>
                        {account.status.replaceAll("_", " ").toLowerCase()}
                      </Badge>
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          <PayoutNumberForm />
        </div>

        <div className="card stack">
          <h3 style={{ fontSize: "1.15rem" }}>Recent payouts</h3>
          {money.payouts.length === 0 ? (
            <p className="note" style={{ margin: 0 }}>No payouts yet.</p>
          ) : (
            <div className="table-wrap" style={{ border: 0 }}>
              <table className="data" style={{ minWidth: 0 }}>
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {money.payouts.map((payout) => (
                    <tr key={payout.id}>
                      <td className="mono small">{payout.orderNumber}</td>
                      <td>{formatMoney(payout.amountMinor)}</td>
                      <td>
                        <StatusPill status={payout.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </DashShell>
  );
}
