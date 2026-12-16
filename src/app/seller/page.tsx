import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getSellerByUserId, isSellerApproved, publicVerification } from "@/lib/modules/sellers";
import { sellerReport } from "@/lib/modules/reports";
import { listSellerOrders } from "@/lib/modules/orders";
import { formatMoney } from "@/lib/money";
import { Badge, Stat, StatusPill, VerifiedMark, formatDateTime } from "@/components/ui";
import { ArrowRight } from "@/components/icons";

export const metadata: Metadata = { title: "Winger dashboard" };

export default async function SellerDashboard() {
  const actor = await requirePageUser("/seller");
  const seller = getSellerByUserId(actor.id);
  if (!seller) redirect("/seller/onboarding");
  const report = sellerReport(actor);
  const approved = isSellerApproved(seller);
  const badge = publicVerification(seller);
  const recentOrders = seller.status === "APPROVED" ? listSellerOrders(actor).slice(0, 5) : [];

  return (
    <DashShell
      variant="seller"
      title={seller.shopName.replace("Demo Winger: ", "")}
      subtitle={`${seller.district}, ${seller.region}`}
      nav={[]}
      headerActions={
        <>
          <VerifiedMark state={badge.state} label={badge.label} />
          <Link className="btn btn-primary btn-sm" href="/seller/products/new">
            New listing
          </Link>
        </>
      }
      notice={
        !approved ? (
          <div className="alert alert-warn" style={{ marginBottom: "1.25rem" }}>
            <span>
              <strong>Selling is disabled until verification is approved.</strong>{" "}
              {seller.status === "PENDING"
                ? "Your application is in the review queue."
                : seller.status === "CHANGES_REQUESTED"
                  ? "The reviewer asked for changes."
                  : seller.status === "REJECTED"
                    ? "Your application was not approved."
                    : "Complete your application to start listing."}{" "}
              <Link href="/seller/verification" style={{ textDecoration: "underline" }}>
                View verification
              </Link>
            </span>
          </div>
        ) : null
      }
    >
      <div className="stat-grid" style={{ marginBottom: "1.5rem" }}>
        <Stat
          label="Paid sales"
          value={formatMoney(report?.revenueMinor ?? 0)}
          hint={`${report?.paidOrderCount ?? 0} paid orders · ${report?.itemCount ?? 0} units`}
        />
        <Stat
          label="Awaiting acceptance"
          value={report?.awaitingAcceptance ?? 0}
          hint="Accept within the agreed window"
        />
        <Stat label="In progress" value={report?.inProgress ?? 0} hint="Accepted or ready" />
        <Stat label="Fulfilled" value={report?.fulfilled ?? 0} hint="Delivered or collected" />
      </div>

      <div className="grid grid-2" style={{ gap: "1.25rem", alignItems: "start" }}>
        <div className="card stack">
          <div className="row-between">
            <h3 style={{ fontSize: "1.15rem" }}>Recent orders</h3>
            <Link className="btn btn-ghost btn-sm" href="/seller/orders">
              All orders <ArrowRight width={13} height={13} />
            </Link>
          </div>
          {recentOrders.length === 0 ? (
            <p className="note" style={{ margin: 0 }}>
              No orders yet. Once a customer pays, the order appears here automatically.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="data" style={{ minWidth: 0 }}>
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Items</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <Link href={`/seller/orders/${order.id}`} className="mono">
                          {order.orderNumber}
                        </Link>
                        <div className="tiny muted">{formatDateTime(order.createdAt)}</div>
                      </td>
                      <td className="muted">{order.itemSummary}</td>
                      <td>
                        <StatusPill status={order.status} />
                      </td>
                      <td style={{ textAlign: "right" }}>{formatMoney(order.subtotalMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="card stack">
            <div className="row-between">
              <h3 style={{ fontSize: "1.15rem" }}>Low stock</h3>
              <Link className="btn btn-ghost btn-sm" href="/seller/products">
                Manage
              </Link>
            </div>
            {report && report.lowStock.length > 0 ? (
              report.lowStock.map((item) => (
                <div key={item.id} className="row-between" style={{ fontSize: "0.88rem" }}>
                  <span>{item.title}</span>
                  <Badge tone={item.quantity === 0 ? "danger" : "gold"}>{item.quantity} left</Badge>
                </div>
              ))
            ) : (
              <p className="note" style={{ margin: 0 }}>
                No low-stock listings. Stock below 3 units appears here.
              </p>
            )}
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Top sellers</h3>
            {report && report.topProducts.length > 0 ? (
              report.topProducts.map((product) => (
                <div key={product.title} className="row-between" style={{ fontSize: "0.88rem", gap: "1rem" }}>
                  <span>{product.title}</span>
                  <span className="muted tiny">
                    {product.units} units · {formatMoney(product.revenueMinor)}
                  </span>
                </div>
              ))
            ) : (
              <p className="note" style={{ margin: 0 }}>
                Sales data appears after your first paid order.
              </p>
            )}
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Commission</h3>
            <p className="note" style={{ margin: 0 }}>
              Recorded commission on your paid orders:{" "}
              <strong>{formatMoney(report?.commissionMinor ?? 0)}</strong>
            </p>
            <Badge tone="muted">Rate set centrally · open decision D-12</Badge>
          </div>
        </div>
      </div>
    </DashShell>
  );
}
