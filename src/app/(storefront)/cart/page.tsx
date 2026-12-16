import Link from "next/link";
import type { Metadata } from "next";
import { getActor } from "@/lib/http";
import { getCart } from "@/lib/modules/cart";
import { formatMoney } from "@/lib/money";
import { CartClient } from "@/components/cart/CartClient";
import { EmptyState } from "@/components/ui";

export const metadata: Metadata = { title: "Your bag" };

export default async function CartPage() {
  const actor = await getActor();
  if (!actor) {
    return (
      <div className="container section">
        <EmptyState
          title="Sign in to see your bag"
          action={
            <Link className="btn btn-primary" href="/login?next=/cart">
              Sign in
            </Link>
          }
        >
          Your bag is stored on the server so prices and stock are always current.
        </EmptyState>
      </div>
    );
  }

  const cart = getCart(actor.id);
  return (
    <div className="container section-tight">
      <div className="page-head">
        <div>
          <span className="eyebrow">Bag</span>
          <h1 style={{ fontSize: "clamp(1.9rem, 3.4vw, 2.6rem)", marginTop: "0.3rem" }}>
            {cart.itemCount === 0 ? "Your bag is empty" : `${cart.itemCount} item${cart.itemCount === 1 ? "" : "s"} in your bag`}
          </h1>
        </div>
        <Link className="btn btn-outline btn-sm" href="/marketplace">
          Continue shopping
        </Link>
      </div>

      {cart.items.length === 0 ? (
        <EmptyState
          title="Nothing here yet"
          action={
            <Link className="btn btn-primary" href="/marketplace">
              Browse the marketplace
            </Link>
          }
        >
          Add a piece you love and it will wait here - prices and stock are checked
          again at checkout.
        </EmptyState>
      ) : (
        <div className="checkout-grid">
          <div className="card" style={{ paddingBlock: "0.4rem" }}>
            <CartClient items={cart.items} />
          </div>
          <aside className="summary card">
            <h3 style={{ fontSize: "1.2rem" }}>Summary</h3>
            <div className="summary-row">
              <span className="muted">Items ({cart.itemCount})</span>
              <span>{formatMoney(cart.subtotalMinor)}</span>
            </div>
            <div className="summary-row">
              <span className="muted">Delivery estimate</span>
              <span>{formatMoney(cart.deliveryEstimateMinor)}</span>
            </div>
            <div className="summary-row">
              <span className="muted">Sellers</span>
              <span>{cart.sellerCount}</span>
            </div>
            <div className="summary-row summary-total">
              <span>Estimated total</span>
              <strong>{formatMoney(cart.grandTotalEstimateMinor)}</strong>
            </div>
            <p className="note" style={{ margin: "0.2rem 0 0.6rem" }}>
              Final totals are calculated on the server at checkout. Delivery is charged
              once per seller group.
            </p>
            <Link className="btn btn-primary btn-block" href="/checkout">
              Go to checkout
            </Link>
            <Link className="btn btn-ghost btn-sm btn-block" href="/marketplace">
              Keep shopping
            </Link>
          </aside>
        </div>
      )}
    </div>
  );
}
