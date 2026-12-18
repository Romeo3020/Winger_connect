"use client";

import { useState } from "react";
import { useSubmit } from "@/components/useSubmit";

/** Admin decision on a buyer's report: refund, release or split. Amounts are typed in TZS. */
export function DisputeDecision({ disputeId, grossMinor }: { disputeId: string; grossMinor: number }) {
  const { run, submitting, error } = useSubmit();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<"REFUND" | "RELEASE" | "SPLIT">("REFUND");
  const [refundTzs, setRefundTzs] = useState("");
  const [note, setNote] = useState("");

  if (!open) {
    return (
      <button className="btn btn-sm btn-outline" type="button" onClick={() => setOpen(true)}>
        Decide
      </button>
    );
  }

  const refundMinor = Math.round(Number(refundTzs) * 100);
  const splitValid = outcome !== "SPLIT" || (Number.isFinite(refundMinor) && refundMinor > 0 && refundMinor < grossMinor);

  return (
    <form
      className="stack"
      style={{ gap: "0.4rem", minWidth: "240px" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run(`/api/v1/admin/disputes/${disputeId}/decision`, {
          body: { outcome, note, refundMinor: outcome === "SPLIT" ? refundMinor : undefined },
        });
        if (result) setOpen(false);
      }}
    >
      <select className="select" value={outcome} onChange={(event) => setOutcome(event.target.value as typeof outcome)}>
        <option value="REFUND">Full refund to the buyer</option>
        <option value="RELEASE">Release to the Winger</option>
        <option value="SPLIT">Split</option>
      </select>
      {outcome === "SPLIT" ? (
        <input
          className="input"
          inputMode="decimal"
          placeholder="Amount back to the buyer (TZS)"
          value={refundTzs}
          onChange={(event) => setRefundTzs(event.target.value)}
        />
      ) : null}
      <textarea
        className="textarea"
        style={{ minHeight: "60px" }}
        placeholder="Reason for the decision (min 10 characters). Both sides can see it."
        value={note}
        onChange={(event) => setNote(event.target.value)}
        required
      />
      {error ? <span className="field-error">{error}</span> : null}
      <div className="row" style={{ gap: "0.3rem" }}>
        <button className="btn btn-sm" type="submit" disabled={submitting || note.trim().length < 10 || !splitValid}>
          Save decision
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Retry a failed payout or refund with the same reference, or record a refund returned by hand. */
export function TransferAction({ kind, id }: { kind: "payout" | "refund"; id: string }) {
  const { run, submitting, error } = useSubmit();
  const [mode, setMode] = useState<"closed" | "retry" | "manual">("closed");
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");

  if (mode === "closed") {
    return (
      <div className="row" style={{ gap: "0.3rem" }}>
        <button className="btn btn-sm btn-outline" type="button" onClick={() => setMode("retry")}>
          Retry
        </button>
        {kind === "refund" ? (
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => setMode("manual")}>
            Returned by hand
          </button>
        ) : null}
      </div>
    );
  }

  const path =
    mode === "retry" ? `/api/v1/admin/${kind === "payout" ? "payouts" : "refunds"}/${id}/retry` : `/api/v1/admin/refunds/${id}/manual`;
  const minNote = mode === "retry" ? 5 : 10;

  return (
    <form
      className="stack"
      style={{ gap: "0.4rem", minWidth: "220px" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run(path, { body: mode === "retry" ? { note } : { note, reference } });
        if (result) setMode("closed");
      }}
    >
      {mode === "manual" ? (
        <input
          className="input"
          placeholder="Mobile money or bank reference"
          value={reference}
          maxLength={120}
          onChange={(event) => setReference(event.target.value)}
        />
      ) : null}
      <input
        className="input"
        placeholder={mode === "retry" ? "What changed since it failed" : "Note (min 10 characters)"}
        value={note}
        maxLength={600}
        onChange={(event) => setNote(event.target.value)}
      />
      {error ? <span className="field-error">{error}</span> : null}
      <div className="row" style={{ gap: "0.3rem" }}>
        <button
          className="btn btn-sm"
          type="submit"
          disabled={submitting || note.trim().length < minNote || (mode === "manual" && reference.trim().length < 3)}
        >
          {mode === "retry" ? "Retry now" : "Record"}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setMode("closed")}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Approve or reject a Winger's payout number. The person who added it cannot approve it. */
export function PayoutAccountDecision({ accountId }: { accountId: string }) {
  const { run, submitting, error } = useSubmit();
  const [note, setNote] = useState("");

  return (
    <div className="stack" style={{ gap: "0.4rem", minWidth: "220px" }}>
      <input
        className="input"
        placeholder="Check note (min 10 characters)"
        value={note}
        maxLength={600}
        onChange={(event) => setNote(event.target.value)}
      />
      {error ? <span className="field-error">{error}</span> : null}
      <div className="row" style={{ gap: "0.3rem" }}>
        <button
          className="btn btn-sm"
          type="button"
          disabled={submitting || note.trim().length < 10}
          onClick={() => run(`/api/v1/admin/payout-accounts/${accountId}/decision`, { body: { approve: true, note } })}
        >
          Approve
        </button>
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          disabled={submitting || note.trim().length < 10}
          onClick={() => run(`/api/v1/admin/payout-accounts/${accountId}/decision`, { body: { approve: false, note } })}
        >
          Reject
        </button>
      </div>
    </div>
  );
}

/** Support confirms a handover after the buyer's code was locked by too many wrong tries. */
export function LockedHandoverConfirm({ sellerOrderId }: { sellerOrderId: string }) {
  const { run, submitting, error } = useSubmit();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);

  if (!open) {
    return (
      <button className="btn btn-sm btn-outline" type="button" onClick={() => setOpen(true)}>
        Confirm handover
      </button>
    );
  }

  return (
    <form
      className="stack"
      style={{ gap: "0.4rem", minWidth: "240px" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run(`/api/v1/admin/seller-orders/${sellerOrderId}/handover`, { body: { reason } });
        if (result) setOpen(false);
      }}
    >
      <textarea
        className="textarea"
        style={{ minHeight: "60px" }}
        placeholder="How you checked that the buyer has the items (min 10 characters)"
        value={reason}
        maxLength={600}
        onChange={(event) => setReason(event.target.value)}
        required
      />
      <label className="small row" style={{ gap: "0.4rem" }}>
        <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
        I spoke to the buyer and they have the items. This starts the checking window, after which the Winger is paid.
      </label>
      {error ? <span className="field-error">{error}</span> : null}
      <div className="row" style={{ gap: "0.3rem" }}>
        <button className="btn btn-sm" type="submit" disabled={submitting || !checked || reason.trim().length < 10}>
          Record handover
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
