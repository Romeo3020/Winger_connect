import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getOrderForActor } from "@/lib/modules/orders";
import { DELIVERY_TRANSITIONS } from "@/lib/modules/delivery";
import { formatMoney } from "@/lib/money";
import { SellerOrderActions } from "@/components/seller/SellerOrderActions";
import { Badge, StatusPill, formatDateTime } from "@/components/ui";
import { holdSummary } from "@/components/orders/holdText";

export const metadata: Metadata = { title: "Seller order" };

export default async function SellerOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePageUser(`/seller/orders/${id}`);

  const order = await (async () => {
    const { getDb } = await import("@/lib/db");
    const row = getDb().prepare("SELECT order_id FROM seller_orders WHERE id = ?").get(id) as
      | { order_id: string }
      | undefined;
    if (!row) return null;
    try {
      return getOrderForActor(actor, row.order_id);
    } catch {
      return null;
    }
  })();

  if (!order || order.sellerOrders.length === 0) redirect("/seller/orders");
  const sellerOrder = order.sellerOrders[0]!;
  const hold = sellerOrder.hold;
  const summary = hold ? holdSummary(hold, "seller") : null;
  const transitions = sellerOrder.delivery
    ? DELIVERY_TRANSITIONS[sellerOrder.delivery.status as keyof typeof DELIVERY_TRANSITIONS] ?? []
    : [];

  return (
    <DashShell
      variant="seller"
      title={`Order ${order.orderNumber}`}
      subtitle={`Placed ${formatDateTime(order.createdAt)} by ${order.customerName}`}
      nav={[]}
      headerActions={
        <>
          <StatusPill status={sellerOrder.status} />
          <Link className="btn btn-ghost btn-sm" href="/seller/orders">
            Back to orders
          </Link>
        </>
      }
    >
      <div className="grid grid-2" style={{ gap: "1.25rem", alignItems: "start" }}>
        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="card stack">
            <div className="row-between">
              <h3 style={{ fontSize: "1.15rem" }}>Your items</h3>
              <Badge tone="muted">{sellerOrder.items.length} lines</Badge>
            </div>
            {sellerOrder.items.map((item) => (
              <div key={item.id} className="cart-line" style={{ gridTemplateColumns: "56px minmax(0,1fr) auto" }}>
                <div className="cart-thumb" style={{ width: 56, height: 68 }}>
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.imageUrl} alt={item.productTitle} />
                  ) : null}
                </div>
                <div>
                  <span className="strong small">{item.productTitle}</span>
                  <p className="note" style={{ margin: "0.15rem 0 0" }}>
                    SKU {item.sku} · {item.quantity} × {formatMoney(item.unitPriceMinor)}
                  </p>
                </div>
                <span className="price small">{formatMoney(item.lineTotalMinor)}</span>
              </div>
            ))}
            <div className="math">
              <div className="math-row">
                <span className="muted">Items subtotal</span>
                <span>{formatMoney(sellerOrder.subtotalMinor)}</span>
              </div>
              <div className="math-row">
                <span className="muted">Delivery fee recorded</span>
                <span>{formatMoney(sellerOrder.deliveryFeeMinor)}</span>
              </div>
              <div className="math-row total">
                <span>Your order value</span>
                <span>{formatMoney(sellerOrder.subtotalMinor)}</span>
              </div>
            </div>
            <p className="note" style={{ margin: 0 }}>
              Platform commission for this order is recorded on the platform side and shown
              in your reports. You are paid to your approved mobile money number once the
              buyer&apos;s checking time ends.
            </p>
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Delivery</h3>
            {sellerOrder.delivery ? (
              <>
                <div className="spec-list">
                  <div className="spec-row">
                    <span>Method</span>
                    <span>{sellerOrder.delivery.method}</span>
                  </div>
                  <div className="spec-row">
                    <span>Status</span>
                    <span>
                      <StatusPill status={sellerOrder.delivery.status} />
                    </span>
                  </div>
                  <div className="spec-row">
                    <span>Courier</span>
                    <span>{sellerOrder.delivery.courierName ?? "Not assigned"}</span>
                  </div>
                  <div className="spec-row">
                    <span>Tracking</span>
                    <span className="mono tiny">{sellerOrder.delivery.trackingRef ?? "—"}</span>
                  </div>
                </div>
                {order.address ? (
                  <div className="panel" style={{ padding: "0.8rem" }}>
                    <span className="label">Deliver to</span>
                    <p className="small" style={{ margin: "0.3rem 0 0" }}>
                      {order.address.recipientName} · {order.address.phone}
                      <br />
                      {order.address.street}, {order.address.district}, {order.address.region}
                      {order.address.deliveryNotes ? (
                        <>
                          <br />
                          <span className="muted">{order.address.deliveryNotes}</span>
                        </>
                      ) : null}
                    </p>
                  </div>
                ) : null}
                {sellerOrder.delivery.events.length > 0 ? (
                  <div className="timeline">
                    {sellerOrder.delivery.events.map((event, index) => (
                      <div key={`${event.status}-${index}`} className="timeline-item is-done">
                        <span className="timeline-dot">{index + 1}</span>
                        <div className="timeline-body">
                          <strong>{event.status.replaceAll("_", " ").toLowerCase()}</strong>
                          <p>
                            {formatDateTime(event.occurredAt)} ·{" "}
                            {event.source === "MANUAL" ? "recorded manually" : event.source.toLowerCase()}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="note" style={{ margin: 0 }}>No delivery record.</p>
            )}
          </div>
        </div>

        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="card">
            <SellerOrderActions
              sellerOrderId={sellerOrder.id}
              status={sellerOrder.status}
              delivery={
                sellerOrder.delivery
                  ? { id: sellerOrder.delivery.id, status: sellerOrder.delivery.status, method: sellerOrder.delivery.method }
                  : null
              }
              deliveryTransitions={[...transitions]}
              handoverRequired={sellerOrder.handoverRequired}
            />
          </div>

          {hold && summary ? (
            <div className="card stack">
              <div className="row-between">
                <h3 style={{ fontSize: "1.1rem" }}>Payment</h3>
                <Badge tone={summary.tone}>{hold.status.toLowerCase()}</Badge>
              </div>
              <strong className="small">{summary.title}</strong>
              <p className="note" style={{ margin: 0 }}>
                {summary.detail}
              </p>
              {hold.dispute ? (
                <p className="note" style={{ margin: 0 }}>
                  Buyer&apos;s report: {hold.dispute.description}
                </p>
              ) : null}
              {hold.status === "RELEASED" && hold.payoutStatus === "AWAITING_ACCOUNT" ? (
                <Link className="btn btn-outline btn-sm" href="/seller/payouts">
                  Add your payout number
                </Link>
              ) : null}
            </div>
          ) : null}

          <div className="card stack">
            <h3 style={{ fontSize: "1.1rem" }}>Customer</h3>
            <div className="spec-list">
              <div className="spec-row">
                <span>Name</span>
                <span>{order.customerName}</span>
              </div>
              <div className="spec-row">
                <span>Note</span>
                <span>{order.customerNote ?? "—"}</span>
              </div>
              <div className="spec-row">
                <span>Payment</span>
                <span>
                  <StatusPill status={order.paymentStatus} />
                </span>
              </div>
            </div>
            <p className="note" style={{ margin: 0 }}>
              Contact details are shared only for fulfilling this order. Do not use them for
              marketing.
            </p>
          </div>
        </div>
      </div>
    </DashShell>
  );
}
