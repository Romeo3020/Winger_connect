import Link from "next/link";
import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { requirePageStaff } from "@/lib/page-auth";
import { getOrderForActor } from "@/lib/modules/orders";
import { getOrderPayment } from "@/lib/modules/payments";
import { formatMoney } from "@/lib/money";
import { paymentProviderStatus } from "@/lib/providers/payment";
import { ReconcileForm } from "@/components/admin/AdminTools";
import { Badge, StatusPill, formatDateTime } from "@/components/ui";

export const metadata: Metadata = { title: "Orders" };

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const staff = await requirePageStaff();
  const params = await searchParams;
  const status = params.status ?? "";
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT o.*, u.full_name,
              (SELECT COUNT(*) FROM seller_orders so WHERE so.order_id = o.id) AS seller_count
         FROM orders o JOIN users u ON u.id = o.customer_id
        ${status ? "WHERE o.status = ?" : ""}
        ORDER BY o.created_at DESC LIMIT 60`,
    )
    .all(...(status ? [status] : [])) as Record<string, unknown>[];

  const filters = ["", "PENDING_PAYMENT", "PAID", "PROCESSING", "DELIVERED", "CANCELLED", "EXPIRED"];
  // Marking an order paid by hand is only for test data, never real orders.
  const manualReconciliation = paymentProviderStatus().manualReconciliation;
  const canReconcile = staff.roles.includes("ADMIN") && manualReconciliation;

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <div className="cluster">
        {filters.map((filter) => (
          <Link
            key={filter || "all"}
            href={filter ? `/admin/orders?status=${filter}` : "/admin/orders"}
            className={`nav-link ${status === filter ? "is-active" : ""}`}
          >
            {filter ? filter.replaceAll("_", " ").toLowerCase() : "All"}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="empty-state">
          <h3>No orders</h3>
          <p className="muted small">Nothing matches this filter.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Sellers</th>
                <th>Status</th>
                <th>Payment</th>
                <th>Placed</th>
                <th style={{ textAlign: "right" }}>Total</th>
                <th>Support</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const order = (() => {
                  try {
                    return getOrderForActor(staff, String(row.id));
                  } catch {
                    return null;
                  }
                })();
                const payment = getOrderPayment(String(row.id));
                return (
                  <tr key={String(row.id)}>
                    <td className="mono">{String(row.order_number)}</td>
                    <td>{String(row.full_name)}</td>
                    <td>{Number(row.seller_count)}</td>
                    <td>
                      <StatusPill status={String(row.status)} />
                    </td>
                    <td>
                      <StatusPill status={String(row.payment_status)} />
                    </td>
                    <td>{formatDateTime(String(row.created_at))}</td>
                    <td style={{ textAlign: "right" }}>{formatMoney(Number(row.grand_total_minor))}</td>
                    <td>
                      <div className="stack" style={{ gap: "0.3rem" }}>
                        {order ? (
                          <Link className="btn btn-ghost btn-sm" href={`/orders/${String(row.id)}`}>
                            View
                          </Link>
                        ) : null}
                        {row.status === "PENDING_PAYMENT" && canReconcile ? (
                          <ReconcileForm orderId={String(row.id)} />
                        ) : null}
                        {payment ? (
                          <Badge tone="muted">{payment.provider}</Badge>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="note" style={{ margin: 0 }}>
        Manual reconciliation marks an order paid only through an audited admin action with a
        recorded bank reference. Prefer the provider webhook whenever one is configured.
      </p>
    </div>
  );
}
