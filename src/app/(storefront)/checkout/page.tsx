import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/http";
import { getCart, pickupEnabled } from "@/lib/modules/cart";
import { listAddresses } from "@/lib/modules/identity";
import { getNumberSetting, runtimeFlags } from "@/lib/settings";
import { CheckoutForm } from "@/components/cart/CheckoutForm";
import { EmptyState } from "@/components/ui";

export const metadata: Metadata = { title: "Checkout" };

export default async function CheckoutPage() {
  const actor = await getActor();
  if (!actor) redirect("/login?next=/checkout");
  const cart = getCart(actor.id);
  if (cart.items.length === 0) {
    return (
      <div className="container section">
        <EmptyState
          title="Your bag is empty"
          action={
            <Link className="btn btn-primary" href="/marketplace">
              Browse the marketplace
            </Link>
          }
        >
          Add something you love before checking out.
        </EmptyState>
      </div>
    );
  }
  const flags = runtimeFlags();
  const addresses = listAddresses(actor.id);

  return (
    <div className="container section-tight">
      <div className="page-head">
        <div>
          <span className="eyebrow">Checkout</span>
          <h1 style={{ fontSize: "clamp(1.9rem, 3.4vw, 2.6rem)", marginTop: "0.3rem" }}>
            Confirm and reserve
          </h1>
          <p className="muted small" style={{ margin: "0.4rem 0 0" }}>
            Prices and stock are validated again when you place the order.
          </p>
        </div>
        <Link className="btn btn-ghost btn-sm" href="/cart">
          Edit bag
        </Link>
      </div>

      <CheckoutForm
        itemCount={cart.itemCount}
        subtotalMinor={cart.subtotalMinor}
        deliveryFeeMinor={getNumberSetting("delivery.flat_fee_minor")}
        pickupFeeMinor={getNumberSetting("delivery.pickup_fee_minor")}
        sellerCount={cart.sellerCount}
        grandTotalMinor={cart.grandTotalEstimateMinor}
        addresses={addresses}
        pickupEnabled={pickupEnabled()}
        paymentConfigured={flags.paymentConfigured}
        devSimulation={flags.devPaymentSimulation}
      />
    </div>
  );
}
