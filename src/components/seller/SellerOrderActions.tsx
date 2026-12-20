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
  handoverRequired = false,
}: {
  sellerOrderId: string;
  status: string;
  delivery: { id: string; status: string; method: string } | null;
  deliveryTransitions: string[];
  handoverRequired?: boolean;
}) {
  const router = useRouter();
  const { run, submitting, error } = useSubmit();
  const [note, setNote] = useState("");
  const [deliveryStatus, setDeliveryStatus] = useState(
    (handoverRequired ? deliveryTransitions.filter((t) => t !== "DELIVERED") : deliveryTransitions)[0] ?? "",
  );
  const [courierName, setCourierName] = useState("");
  const [trackingRef, setTrackingRef] = useState("");
  const [code, setCode] = useState("");
  const transitions = handoverRequired
    ? deliveryTransitions.filter((transition) => transition !== "DELIVERED")
    : deliveryTransitions;
  const canHandOver = handoverRequired && ["ACCEPTED", "READY"].includes(status);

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
          {status === "READY" && delivery?.method === "PICKUP" && !handoverRequired ? (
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
          The buyer&apos;s payment is held until they have the items. Rejecting or cancelling
          returns the held money to the buyer.
        </p>
      </div>

      {canHandOver ? (
        <>
          <div className="divider" />
          <div className="stack" style={{ gap: "0.45rem" }}>
            <label className="label" htmlFor={`handover-${sellerOrderId}`}>
              Handover code
            </label>
            <input
              id={`handover-${sellerOrderId}`}
              className="input mono"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{4}"
              maxLength={4}
              placeholder="4-digit code from the buyer"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
            />
            <button
              className="btn btn-primary btn-sm"
              disabled={submitting || code.length !== 4}
              onClick={async () => {
                const result = await run(`/api/v1/seller-orders/${sellerOrderId}/handover`, { body: { code } });
                if (result) setCode("");
              }}
            >
              Confirm handover
            </button>
            <p className="note" style={{ margin: 0 }}>
              Ask for the code only when the buyer has the items in their hands. The buyer then
              has a short time to check them before you are paid.
            </p>
          </div>
        </>
      ) : null}

      {delivery && delivery.method === "DELIVERY" ? (
        <>
          <div className="divider" />
          <div className="stack" style={{ gap: "0.45rem" }}>
            <span className="label">Delivery status (recorded manually)</span>
            {transitions.length === 0 ? (
              <Badge tone="muted">No further delivery transitions</Badge>
            ) : (
              <>
                <select
                  className="select"
                  value={deliveryStatus}
                  onChange={(event) => setDeliveryStatus(event.target.value)}
                  aria-label="Next delivery status"
                >
                  {transitions.map((transition) => (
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
                  events.{handoverRequired ? " Delivery is completed with the buyer's handover code above." : ""}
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
