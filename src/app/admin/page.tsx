import Link from "next/link";
import type { Metadata } from "next";
import { adminDashboard } from "@/lib/modules/reports";
import { runtimeFlags } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import { requirePageStaff } from "@/lib/page-auth";
import { Badge, Stat, StatusPill, formatDateTime } from "@/components/ui";
import { ArrowRight } from "@/components/icons";

export const metadata: Metadata = { title: "Admin dashboard" };

export default async function AdminDashboardPage() {
  await requirePageStaff();
  const data = adminDashboard();
  const flags = runtimeFlags();

  return (
    <div className="stack" style={{ gap: "1.5rem" }}>
      <div className="stat-grid">
        <Stat
          label="Pending applications"
          value={data.pendingApplications}
          hint={<Link href="/admin/seller-applications">Review queue →</Link>}
        />
        <Stat
          label="Certificates to review"
          value={data.pendingCertificates}
          hint={<Link href="/admin/certificates">Open queue →</Link>}
        />
        <Stat label="Orders awaiting payment" value={data.ordersPendingPayment} hint="Expire automatically" />
        <Stat label="In fulfilment" value={data.ordersProcessing} hint={`${data.ordersPaid} paid, not started`} />
        <Stat label="GMV (paid)" value={formatMoney(data.gmvMinor)} hint="All time, verified payments only" />
        <Stat label="Commission recorded" value={formatMoney(data.platformFeesMinor)} hint="Open decision D-12" />
        <Stat label="Active sellers" value={data.activeSellers} hint="Human-approved, non-demo" />
        <Stat label="Active listings" value={data.activeProducts} hint={`${data.users} total users`} />
      </div>

      <div className="grid grid-2" style={{ alignItems: "start", gap: "1.25rem" }}>
        <div className="card stack">
          <div className="row-between">
            <h3 style={{ fontSize: "1.15rem" }}>Latest orders</h3>
            <Link className="btn btn-ghost btn-sm" href="/admin/orders">
              All orders <ArrowRight width={13} height={13} />
            </Link>
          </div>
          {data.recentOrders.length === 0 ? (
            <p className="note" style={{ margin: 0 }}>No orders yet.</p>
          ) : (
            <div className="table-wrap" style={{ border: 0 }}>
              <table className="data" style={{ minWidth: 0 }}>
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <span className="mono">{order.orderNumber}</span>
                        <div className="tiny muted">{formatDateTime(order.createdAt)}</div>
                      </td>
                      <td>{order.customerName}</td>
                      <td>
                        <StatusPill status={order.status} />
                      </td>
                      <td style={{ textAlign: "right" }}>{formatMoney(order.grandTotalMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Integration status</h3>
            <div className="spec-list">
              <div className="spec-row">
                <span>Payments</span>
                <span>
                  <Badge tone={flags.paymentConfigured ? "success" : "gold"}>
                    {flags.paymentConfigured ? flags.paymentProvider : "unconfigured"}
                  </Badge>
                </span>
              </div>
              <div className="spec-row">
                <span>Notifications</span>
                <span>
                  <Badge tone={flags.notificationsConfigured ? "success" : "gold"}>
                    {flags.notificationsConfigured ? flags.notificationProvider : "local outbox"}
                  </Badge>
                </span>
              </div>
              <div className="spec-row">
                <span>Payment simulator</span>
                <span>
                  <Badge tone={flags.devPaymentSimulation ? "clay" : "muted"}>
                    {flags.devPaymentSimulation ? "enabled (dev)" : "disabled"}
                  </Badge>
                </span>
              </div>
              <div className="spec-row">
                <span>Notification backlog</span>
                <span>{data.notificationBacklog} queued</span>
              </div>
            </div>
            <p className="note" style={{ margin: 0 }}>
              Nothing here is claimed as live until credentials are configured and the flow
              is verified end to end.
            </p>
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Low stock watch</h3>
            {data.lowStock.length === 0 ? (
              <p className="note" style={{ margin: 0 }}>No listings at or below 2 units.</p>
            ) : (
              data.lowStock.map((item) => (
                <div key={item.id} className="row-between" style={{ fontSize: "0.85rem" }}>
                  <span>
                    {item.title}
                    <span className="tiny muted"> · {item.sellerName}</span>
                  </span>
                  <Badge tone={item.quantity === 0 ? "danger" : "gold"}>{item.quantity} left</Badge>
                </div>
              ))
            )}
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Security posture</h3>
            <p className="note" style={{ margin: 0 }}>
              Privileged actions require an enrolled second factor. Seller ID documents are
              private and served through short-lived signed links. Every decision here writes
              an audit record.
            </p>
            <Link className="btn btn-outline btn-sm" href="/admin/security">
              Manage two-factor
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
