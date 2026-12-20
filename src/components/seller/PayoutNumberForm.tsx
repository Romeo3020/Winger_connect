"use client";

import { useState } from "react";
import { useSubmit } from "@/components/useSubmit";

const NETWORKS = ["M-Pesa", "Mixx by Yas", "Airtel Money", "HaloPesa", "Other"];

/** Lets a Winger add the mobile money number their payouts go to. */
export function PayoutNumberForm() {
  const { run, submitting, error, fields } = useSubmit();
  const [msisdn, setMsisdn] = useState("");
  const [accountName, setAccountName] = useState("");
  const [network, setNetwork] = useState(NETWORKS[0]!);
  const [sent, setSent] = useState(false);

  return (
    <form
      className="stack"
      style={{ gap: "0.5rem" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run("/api/v1/seller/payout-accounts", { body: { msisdn, accountName, network } });
        if (result) {
          setMsisdn("");
          setAccountName("");
          setSent(true);
        }
      }}
    >
      <label className="label" htmlFor="payout-msisdn">
        Mobile money number
      </label>
      <input
        id="payout-msisdn"
        className="input mono"
        inputMode="tel"
        placeholder="+255 7XX XXX XXX"
        value={msisdn}
        maxLength={20}
        onChange={(event) => setMsisdn(event.target.value)}
      />
      {fields.msisdn ? <span className="note">{fields.msisdn}</span> : null}
      <label className="label" htmlFor="payout-name">
        Name registered on the number
      </label>
      <input
        id="payout-name"
        className="input"
        value={accountName}
        maxLength={120}
        onChange={(event) => setAccountName(event.target.value)}
      />
      <label className="label" htmlFor="payout-network">
        Network
      </label>
      <select id="payout-network" className="select" value={network} onChange={(event) => setNetwork(event.target.value)}>
        {NETWORKS.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <button className="btn btn-primary btn-sm" disabled={submitting || msisdn.trim().length < 9 || accountName.trim().length < 3}>
        {submitting ? "Sending…" : "Send for approval"}
      </button>
      <p className="note" style={{ margin: 0 }}>
        Our team checks that the name matches your verified details. A new number can be used 48 hours after
        approval, which protects you if someone else gets into your account.
      </p>
      {sent ? <div className="alert alert-warn"><span>Your number was sent for approval.</span></div> : null}
      {error ? (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      ) : null}
    </form>
  );
}
