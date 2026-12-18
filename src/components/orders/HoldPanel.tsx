"use client";

import { useState } from "react";
import { useSubmit } from "@/components/useSubmit";
import { uploadFile } from "@/lib/upload";
import { Badge } from "@/components/ui";
import type { HoldSummary } from "@/components/orders/holdText";
import { DISPUTE_REASONS } from "@/components/orders/holdText";

const MAX_PHOTOS = 4;

/** Buyer-side view of the money held for one Winger's part of an order. */
export function HoldPanel({
  sellerOrderId,
  summary,
  handoverCode,
  handoverLocked,
  canConfirm,
  handedOver,
  canDispute,
  disputeText,
}: {
  sellerOrderId: string;
  summary: HoldSummary;
  handoverCode: string | null;
  handoverLocked: boolean;
  canConfirm: boolean;
  /** True once the handover is recorded. Before that, paying needs an extra warning. */
  handedOver: boolean;
  canDispute: boolean;
  disputeText: string | null;
}) {
  const { run, submitting, error } = useSubmit();
  const [reporting, setReporting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState(DISPUTE_REASONS[0].value);
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  async function submitDispute() {
    setUploadError(null);
    const evidenceKeys: string[] = [];
    if (files.length > 0) {
      setUploading(true);
      try {
        for (const file of files.slice(0, MAX_PHOTOS)) {
          const uploaded = await uploadFile(file, "PRIVATE");
          evidenceKeys.push(uploaded.objectKey);
        }
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : "A photo could not be uploaded.");
        setUploading(false);
        return;
      }
      setUploading(false);
    }
    const result = await run(`/api/v1/seller-orders/${sellerOrderId}/buyer`, {
      body: { action: "dispute", reason, description, evidenceKeys },
    });
    if (result) setReporting(false);
  }

  const busy = submitting || uploading;

  return (
    <div className="panel stack" style={{ padding: "0.9rem", gap: "0.6rem" }}>
      <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
        <Badge tone={summary.tone}>Payment hold</Badge>
        <strong className="small">{summary.title}</strong>
      </div>
      <p className="note" style={{ margin: 0 }}>
        {summary.detail}
      </p>

      {handoverCode ? (
        <div className="stack" style={{ gap: "0.25rem" }}>
          <span className="eyebrow">Your handover code</span>
          <span
            className="mono"
            aria-label={`Handover code ${handoverCode.split("").join(" ")}`}
            style={{ fontSize: "2rem", letterSpacing: "0.4em", fontWeight: 700 }}
          >
            {handoverCode}
          </span>
          <span className="note">
            Give it to the Winger or courier only when the items are in your hands. Never share it before.
          </span>
        </div>
      ) : null}

      {handoverLocked ? (
        <div className="alert alert-warn">
          <span>Too many wrong codes were tried for this order, so our team will confirm the handover.</span>
        </div>
      ) : null}

      {disputeText ? (
        <p className="note" style={{ margin: 0 }}>
          {disputeText}
        </p>
      ) : null}

      {confirming ? (
        <div className="stack" style={{ gap: "0.5rem" }}>
          <div className="alert alert-warn" role="alert">
            <span>
              {handedOver
                ? "Paying the Winger is final. You cannot report a problem with these items after this."
                : "You have not received these items yet. If you pay the Winger now, the money is released straight away and cannot be held again. Only do this if the items are already in your hands."}
            </span>
          </div>
          <div className="row" style={{ gap: "0.4rem", flexWrap: "wrap" }}>
            <button
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={async () => {
                const result = await run(`/api/v1/seller-orders/${sellerOrderId}/buyer`, {
                  body: { action: "confirm", early: !handedOver },
                });
                if (result) setConfirming(false);
              }}
            >
              {submitting ? "Paying…" : "Yes, pay the Winger now"}
            </button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setConfirming(false)}>
              Back
            </button>
          </div>
        </div>
      ) : null}

      {(canConfirm || canDispute) && !confirming ? (
        <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
          {canConfirm ? (
            <button
              className={handedOver ? "btn btn-primary btn-sm" : "btn btn-ghost btn-sm"}
              disabled={busy}
              type="button"
              onClick={() => {
                setReporting(false);
                setConfirming(true);
              }}
            >
              {handedOver ? "It’s right, pay the Winger" : "I already have the items"}
            </button>
          ) : null}
          {canDispute && !reporting ? (
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => { setConfirming(false); setReporting(true); }}>
              Report a problem
            </button>
          ) : null}
        </div>
      ) : null}

      {reporting ? (
        <div className="stack" style={{ gap: "0.5rem" }}>
          <label className="label" htmlFor={`reason-${sellerOrderId}`}>
            What is wrong?
          </label>
          <select
            id={`reason-${sellerOrderId}`}
            className="select"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          >
            {DISPUTE_REASONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <label className="label" htmlFor={`desc-${sellerOrderId}`}>
            Tell us what happened
          </label>
          <textarea
            id={`desc-${sellerOrderId}`}
            className="input"
            rows={3}
            maxLength={1000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <label className="label" htmlFor={`photos-${sellerOrderId}`}>
            Photos (optional, up to {MAX_PHOTOS})
          </label>
          <input
            id={`photos-${sellerOrderId}`}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(event) => setFiles(Array.from(event.target.files ?? []).slice(0, MAX_PHOTOS))}
          />
          <p className="note" style={{ margin: 0 }}>
            The money stays held while our team looks at your report. Photos are seen only by you and our team.
          </p>
          <div className="row" style={{ gap: "0.4rem" }}>
            <button
              className="btn btn-danger btn-sm"
              disabled={busy || description.trim().length < 10}
              onClick={submitDispute}
            >
              {uploading ? "Uploading photos…" : submitting ? "Sending…" : "Send report"}
            </button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setReporting(false)}>
              Back
            </button>
          </div>
        </div>
      ) : null}

      {uploadError || error ? (
        <div className="alert alert-error" role="alert">
          {uploadError ?? error}
        </div>
      ) : null}
    </div>
  );
}
