import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getSellerByUserId } from "@/lib/modules/sellers";
import { sellerReport } from "@/lib/modules/reports";
import { formatMoney } from "@/lib/money";
import { Stat } from "@/components/ui";

export const metadata: Metadata = { title: "Reports" };

export default async function SellerReportsPage() {
  const actor = await requirePageUser("/seller/reports");
  const seller = getSellerByUserId(actor.id);
  if (!seller) redirect("/seller/onboarding");
  const report = sellerReport(actor);

  return (
    <DashShell
      variant="seller"
      title="Reports"
      subtitle="Basic Version 01 summaries. Advanced margin and cohort analytics are Version 02."
      nav={[]}
    >
      <div className="stat-grid" style={{ marginBottom: "1.5rem" }}>
        <Stat label="Paid sales" value={formatMoney(report?.revenueMinor ?? 0)} hint="Item subtotal, paid orders" />
        <Stat label="Units sold" value={report?.itemCount ?? 0} hint="Across all paid orders" />
        <Stat label="Commission recorded" value={formatMoney(report?.commissionMinor ?? 0)} />
        <Stat label="Low-stock listings" value={report?.lowStock.length ?? 0} hint="3 units or fewer" />
      </div>

      <div className="grid grid-2" style={{ alignItems: "start", gap: "1.25rem" }}>
        <div className="card stack">
          <h3 style={{ fontSize: "1.15rem" }}>Top products</h3>
          {report && report.topProducts.length > 0 ? (
            <div className="table-wrap" style={{ border: 0 }}>
              <table className="data" style={{ minWidth: 0 }}>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th style={{ textAlign: "right" }}>Units</th>
                    <th style={{ textAlign: "right" }}>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {report.topProducts.map((product) => (
                    <tr key={product.title}>
                      <td>{product.title}</td>
                      <td style={{ textAlign: "right" }}>{product.units}</td>
                      <td style={{ textAlign: "right" }}>{formatMoney(product.revenueMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="note" style={{ margin: 0 }}>No paid sales yet.</p>
          )}
        </div>

        <div className="card stack">
          <h3 style={{ fontSize: "1.15rem" }}>Fulfilment health</h3>
          <div className="spec-list">
            <div className="spec-row">
              <span>Awaiting acceptance</span>
              <span>{report?.awaitingAcceptance ?? 0}</span>
            </div>
            <div className="spec-row">
              <span>In progress</span>
              <span>{report?.inProgress ?? 0}</span>
            </div>
            <div className="spec-row">
              <span>Fulfilled</span>
              <span>{report?.fulfilled ?? 0}</span>
            </div>
            <div className="spec-row">
              <span>Paid orders</span>
              <span>{report?.paidOrderCount ?? 0}</span>
            </div>
          </div>
          <p className="note" style={{ margin: 0 }}>
            Only orders with verified payment are counted. Pending-payment orders are
            excluded so the numbers cannot overstate activity.
          </p>
        </div>
      </div>
    </DashShell>
  );
}
