"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { Badge } from "@/components/ui";

export function SellerOrderActions({
  sellerOrderId,
  status,
  delivery,
  deliveryTransitions,
}: {
  sellerOrderId: string;
  status: string;
  delivery: { id: string; status: string; method: string } | null;
  deliveryTransitions: string[];
}) {
  const router = useRouter();
  const { run, submitting, error } = useSubmit();
  const [note, setNote] = useState("");
  const [deliveryStatus, setDeliveryStatus] = useState(deliveryTransitions[0] ?? "");
  const [courierName, setCourierName] = useState("");
  const [trackingRef, setTrackingRef] = useState("");

  async function updateSellerOrder(next: string) {
    await run(`/api/v1/seller-orders/${sellerOrderId}/status`, { body: { status: next, note: note || undefined } });
    setNote("");
  }

  return (
    <div className="stack" style={{ gap: "0.9rem" }}>
      <div className="stack" style={{ gap: "0.45rem" }}>
        <span className="label">Fulfilment</span>
        <div className="cluster">
          {status === "AWAITING_SELLER_ACCEPTANCE" ? (
            <>
              <button className="btn btn-primary btn-sm" disabled={submitting} onClick={() => updateSellerOrder("ACCEPTED")}>
                Accept order
              </button>
              <button className="btn btn-outline btn-sm" disabled={submitting} onClick={() => updateSellerOrder("REJECTED")}>
                Reject
              </button>
            </>
          ) : null}
          {status === "ACCEPTED" ? (
            <button className="btn btn-primary btn-sm" disabled={submitting} onClick={() => updateSellerOrder("READY")}>
              Mark ready
            </button>
          ) : null}
          {status === "READY" && delivery?.method === "PICKUP" ? (
            <button className="btn btn-primary btn-sm" disabled={submitting} onClick={() => updateSellerOrder("FULFILLED")}>
              Mark collected
            </button>
          ) : null}
          {["FULFILLED", "REJECTED", "CANCELLED"].includes(status) ? (
            <Badge tone="muted">No further fulfilment actions</Badge>
          ) : null}
        </div>
        {["AWAITING_SELLER_ACCEPTANCE", "ACCEPTED"].includes(status) ? (
          <input
            className="input"
            placeholder="Note for the customer (optional)"
            value={note}
            maxLength={300}
            onChange={(event) => setNote(event.target.value)}
          />
        ) : null}
        <p className="note" style={{ margin: 0 }}>
          Rejecting or cancelling marks the order for refund review; the platform does not
          move money automatically.
        </p>
      </div>

      {delivery && delivery.method === "DELIVERY" ? (
        <>
          <div className="divider" />
          <div className="stack" style={{ gap: "0.45rem" }}>
            <span className="label">Delivery status (recorded manually)</span>
            {deliveryTransitions.length === 0 ? (
              <Badge tone="muted">No further delivery transitions</Badge>
            ) : (
              <>
                <select
                  className="select"
                  value={deliveryStatus}
                  onChange={(event) => setDeliveryStatus(event.target.value)}
                  aria-label="Next delivery status"
                >
                  {deliveryTransitions.map((transition) => (
                    <option key={transition} value={transition}>
                      {transition.replaceAll("_", " ").toLowerCase()}
                    </option>
                  ))}
                </select>
                {deliveryStatus === "BOOKED" ? (
                  <input
                    className="input"
                    placeholder="Courier or rider name"
                    value={courierName}
                    maxLength={120}
                    onChange={(event) => setCourierName(event.target.value)}
                  />
                ) : null}
                <input
                  className="input"
                  placeholder="Tracking reference (optional)"
                  value={trackingRef}
                  maxLength={120}
                  onChange={(event) => setTrackingRef(event.target.value)}
                />
                <input
                  className="input"
                  placeholder="Note (optional)"
                  value={note}
                  maxLength={300}
                  onChange={(event) => setNote(event.target.value)}
                />
                <button
                  className="btn btn-outline btn-sm"
                  disabled={submitting}
                  onClick={async () => {
                    const result = await run(`/api/v1/deliveries/${delivery.id}/status`, {
                      method: "PATCH",
                      body: {
                        status: deliveryStatus,
                        courierName: courierName || undefined,
                        trackingRef: trackingRef || undefined,
                        note: note || undefined,
                      },
                    });
                    if (result) {
                      setNote("");
                      router.refresh();
                    }
                  }}
                >
                  Record delivery update
                </button>
                <p className="note" style={{ margin: 0 }}>
                  These updates are labelled as manually entered, never as live courier
                  events. Marking delivered fulfils the order.
                </p>
              </>
            )}
          </div>
        </>
      ) : null}

      {error ? <div className="alert alert-error">{error}</div> : null}
    </div>
  );
}
