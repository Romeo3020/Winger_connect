"use client";

import { useState } from "react";
import { useSubmit } from "@/components/useSubmit";
import { Badge } from "@/components/ui";

export function ProfileForm({
  fullName,
  email,
  phone,
  phoneVerified,
  totpEnabled,
}: {
  fullName: string;
  email: string | null;
  phone: string | null;
  phoneVerified: boolean;
  totpEnabled: boolean;
}) {
  const { run, submitting, error, fields, data } = useSubmit();
  const [values, setValues] = useState({ fullName, email: email ?? "", phone: phone ?? "" });
  const [saved, setSaved] = useState(false);

  return (
    <form
      className="card stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run("/api/v1/account/profile", { method: "PATCH", body: values });
        if (result) {
          setSaved(true);
          setTimeout(() => setSaved(false), 2500);
        }
      }}
    >
      <div className="row-between">
        <h3 style={{ fontSize: "1.2rem" }}>Account details</h3>
        <div className="chip-list">
          <Badge tone={phoneVerified ? "success" : "gold"}>
            {phoneVerified ? "Phone verified" : "Phone not verified"}
          </Badge>
          <Badge tone={totpEnabled ? "success" : "muted"}>
            {totpEnabled ? "2FA on" : "2FA off"}
          </Badge>
        </div>
      </div>
      <div className="field">
        <label htmlFor="fullName">Full name</label>
        <input
          id="fullName"
          className="input"
          value={values.fullName}
          onChange={(event) => setValues({ ...values, fullName: event.target.value })}
          required
        />
        {fields.fullName ? <span className="field-error">{fields.fullName}</span> : null}
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            className="input"
            value={values.email}
            onChange={(event) => setValues({ ...values, email: event.target.value })}
          />
          {fields.email ? <span className="field-error">{fields.email}</span> : null}
        </div>
        <div className="field">
          <label htmlFor="phone">Phone</label>
          <input
            id="phone"
            className="input"
            value={values.phone}
            onChange={(event) => setValues({ ...values, phone: event.target.value })}
            inputMode="tel"
          />
          {fields.phone ? <span className="field-error">{fields.phone}</span> : null}
          <span className="field-hint">Changing your phone requires verifying it again.</span>
        </div>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {saved || data ? <div className="alert alert-success">Account details saved.</div> : null}
      <div className="row">
        <button className="btn" type="submit" disabled={submitting}>
          {submitting ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}

interface Address {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  region: string;
  district: string;
  street: string;
  deliveryNotes: string | null;
  isDefault: boolean;
}

export function AddressBook({ addresses }: { addresses: Address[] }) {
  const { run, submitting, error, fields } = useSubmit();
  const [adding, setAdding] = useState(addresses.length === 0);
  const [form, setForm] = useState({
    label: "Home",
    recipientName: "",
    phone: "",
    region: "",
    district: "",
    street: "",
    deliveryNotes: "",
  });

  return (
    <div className="card stack">
      <div className="row-between">
        <h3 style={{ fontSize: "1.2rem" }}>Delivery addresses</h3>
        {!adding ? (
          <button className="btn btn-outline btn-sm" type="button" onClick={() => setAdding(true)}>
            Add address
          </button>
        ) : null}
      </div>

      {addresses.length === 0 && !adding ? (
        <p className="note">No addresses saved yet.</p>
      ) : null}

      {addresses.map((address) => (
        <div key={address.id} className="panel row-between" style={{ alignItems: "flex-start" }}>
          <div>
            <div className="row" style={{ gap: "0.4rem" }}>
              <strong className="small">{address.label}</strong>
              {address.isDefault ? <Badge tone="muted">Default</Badge> : null}
            </div>
            <p className="small" style={{ margin: "0.25rem 0 0" }}>
              {address.recipientName} · {address.phone}
              <br />
              {address.street}, {address.district}, {address.region}
            </p>
            {address.deliveryNotes ? <p className="note" style={{ margin: "0.2rem 0 0" }}>{address.deliveryNotes}</p> : null}
          </div>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            disabled={submitting}
            onClick={() => run(`/api/v1/account/addresses/${address.id}`, { method: "DELETE" })}
          >
            Remove
          </button>
        </div>
      ))}

      {adding ? (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const result = await run("/api/v1/account/addresses", { body: form });
            if (result) {
              setAdding(false);
              setForm({ label: "Home", recipientName: "", phone: "", region: "", district: "", street: "", deliveryNotes: "" });
            }
          }}
        >
          <div className="field-row">
            <div className="field">
              <label htmlFor="label">Label</label>
              <input id="label" className="input" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="recipientName">Recipient name</label>
              <input
                id="recipientName"
                className="input"
                value={form.recipientName}
                onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
                required
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="addr-phone">Phone</label>
              <input
                id="addr-phone"
                className="input"
                inputMode="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+2557XXXXXXXX"
                required
              />
              {fields.phone ? <span className="field-error">{fields.phone}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="region">Region</label>
              <input
                id="region"
                className="input"
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value })}
                required
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="district">District</label>
              <input
                id="district"
                className="input"
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="street">Street / landmark</label>
              <input
                id="street"
                className="input"
                value={form.street}
                onChange={(e) => setForm({ ...form, street: e.target.value })}
                required
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="deliveryNotes">Delivery notes (optional)</label>
            <textarea
              id="deliveryNotes"
              className="textarea"
              style={{ minHeight: "70px" }}
              value={form.deliveryNotes}
              onChange={(e) => setForm({ ...form, deliveryNotes: e.target.value })}
            />
          </div>
          {error ? <div className="alert alert-error">{error}</div> : null}
          <div className="row">
            <button className="btn btn-sm" type="submit" disabled={submitting}>
              {submitting ? "Saving…" : "Save address"}
            </button>
            {addresses.length > 0 ? (
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAdding(false)}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      ) : null}

      {error && !adding ? <div className="alert alert-error">{error}</div> : null}
    </div>
  );
}
