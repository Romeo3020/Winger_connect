"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { Badge } from "@/components/ui";

export function OrderActions({
  orderId,
  status,
  paymentStatus,
  canCancel,
  canConfirmReceipt,
  devSimulation,
  paymentConfigured,
}: {
  orderId: string;
  status: string;
  paymentStatus: string;
  canCancel: boolean;
  canConfirmReceipt: boolean;
  devSimulation: boolean;
  paymentConfigured: boolean;
}) {
  const router = useRouter();
  const { run, submitting, error } = useSubmit<{ payment?: { checkoutUrl?: string | null } }>();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");

  const pendingPayment = status === "PENDING_PAYMENT";

  return (
    <div className="stack" style={{ gap: "0.7rem" }}>
      {pendingPayment ? (
        <div className="stack" style={{ gap: "0.5rem" }}>
          <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
            <Badge tone="gold">Awaiting payment</Badge>
            <span className="note">Stock is reserved for a short window.</span>
          </div>
          {paymentConfigured ? (
            <button
              className="btn btn-primary"
              disabled={submitting}
              onClick={async () => {
                const result = await run(`/api/v1/payments/${orderId}/initiate`, { refresh: false });
                const url = result?.payment?.checkoutUrl;
                if (url) window.location.href = url;
                else router.refresh();
              }}
            >
              {submitting ? "Starting payment…" : "Continue to payment"}
            </button>
          ) : devSimulation ? (
            <div className="stack" style={{ gap: "0.4rem" }}>
              <button
                className="btn btn-outline"
                disabled={submitting}
                onClick={async () => {
                  await run(`/api/v1/dev/payments/${orderId}/simulate`);
                }}
              >
                {submitting ? "Recording…" : "Simulate sandbox payment"}
              </button>
              <span className="note">
                Development only. Recorded as a simulator event with no verified
                signature and no money moved.
              </span>
            </div>
          ) : (
            <p className="note" style={{ margin: 0 }}>
              No payment provider is configured (decision D-03), so this order cannot be
              paid yet. It will expire automatically and release its stock.
            </p>
          )}
        </div>
      ) : null}

      {canConfirmReceipt ? (
        <button
          className="btn btn-outline"
          disabled={submitting}
          onClick={() => run(`/api/v1/orders/${orderId}`, { body: { action: "confirm-receipt" } })}
        >
          Confirm receipt
        </button>
      ) : null}

      {pendingPayment && canCancel ? (
        cancelling ? (
          <div className="stack" style={{ gap: "0.4rem" }}>
            <label className="label" htmlFor="cancel-reason">
              Reason for cancelling
            </label>
            <input
              id="cancel-reason"
              className="input"
              value={reason}
              maxLength={300}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Changed my mind"
            />
            <div className="row" style={{ gap: "0.4rem" }}>
              <button
                className="btn btn-danger btn-sm"
                disabled={submitting || reason.trim().length < 5}
                onClick={async () => {
                  const result = await run(`/api/v1/orders/${orderId}`, {
                    body: { action: "cancel", reason },
                  });
                  if (result) setCancelling(false);
                }}
              >
                Confirm cancellation
              </button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setCancelling(false)}>
                Keep order
              </button>
            </div>
          </div>
        ) : (
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setCancelling(true)}>
            Cancel this order
          </button>
        )
      ) : null}

      {paymentStatus === "REFUND_PENDING" ? (
        <div className="alert alert-warn">
          <span>
            A refund is on its way back to the number you paid with. If it has not
            arrived within two days, contact support with your order number.
          </span>
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
