"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { formatMoney } from "@/lib/money";
import { Badge } from "@/components/ui";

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

export function CheckoutForm({
  itemCount,
  subtotalMinor,
  deliveryFeeMinor,
  sellerCount,
  grandTotalMinor,
  addresses,
  pickupEnabled,
  pickupFeeMinor,
  paymentConfigured,
  devSimulation,
}: {
  itemCount: number;
  subtotalMinor: number;
  deliveryFeeMinor: number;
  sellerCount: number;
  grandTotalMinor: number;
  addresses: Address[];
  pickupEnabled: boolean;
  pickupFeeMinor: number;
  paymentConfigured: boolean;
  devSimulation: boolean;
}) {
  const router = useRouter();
  const { run, submitting, error, fields } = useSubmit<{ orderId: string }>();
  const [method, setMethod] = useState<"DELIVERY" | "PICKUP">(addresses.length > 0 ? "DELIVERY" : pickupEnabled ? "PICKUP" : "DELIVERY");
  const [addressId, setAddressId] = useState(addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const deliveryTotal = method === "PICKUP" ? pickupFeeMinor * sellerCount : deliveryFeeMinor * sellerCount;
  const total = subtotalMinor + deliveryTotal;

  return (
    <form
      className="checkout-grid"
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run("/api/v1/checkout", {
          body: {
            deliveryMethod: method,
            addressId: method === "DELIVERY" ? addressId : null,
            customerNote: note || undefined,
            idempotencyKey,
          },
          refresh: false,
        });
        if (result?.orderId) router.push(`/orders/${result.orderId}`);
      }}
    >
      <div className="stack" style={{ gap: "1.2rem" }}>
        <div className="card stack">
          <h3 style={{ fontSize: "1.25rem" }}>1. Delivery</h3>
          <div className="stack" style={{ gap: "0.6rem" }}>
            <label className={`radio-card ${method === "DELIVERY" ? "is-selected" : ""}`}>
              <input
                type="radio"
                name="method"
                value="DELIVERY"
                checked={method === "DELIVERY"}
                onChange={() => setMethod("DELIVERY")}
              />
              <span>
                <strong>Deliver to an address</strong>
                <span>
                  {formatMoney(deliveryFeeMinor)} per seller · coordinated manually in the pilot
                </span>
              </span>
            </label>
            {pickupEnabled ? (
              <label className={`radio-card ${method === "PICKUP" ? "is-selected" : ""}`}>
                <input
                  type="radio"
                  name="method"
                  value="PICKUP"
                  checked={method === "PICKUP"}
                  onChange={() => setMethod("PICKUP")}
                />
                <span>
                  <strong>Collect from the Winger</strong>
                  <span>No delivery fee · the shop confirms collection details</span>
                </span>
              </label>
            ) : null}
          </div>

          {method === "DELIVERY" ? (
            addresses.length === 0 ? (
              <div className="alert alert-warn">
                <span>
                  You need a saved delivery address. Add one in your account, then come
                  back to checkout.{" "}
                  <Link href="/account" style={{ textDecoration: "underline" }}>
                    Add an address
                  </Link>
                </span>
              </div>
            ) : (
              <div className="stack" style={{ gap: "0.6rem" }}>
                <span className="label">Deliver to</span>
                {addresses.map((address) => (
                  <label
                    key={address.id}
                    className={`radio-card ${addressId === address.id ? "is-selected" : ""}`}
                  >
                    <input
                      type="radio"
                      name="address"
                      checked={addressId === address.id}
                      onChange={() => setAddressId(address.id)}
                    />
                    <span>
                      <strong>
                        {address.recipientName} · {address.label}
                      </strong>
                      <span>
                        {address.street}, {address.district}, {address.region}
                      </span>
                      <span>{address.phone}</span>
                    </span>
                  </label>
                ))}
              </div>
            )
          ) : (
            <p className="note" style={{ margin: 0 }}>
              The Winger will confirm a collection point and time after accepting the
              order. Pickup does not require a shipping address.
            </p>
          )}

          {fields.addressId ? <p className="field-error">{fields.addressId}</p> : null}

          <div className="field">
            <label htmlFor="note">Note for the Winger (optional)</label>
            <textarea
              id="note"
              className="textarea"
              style={{ minHeight: "80px" }}
              maxLength={300}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Landmark, preferred time, gift message…"
            />
          </div>
        </div>

        <div className="card stack">
          <h3 style={{ fontSize: "1.25rem" }}>2. Payment</h3>
          {paymentConfigured ? (
            <div className="alert alert-info">
              <span>
                You will be redirected to the configured payment provider after the order
                is created. The order only becomes paid once a signed provider webhook is
                verified.
              </span>
            </div>
          ) : (
            <div className="alert alert-warn">
              <span>
                <strong>No payment provider is connected yet.</strong> This is an open
                decision (D-03). Your order will be created in a pending-payment state with
                stock reserved for 15 minutes - nothing is charged.
                {devSimulation ? " A clearly-labelled sandbox simulator is available on the order page." : ""}
              </span>
            </div>
          )}
          <p className="note" style={{ margin: 0 }}>
            Winger Connect never stores card numbers or mobile-money PINs. Totals are
            calculated by the server and stored as an immutable order snapshot.
          </p>
        </div>
      </div>

      <aside className="summary card">
        <div className="row-between">
          <h3 style={{ fontSize: "1.15rem" }}>Order summary</h3>
          <Badge tone="muted">{itemCount} items</Badge>
        </div>
        <div className="summary-row">
          <span className="muted">Subtotal</span>
          <span>{formatMoney(subtotalMinor)}</span>
        </div>
        <div className="summary-row">
          <span className="muted">Delivery ({sellerCount} seller{sellerCount === 1 ? "" : "s"})</span>
          <span>{formatMoney(deliveryTotal)}</span>
        </div>
        <div className="summary-row summary-total">
          <span>Total</span>
          <strong>{formatMoney(total)}</strong>
        </div>
        <p className="note" style={{ margin: 0 }}>
          Placing the order reserves stock. If payment is not completed within 15
          minutes the reservation is released automatically.
        </p>
        {error ? (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        ) : null}
        <button
          className="btn btn-primary btn-block btn-lg"
          type="submit"
          disabled={submitting || itemCount === 0 || (method === "DELIVERY" && !addressId)}
        >
          {submitting ? "Creating order…" : `Place order · ${formatMoney(total)}`}
        </button>
        <Link className="btn btn-ghost btn-sm btn-block" href="/cart">
          Back to bag
        </Link>
        <p className="tiny muted" style={{ margin: 0, textAlign: "center" }}>
          By placing this order you accept the pilot policies.
        </p>
      </aside>
    </form>
  );
}
