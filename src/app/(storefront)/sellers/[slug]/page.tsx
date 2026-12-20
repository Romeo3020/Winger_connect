import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicSellerPage } from "@/lib/modules/reports";
import { Badge, Breadcrumbs, EmptyState, ProductCard, Rating, VerifiedMark, formatDate } from "@/components/ui";
import { PinIcon, ShieldIcon } from "@/components/icons";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = publicSellerPage(slug);
  if (!page) return { title: "Shop not found" };
  return { title: page.seller.shopName, description: page.seller.description.slice(0, 160) };
}

export default async function SellerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = publicSellerPage(slug);
  if (!page) notFound();
  const { seller, badge, products, stats, approved } = page;
  const canShow = ["APPROVED", "PENDING", "CHANGES_REQUESTED", "REJECTED"].includes(seller.status);

  return (
    <div>
      <section className="surface-dark" style={{ borderRadius: 0 }}>
        <div className="container" style={{ paddingBlock: "clamp(2.2rem, 5vw, 3.6rem)" }}>
          <Breadcrumbs items={[{ label: "Marketplace", href: "/marketplace" }, { label: seller.shopName }]} />
          <div className="row-between" style={{ alignItems: "flex-end", gap: "1.5rem" }}>
            <div>
              <span className="eyebrow" style={{ color: "var(--gold-soft)" }}>
                Winger shop
              </span>
              <h1 style={{ fontSize: "clamp(1.9rem, 4vw, 3rem)", marginTop: "0.4rem" }}>
                {seller.shopName}
              </h1>
              <div className="row" style={{ gap: "0.6rem", marginTop: "0.7rem", flexWrap: "wrap" }}>
                <VerifiedMark state={badge.state} label={badge.label} />
                {seller.isDemo ? <Badge tone="demo">Demo seller data</Badge> : null}
                <Badge tone="muted">
                  <PinIcon width={11} height={11} /> {seller.district}, {seller.region}
                </Badge>
                <span className="tiny" style={{ color: "rgba(245,248,252,0.6)" }}>
                  Since {formatDate(seller.createdAt)}
                </span>
              </div>
            </div>
            <div className="row" style={{ gap: "2rem" }}>
              <div>
                <strong style={{ display: "block", fontSize: "1.5rem", fontFamily: "var(--font-display)" }}>
                  {stats.productCount}
                </strong>
                <span className="tiny" style={{ color: "rgba(245,248,252,0.6)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
                  Listings
                </span>
              </div>
              <div>
                <strong style={{ display: "block", fontSize: "1.5rem", fontFamily: "var(--font-display)" }}>
                  {stats.salesCount}
                </strong>
                <span className="tiny" style={{ color: "rgba(245,248,252,0.6)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
                  Units sold
                </span>
              </div>
              <div>
                <Rating average={stats.ratingAverage} count={stats.ratingCount} />
                <span className="tiny" style={{ display: "block", color: "rgba(245,248,252,0.6)" }}>
                  Shop rating
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="container section-tight">
        <div className="grid grid-3" style={{ gap: "1.5rem", alignItems: "start" }}>
          <div className="card stack" style={{ gridColumn: "span 2", gap: "0.6rem" }}>
            <h3>About this Winger</h3>
            <p className="small" style={{ margin: 0 }}>
              {seller.description}
            </p>
            <div className="chip-list" style={{ marginTop: "0.4rem" }}>
              {seller.craftFocus ? <Badge tone="clay">{seller.craftFocus}</Badge> : null}
              <Badge tone="muted">{seller.region}</Badge>
              <Badge tone="muted">{seller.district}</Badge>
            </div>
          </div>
          <div className="card stack">
            <div className="row" style={{ gap: "0.5rem" }}>
              <ShieldIcon width={16} height={16} />
              <strong>Verification record</strong>
            </div>
            <div className="spec-list">
              <div className="spec-row">
                <span>Status</span>
                <span>{seller.verification.status?.replaceAll("_", " ").toLowerCase() ?? "not submitted"}</span>
              </div>
              <div className="spec-row">
                <span>Reviewed</span>
                <span>{formatDate(seller.verification.reviewedAt)}</span>
              </div>
              <div className="spec-row">
                <span>Selling enabled</span>
                <span>{approved ? "Yes" : "No"}</span>
              </div>
            </div>
            <p className="note" style={{ margin: 0 }}>
              A verified badge requires an approved case signed by a moderator, an
              unexpired review, and a non-demo seller record. Uploading documents alone
              is never enough.
            </p>
          </div>
        </div>
      </div>

      <div className="container section-tight" style={{ paddingTop: 0 }}>
        <div className="row-between" style={{ marginBottom: "1.2rem" }}>
          <h2 style={{ fontSize: "1.6rem" }}>Listings</h2>
          <span className="note">{products.length} active</span>
        </div>
        {!canShow || products.length === 0 ? (
          <EmptyState title={canShow ? "No active listings yet" : "Shop not available"}>
            {canShow
              ? "This Winger has no published listings right now. Check back soon."
              : "This shop is not currently available on the marketplace."}
          </EmptyState>
        ) : (
          <div className="grid grid-3">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
        <p className="note" style={{ marginTop: "1.5rem" }}>
          <Link href="/policies" style={{ textDecoration: "underline" }}>
            How verification, pricing and returns are handled in the pilot
          </Link>
        </p>
      </div>
    </div>
  );
}
