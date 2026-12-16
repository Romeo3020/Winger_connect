import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getSellerByUserId } from "@/lib/modules/sellers";
import { listSellerOrders } from "@/lib/modules/orders";
import { formatMoney } from "@/lib/money";
import { EmptyState, StatusPill, formatDateTime } from "@/components/ui";

export const metadata: Metadata = { title: "Orders" };

export default async function SellerOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const actor = await requirePageUser("/seller/orders");
  const seller = getSellerByUserId(actor.id);
  if (!seller) redirect("/seller/onboarding");
  const { status } = await searchParams;
  const orders = listSellerOrders(actor, { status });

  const filters = [
    { label: "All", value: "" },
    { label: "Awaiting acceptance", value: "AWAITING_SELLER_ACCEPTANCE" },
    { label: "Accepted", value: "ACCEPTED" },
    { label: "Ready", value: "READY" },
    { label: "Fulfilled", value: "FULFILLED" },
  ];

  return (
    <DashShell
      variant="seller"
      title="Orders"
      subtitle="Only your own order items appear here, even when a customer buys from several Wingers at once."
      nav={[]}
    >
      <div className="cluster" style={{ marginBottom: "1rem" }}>
        {filters.map((filter) => (
          <Link
            key={filter.label}
            href={filter.value ? `/seller/orders?status=${filter.value}` : "/seller/orders"}
            className={`nav-link ${status === filter.value || (!status && !filter.value) ? "is-active" : ""}`}
          >
            {filter.label}
          </Link>
        ))}
      </div>

      {orders.length === 0 ? (
        <EmptyState title="No orders in this view">
          Paid orders appear here immediately. Pending-payment orders are not shown until
          payment is verified.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Items</th>
                <th>Delivery</th>
                <th>Fulfilment</th>
                <th style={{ textAlign: "right" }}>Your total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <td>
                    <span className="mono">{order.orderNumber}</span>
                    <div className="tiny muted">{formatDateTime(order.createdAt)}</div>
                  </td>
                  <td>{order.customerName}</td>
                  <td className="muted" style={{ maxWidth: "260px" }}>
                    {order.itemSummary}
                  </td>
                  <td>
                    <StatusPill status={order.deliveryStatus} />
                  </td>
                  <td>
                    <StatusPill status={order.status} />
                  </td>
                  <td style={{ textAlign: "right" }}>{formatMoney(order.subtotalMinor)}</td>
                  <td style={{ textAlign: "right" }}>
                    <Link className="btn btn-ghost btn-sm" href={`/seller/orders/${order.id}`}>
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashShell>
  );
}
