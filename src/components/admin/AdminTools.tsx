"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { apiRequest } from "@/lib/client";
import { Badge } from "@/components/ui";

export function TotpSetup({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [secret, setSecret] = useState<string | null>(null);
  const [otpauthUrl, setOtpauthUrl] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (enabled || done) {
    return (
      <div className="stack">
        <div className="alert alert-success">
          Two-factor authentication is enabled on this account. You will be asked for a code
          each time you sign in.
        </div>
        <Badge tone="success">TOTP active</Badge>
      </div>
    );
  }

  return (
    <div className="stack">
      {!secret ? (
        <>
          <p className="note" style={{ margin: 0 }}>
            Administrators must enrol an authenticator app before approving sellers,
            reviewing certificates or changing settings. Codes follow RFC 6238 with a
            30-second step.
          </p>
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const result = await apiRequest<{ secret: string; otpauthUrl: string }>("/api/v1/auth/2fa", {
                  body: { action: "start" },
                });
                setSecret(result.secret);
                setOtpauthUrl(result.otpauthUrl);
              } catch (problem) {
                setError(problem instanceof Error ? problem.message : "Could not start enrolment.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Starting…" : "Start enrolment"}
          </button>
        </>
      ) : (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await apiRequest("/api/v1/auth/2fa", { body: { action: "confirm", code } });
              setDone(true);
              router.refresh();
            } catch (problem) {
              setError(problem instanceof Error ? problem.message : "That code was not accepted.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="panel" style={{ padding: "0.9rem" }}>
            <span className="label">Manual setup key</span>
            <p className="mono" style={{ margin: "0.3rem 0", wordBreak: "break-all" }}>
              {secret}
            </p>
            <p className="note" style={{ margin: 0 }}>
              Add this key to Google Authenticator, Authy or 1Password. The same value is
              available as an <code className="kbd">otpauth://</code> URI for QR display.
            </p>
            {otpauthUrl ? (
              <p className="tiny mono" style={{ margin: "0.4rem 0 0", wordBreak: "break-all" }}>
                {otpauthUrl}
              </p>
            ) : null}
          </div>
          <div className="field">
            <label htmlFor="totp-code">6-digit code from the app</label>
            <input
              id="totp-code"
              className="input"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              required
            />
          </div>
          {error ? <div className="alert alert-error">{error}</div> : null}
          <button className="btn btn-primary" type="submit" disabled={busy || code.length !== 6}>
            {busy ? "Verifying…" : "Enable two-factor"}
          </button>
        </form>
      )}
      {error && !secret ? <div className="alert alert-error">{error}</div> : null}
    </div>
  );
}

export function ApplicationDecision({ caseId }: { caseId: string }) {
  const router = useRouter();
  const { run, submitting, error, fields } = useSubmit();
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED" | "CHANGES_REQUESTED">("APPROVED");
  const [reason, setReason] = useState("");
  const [validity, setValidity] = useState("12");

  return (
    <form
      className="stack"
      style={{ gap: "0.6rem" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run(`/api/v1/admin/seller-applications/${caseId}`, {
          body: {
            decision,
            reason,
            ...(decision === "APPROVED" ? { validityMonths: Number(validity) } : {}),
          },
        });
        if (result) router.refresh();
      }}
    >
      <div className="field">
        <label htmlFor="decision">Decision</label>
        <select
          id="decision"
          className="select"
          value={decision}
          onChange={(event) => setDecision(event.target.value as typeof decision)}
        >
          <option value="APPROVED">Approve - enable selling</option>
          <option value="CHANGES_REQUESTED">Request changes</option>
          <option value="REJECTED">Reject</option>
        </select>
      </div>
      {decision === "APPROVED" ? (
        <div className="field">
          <label htmlFor="validity">Valid for (months)</label>
          <input
            id="validity"
            className="input"
            type="number"
            min={1}
            max={36}
            value={validity}
            onChange={(event) => setValidity(event.target.value)}
          />
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="reason">Reviewer note (stored in the audit log)</label>
        <textarea
          id="reason"
          className="textarea"
          style={{ minHeight: "90px" }}
          minLength={10}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="What did you verify, and which document evidence did you rely on?"
          required
        />
        {fields.reason ? <span className="field-error">{fields.reason}</span> : null}
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      <button className="btn btn-primary btn-sm" type="submit" disabled={submitting || reason.trim().length < 10}>
        {submitting ? "Recording…" : "Record decision"}
      </button>
      <p className="note" style={{ margin: 0 }}>
        Recorded with your user id, role, timestamp and reason. Approving here is what
        enables product publishing.
      </p>
    </form>
  );
}

export function CertificateDecision({ certificateId }: { certificateId: string }) {
  const router = useRouter();
  const { run, submitting, error } = useSubmit();
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED" | "EXPIRED">("APPROVED");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className="btn btn-sm btn-outline" type="button" onClick={() => setOpen(true)}>
        Review
      </button>
    );
  }

  return (
    <form
      className="stack"
      style={{ gap: "0.4rem", minWidth: "230px" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run(`/api/v1/admin/certificates/${certificateId}/decision`, {
          body: { decision, reason },
        });
        if (result) setOpen(false);
      }}
    >
      <select className="select" value={decision} onChange={(event) => setDecision(event.target.value as typeof decision)}>
        <option value="APPROVED">Approve</option>
        <option value="REJECTED">Reject</option>
        <option value="EXPIRED">Mark expired</option>
      </select>
      <textarea
        className="textarea"
        style={{ minHeight: "60px" }}
        placeholder="Review note (min 10 characters)"
        minLength={10}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        required
      />
      {error ? <span className="field-error">{error}</span> : null}
      <div className="row" style={{ gap: "0.3rem" }}>
        <button className="btn btn-sm" type="submit" disabled={submitting || reason.trim().length < 10}>
          Save
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function SettingsEditor({
  settings,
}: {
  settings: { key: string; value: string; updated_at: string | null }[];
}) {
  const router = useRouter();
  const { run, submitting, error, data } = useSubmit();
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(settings.map((setting) => [setting.key, setting.value])),
  );
  const [savedKey, setSavedKey] = useState<string | null>(null);

  return (
    <div className="stack" style={{ gap: "0.6rem" }}>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {data ? <div className="alert alert-success">Setting updated.</div> : null}
      {settings.map((setting) => (
        <div key={setting.key} className="row-between" style={{ gap: "0.8rem", paddingBottom: "0.6rem", borderBottom: "1px solid rgba(11,31,69,0.08)" }}>
          <div>
            <span className="label" style={{ textTransform: "none", letterSpacing: 0, fontSize: "0.85rem" }}>
              {setting.key}
            </span>
            <div className="tiny muted">
              {setting.updated_at ? `Updated ${new Date(setting.updated_at).toLocaleString("en-GB")}` : "Default value"}
            </div>
          </div>
          <div className="row" style={{ gap: "0.35rem" }}>
            <input
              className="input"
              value={values[setting.key] ?? ""}
              style={{ width: "150px" }}
              onChange={(event) => setValues({ ...values, [setting.key]: event.target.value })}
              aria-label={setting.key}
            />
            <button
              className="btn btn-sm"
              type="button"
              disabled={submitting}
              onClick={async () => {
                const result = await run("/api/v1/admin/settings", {
                  method: "PUT",
                  body: { key: setting.key, value: values[setting.key] },
                  refresh: false,
                });
                if (result) {
                  setSavedKey(setting.key);
                  router.refresh();
                }
              }}
            >
              Save
            </button>
          </div>
        </div>
      ))}
      {savedKey ? <span className="note">Saved {savedKey}</span> : null}
      <p className="note" style={{ margin: 0 }}>
        Only approved settings are editable. Provider secrets are environment variables and
        are never stored in the database.
      </p>
    </div>
  );
}

export function UserStatusControl({
  userId,
  status,
}: {
  userId: string;
  status: string;
}) {
  const { run, submitting, error } = useSubmit();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [next, setNext] = useState(status === "ACTIVE" ? "SUSPENDED" : "ACTIVE");

  if (!open) {
    return (
      <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(true)}>
        {status === "ACTIVE" ? "Suspend" : "Reactivate"}
      </button>
    );
  }

  return (
    <form
      className="stack"
      style={{ gap: "0.35rem", minWidth: "220px" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run("/api/v1/admin/users", {
          method: "PATCH",
          body: { userId, status: next, reason },
        });
        if (result) setOpen(false);
      }}
    >
      <select className="select" value={next} onChange={(event) => setNext(event.target.value)}>
        <option value="SUSPENDED">Suspend</option>
        <option value="ACTIVE">Reactivate</option>
        <option value="CLOSED">Close account</option>
      </select>
      <input
        className="input"
        placeholder="Reason (min 10 characters)"
        value={reason}
        minLength={10}
        onChange={(event) => setReason(event.target.value)}
        required
      />
      {error ? <span className="field-error">{error}</span> : null}
      <div className="row" style={{ gap: "0.3rem" }}>
        <button className="btn btn-sm btn-danger" type="submit" disabled={submitting || reason.trim().length < 10}>
          Apply
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ReconcileForm({ orderId }: { orderId: string }) {
  const router = useRouter();
  const { run, submitting, error } = useSubmit();
  const [open, setOpen] = useState(false);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  if (!open) {
    return (
      <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(true)}>
        Reconcile
      </button>
    );
  }

  return (
    <form
      className="stack"
      style={{ gap: "0.35rem", minWidth: "240px" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run(`/api/v1/admin/orders/${orderId}/reconcile`, {
          body: { providerReference: reference, note },
        });
        if (result) setOpen(false);
      }}
    >
      <input
        className="input"
        placeholder="Bank / provider reference"
        value={reference}
        onChange={(event) => setReference(event.target.value)}
        required
      />
      <textarea
        className="textarea"
        style={{ minHeight: "60px" }}
        placeholder="Reconciliation note (min 15 characters)"
        value={note}
        onChange={(event) => setNote(event.target.value)}
        required
      />
      {error ? <span className="field-error">{error}</span> : null}
      <div className="row" style={{ gap: "0.3rem" }}>
        <button className="btn btn-sm" type="submit" disabled={submitting || note.trim().length < 15 || !reference}>
          Mark paid
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
