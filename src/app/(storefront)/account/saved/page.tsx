import Link from "next/link";
import type { Metadata } from "next";
import { requirePageUser } from "@/lib/page-auth";
import { wishlist } from "@/lib/modules/cart";
import { formatMoney } from "@/lib/money";
import { Badge, EmptyState } from "@/components/ui";

export const metadata: Metadata = { title: "Saved items" };

export default async function SavedPage() {
  const actor = await requirePageUser("/account/saved");
  const items = wishlist(actor.id);

  return (
    <div className="container section-tight">
      <div className="page-head">
        <div>
          <span className="eyebrow">Account</span>
          <h1 style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.4rem)", marginTop: "0.3rem" }}>
            Saved items
          </h1>
        </div>
        <Link className="btn btn-outline btn-sm" href="/account">
          Account settings
        </Link>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="Nothing saved yet"
          action={
            <Link className="btn btn-primary" href="/marketplace">
              Browse listings
            </Link>
          }
        >
          Tap the heart on a listing to keep it here.
        </EmptyState>
      ) : (
        <div className="grid grid-4">
          {items.map((item) => (
            <article key={item.id} className="product-card">
              <Link href={`/products/${item.slug}`} className="product-media">
                {item.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.imageUrl} alt={item.title} />
                ) : null}
              </Link>
              <div className="product-body">
                <Link href={`/products/${item.slug}`} className="product-title">
                  {item.title}
                </Link>
                <div className="product-meta">
                  <span className="price">{formatMoney(item.priceMinor)}</span>
                  {item.status !== "ACTIVE" ? <Badge tone="muted">Unavailable</Badge> : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
