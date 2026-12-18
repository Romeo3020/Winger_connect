import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getActor } from "@/lib/http";
import { getOrderForActor } from "@/lib/modules/orders";
import { isAppError } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import { runtimeFlags } from "@/lib/settings";
import { OrderActions } from "@/components/orders/OrderActions";
import { ReviewForm } from "@/components/orders/ReviewForm";
import { HoldPanel } from "@/components/orders/HoldPanel";
import { holdSummary } from "@/components/orders/holdText";
import { Badge, StatusPill, formatDateTime, formatDate } from "@/components/ui";
import { CheckIcon, ShieldIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Order" };

const ORDER_STEPS = ["PENDING_PAYMENT", "PAID", "PROCESSING", "SHIPPED", "DELIVERED", "COMPLETED"] as const;

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getActor();
  if (!actor) redirect(`/login?next=/orders/${id}`);

  let order;
  try {
    order = getOrderForActor(actor, id);
  } catch (error) {
    if (isAppError(error) && (error.status === 404 || error.status === 403)) notFound();
    throw error;
  }
  const flags = runtimeFlags();
  const currentIndex = ORDER_STEPS.indexOf(order.status as (typeof ORDER_STEPS)[number]);

  return (
    <div className="container section-tight">
      <div className="page-head">
        <div>
          <Link href="/account/orders" className="eyebrow">
            ← All orders
          </Link>
          <h1 style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.5rem)", marginTop: "0.35rem" }}>
            Order {order.orderNumber}
          </h1>
          <div className="row" style={{ gap: "0.5rem", marginTop: "0.5rem", flexWrap: "wrap" }}>
            <StatusPill status={order.status} />
            <StatusPill status={order.paymentStatus} />
            <span className="note">Placed {formatDateTime(order.createdAt)}</span>
          </div>
        </div>
        <div className="card" style={{ minWidth: "240px" }}>
          <OrderActions
            orderId={order.id}
            status={order.status}
            paymentStatus={order.paymentStatus}
            canCancel={order.canCancel}
            canConfirmReceipt={order.canConfirmReceipt}
            devSimulation={flags.devPaymentSimulation}
            paymentConfigured={flags.paymentConfigured}
          />
        </div>
      </div>

      <div className="stack" style={{ gap: "1.5rem" }}>
        <div className="card">
          <h3 style={{ fontSize: "1.2rem", marginBottom: "0.9rem" }}>Progress</h3>
          <div className="timeline">
            {ORDER_STEPS.map((step, index) => {
              const state =
                order.status === "CANCELLED" || order.status === "EXPIRED"
                  ? "cancelled"
                  : index < currentIndex
                    ? "done"
                    : index === currentIndex
                      ? "current"
                      : "todo";
              return (
                <div
                  key={step}
                  className={`timeline-item ${state === "done" ? "is-done" : ""} ${state === "current" ? "is-current" : ""}`}
                >
                  <span className="timeline-dot">{state === "done" ? <CheckIcon width={11} height={11} /> : index + 1}</span>
                  <div className="timeline-body">
                    <strong>{step.replaceAll("_", " ").toLowerCase()}</strong>
                    <p>
                      {step === "PENDING_PAYMENT"
                        ? "Order created and stock reserved."
                        : step === "PAID"
                          ? "Verified payment received."
                          : step === "PROCESSING"
                            ? "Winger accepted and is preparing the pieces."
                            : step === "SHIPPED"
                              ? "Handed to delivery or ready for collection."
                              : step === "DELIVERED"
                                ? "Handed over with your code, or confirmed by you."
                                : "Customer confirmed receipt."}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
          {["CANCELLED", "EXPIRED"].includes(order.status) ? (
            <div className="alert alert-warn">
              <span>
                This order is {order.status.toLowerCase()}
                {order.cancellationReason ? `: ${order.cancellationReason}` : "."} Reserved stock has been released.
              </span>
            </div>
          ) : null}
        </div>

        <div className="checkout-grid">
          <div className="stack" style={{ gap: "1rem" }}>
            {order.sellerOrders.map((sellerOrder) => (
              <div key={sellerOrder.id} className="card stack">
                <div className="row-between">
                  <div>
                    <span className="eyebrow">Fulfilled by</span>
                    <h3 style={{ fontSize: "1.15rem" }}>
                      <Link href={`/sellers/${sellerOrder.sellerSlug}`}>{sellerOrder.sellerName}</Link>
                    </h3>
                  </div>
                  <StatusPill status={sellerOrder.status} />
                </div>

                <div>
                  {sellerOrder.items.map((item) => (
                    <div key={item.id} className="cart-line" style={{ gridTemplateColumns: "64px minmax(0,1fr) auto" }}>
                      <Link href={`/products/${item.productSlug}`} className="cart-thumb" style={{ width: 64, height: 80 }}>
                        {item.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.imageUrl} alt={item.productTitle} />
                        ) : null}
                      </Link>
                      <div>
                        <Link href={`/products/${item.productSlug}`} className="strong small">
                          {item.productTitle}
                        </Link>
                        <p className="note" style={{ margin: "0.15rem 0 0" }}>
                          {item.quantity} × {formatMoney(item.unitPriceMinor)}
                        </p>
                        {item.review ? (
                          <Badge tone="success">Reviewed {item.review.rating}★</Badge>
                        ) : item.eligibleForReview ? (
                          <ReviewForm orderItemId={item.id} productTitle={item.productTitle} />
                        ) : null}
                      </div>
                      <span className="price small">{formatMoney(item.lineTotalMinor)}</span>
                    </div>
                  ))}
                </div>

                {sellerOrder.hold ? (
                  <HoldPanel
                    sellerOrderId={sellerOrder.id}
                    summary={holdSummary(sellerOrder.hold, "buyer")}
                    handoverCode={sellerOrder.hold.handoverCode}
                    handoverLocked={sellerOrder.hold.handoverLocked}
                    canConfirm={sellerOrder.hold.canBuyerConfirm}
                    handedOver={Boolean(sellerOrder.hold.handedOverAt)}
                    canDispute={sellerOrder.hold.canDispute}
                    disputeText={
                      sellerOrder.hold.dispute
                        ? sellerOrder.hold.dispute.status === "OPEN"
                          ? `Your report: ${sellerOrder.hold.dispute.description}`
                          : `Our decision: ${sellerOrder.hold.dispute.decisionNote ?? sellerOrder.hold.dispute.outcome ?? ""}`
                        : null
                    }
                  />
                ) : null}

                {sellerOrder.delivery ? (
                  <div className="panel" style={{ padding: "0.8rem" }}>
                    <div className="row-between">
                      <strong className="small">
                        {sellerOrder.delivery.method === "PICKUP" ? "Collection" : "Delivery"}
                      </strong>
                      <StatusPill status={sellerOrder.delivery.status} />
                    </div>
                    <p className="note" style={{ margin: "0.3rem 0 0" }}>
                      {sellerOrder.delivery.courierName
                        ? `Courier: ${sellerOrder.delivery.courierName}`
                        : "No courier assigned yet"}
                      {sellerOrder.delivery.trackingRef ? ` · Ref ${sellerOrder.delivery.trackingRef}` : ""}
                    </p>
                    {sellerOrder.delivery.events.length > 0 ? (
                      <div className="timeline" style={{ marginTop: "0.6rem" }}>
                        {sellerOrder.delivery.events.map((event, index) => (
                          <div key={`${event.status}-${index}`} className="timeline-item is-done">
                            <span className="timeline-dot">
                              <CheckIcon width={10} height={10} />
                            </span>
                            <div className="timeline-body">
                              <strong>{event.status.replaceAll("_", " ").toLowerCase()}</strong>
                              <p>
                                {formatDateTime(event.occurredAt)} ·{" "}
                                {event.source === "MANUAL" ? "recorded manually" : event.source.toLowerCase()}
                                {event.note ? ` · ${event.note}` : ""}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          <aside className="stack" style={{ gap: "1rem" }}>
            <div className="card stack">
              <h4>Payment</h4>
              <div className="math">
                <div className="math-row">
                  <span className="muted">Items subtotal</span>
                  <span>{formatMoney(order.subtotalMinor, order.currency)}</span>
                </div>
                <div className="math-row">
                  <span className="muted">Delivery</span>
                  <span>{formatMoney(order.deliveryTotalMinor, order.currency)}</span>
                </div>
                <div className="math-row total">
                  <span>Total</span>
                  <span>{formatMoney(order.grandTotalMinor, order.currency)}</span>
                </div>
              </div>
              <p className="note" style={{ margin: 0 }}>
                Amounts were fixed when the order was created. Later listing edits never
                change this snapshot.
              </p>
              <Badge tone={order.paymentStatus === "PAID" ? "success" : "gold"}>
                <ShieldIcon width={12} height={12} /> {order.paymentStatus.replaceAll("_", " ").toLowerCase()}
              </Badge>
              {order.commissions.some((c) => c.commissionMinor > 0) ? (
                <p className="note" style={{ margin: 0 }}>
                  Platform commission recorded:{" "}
                  {order.commissions.map((c) => `${c.sellerName} ${formatMoney(c.commissionMinor)}`).join(", ")}
                </p>
              ) : null}
            </div>

            <div className="card stack">
              <h4>{order.deliveryMethod === "PICKUP" ? "Collection" : "Delivery address"}</h4>
              {order.address ? (
                <p className="small" style={{ margin: 0 }}>
                  <strong>{order.address.recipientName}</strong>
                  <br />
                  {order.address.street}
                  <br />
                  {order.address.district}, {order.address.region}
                  <br />
                  {order.address.phone}
                  {order.address.deliveryNotes ? (
                    <>
                      <br />
                      <span className="muted">{order.address.deliveryNotes}</span>
                    </>
                  ) : null}
                </p>
              ) : (
                <p className="note" style={{ margin: 0 }}>
                  Collection arranged directly with each Winger after they accept.
                </p>
              )}
              {order.customerNote ? (
                <p className="note" style={{ margin: 0 }}>
                  Your note: {order.customerNote}
                </p>
              ) : null}
            </div>

            <div className="card stack">
              <h4>Order details</h4>
              <div className="spec-list">
                <div className="spec-row">
                  <span>Order number</span>
                  <span className="mono">{order.orderNumber}</span>
                </div>
                <div className="spec-row">
                  <span>Placed</span>
                  <span>{formatDate(order.createdAt)}</span>
                </div>
                <div className="spec-row">
                  <span>Paid</span>
                  <span>{formatDate(order.paidAt)}</span>
                </div>
                <div className="spec-row">
                  <span>Customer</span>
                  <span>{order.customerName}</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
