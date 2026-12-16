import Link from "next/link";
import type { Metadata } from "next";
import { requirePageUser } from "@/lib/page-auth";
import { listCustomerOrders } from "@/lib/modules/orders";
import { formatMoney } from "@/lib/money";
import { EmptyState, StatusPill, formatDateTime } from "@/components/ui";

export const metadata: Metadata = { title: "Your orders" };

export default async function OrdersPage() {
  const actor = await requirePageUser("/account/orders");
  const orders = listCustomerOrders(actor);

  return (
    <div className="container section-tight">
      <div className="page-head">
        <div>
          <span className="eyebrow">Account</span>
          <h1 style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.4rem)", marginTop: "0.3rem" }}>
            Your orders
          </h1>
          <p className="muted small" style={{ margin: "0.4rem 0 0" }}>
            Every status change is recorded by the seller or courier who made it.
          </p>
        </div>
        <Link className="btn btn-outline btn-sm" href="/account">
          Account settings
        </Link>
      </div>

      {orders.length === 0 ? (
        <EmptyState
          title="No orders yet"
          action={
            <Link className="btn btn-primary" href="/marketplace">
              Find something you love
            </Link>
          }
        >
          When you place an order it will appear here with live fulfilment and payment
          status.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Order</th>
                <th>Placed</th>
                <th>Items</th>
                <th>Wingers</th>
                <th>Status</th>
                <th>Payment</th>
                <th style={{ textAlign: "right" }}>Total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <td className="mono">{order.orderNumber}</td>
                  <td>{formatDateTime(order.createdAt)}</td>
                  <td>{order.itemCount}</td>
                  <td className="muted">{order.sellerNames || "—"}</td>
                  <td>
                    <StatusPill status={order.status} />
                  </td>
                  <td>
                    <StatusPill status={order.paymentStatus} />
                  </td>
                  <td style={{ textAlign: "right" }}>{formatMoney(order.grandTotalMinor)}</td>
                  <td style={{ textAlign: "right" }}>
                    <Link className="btn btn-ghost btn-sm" href={`/orders/${order.id}`}>
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
