import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getProductBySlug } from "@/lib/modules/catalog";
import { getDb } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { getActor } from "@/lib/http";
import { runtimeFlags } from "@/lib/settings";
import { AddToCart } from "@/components/AddToCart";
import { SaveButton } from "@/components/SaveButton";
import { ProductGallery } from "@/components/ProductGallery";
import { Badge, Breadcrumbs, Rating, VerifiedMark, formatDate } from "@/components/ui";
import { BoxIcon, PinIcon, ShieldIcon } from "@/components/icons";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = getProductBySlug(slug);
  if (!product) return { title: "Listing not found" };
  return {
    title: product.title,
    description: product.description.slice(0, 160),
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = getProductBySlug(slug);
  if (!product || product.status !== "ACTIVE") notFound();

  const actor = await getActor();
  const saved = actor
    ? Boolean(
        getDb()
          .prepare("SELECT 1 FROM wishlist_items WHERE user_id = ? AND product_id = ?")
          .get(actor.id, product.id),
      )
    : false;
  const flags = runtimeFlags();
  const approvedCertificate = product.certificates.find((c) => c.status === "APPROVED");
  const pendingCertificate = product.certificates.find((c) => c.status === "PENDING_REVIEW");

  return (
    <div className="container section-tight">
      <Breadcrumbs
        items={[
          { label: "Marketplace", href: "/marketplace" },
          { label: product.categoryName, href: `/marketplace?category=${product.categorySlug}` },
          { label: product.title },
        ]}
      />

      <div className="product-detail">
        <div>
          <ProductGallery images={product.images} title={product.title} />
          <div className="trust-strip">
            <div className="trust-item">
              <strong>Server-checked stock</strong>
              {product.available} available · quantity is reserved at checkout
            </div>
            <div className="trust-item">
              <strong>Certificate status</strong>
              {approvedCertificate
                ? "Document reviewed by a moderator"
                : pendingCertificate
                  ? "Uploaded, awaiting review"
                  : "No certificate on file"}
            </div>
            <div className="trust-item">
              <strong>Delivery</strong>
              {flags.paymentConfigured ? "Charged once per seller" : "Payment provider not configured (D-03)"}
            </div>
          </div>
        </div>

        <div className="stack" style={{ gap: "1.1rem" }}>
          <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
            <Badge tone="clay">{product.categoryName}</Badge>
            {product.isDemo ? <Badge tone="demo">Demo listing</Badge> : null}
            {product.available === 0 ? <Badge tone="danger">Sold out</Badge> : null}
          </div>

          <div>
            <h1 style={{ fontSize: "clamp(1.9rem, 3.4vw, 2.7rem)" }}>{product.title}</h1>
            <div className="row" style={{ marginTop: "0.6rem", gap: "1rem", flexWrap: "wrap" }}>
              <Rating average={product.ratingAverage} count={product.ratingCount} />
              <span className="muted small">
                <PinIcon width={12} height={12} /> {product.district}, {product.region}
              </span>
              <span className="muted small mono">SKU {product.sku}</span>
            </div>
          </div>

          <div className="card" style={{ padding: "1.1rem" }}>
            <div className="row-between" style={{ alignItems: "baseline" }}>
              <span className="price price-lg">{formatMoney(product.priceMinor, product.currency)}</span>
              <span className="muted small">
                {product.available > 0 ? `${product.available} in stock` : "Out of stock"}
              </span>
            </div>
            <p className="note" style={{ margin: "0.5rem 0 1rem" }}>
              Final price includes the seller&apos;s goods value. Delivery is calculated
              server-side at checkout. Wholesale or supplier cost is never shown publicly
              (decision D-06).
            </p>
            <div className="row" style={{ gap: "0.6rem", flexWrap: "wrap" }}>
              <AddToCart productId={product.id} available={product.available} size="lg" withQuantity label="Add to bag" />
              <SaveButton productId={product.id} saved={saved} signedIn={Boolean(actor)} />
            </div>
          </div>

          <div className="card">
            <div className="row-between" style={{ alignItems: "flex-start" }}>
              <div>
                <span className="eyebrow">Sold by</span>
                <h3 style={{ marginTop: "0.25rem" }}>{product.seller.shopName}</h3>
                <div className="row" style={{ gap: "0.5rem", marginTop: "0.4rem", flexWrap: "wrap" }}>
                  <VerifiedMark state={product.seller.verifiedState} label={product.seller.verifiedLabel} />
                  <Badge tone="muted">
                    <PinIcon width={11} height={11} /> {product.seller.district}
                  </Badge>
                </div>
              </div>
              <Link className="btn btn-outline btn-sm" href={`/sellers/${product.seller.slug}`}>
                Visit shop
              </Link>
            </div>
            <p className="note" style={{ margin: "0.8rem 0 0" }}>
              {product.seller.description}
            </p>
            <p className="note" style={{ margin: "0.4rem 0 0" }}>
              Member since {formatDate(product.seller.memberSince)}
              {product.seller.craftFocus ? ` · Focus: ${product.seller.craftFocus}` : ""}
            </p>
          </div>

          <div className="card">
            <h4 style={{ marginBottom: "0.5rem" }}>About this piece</h4>
            <p className="small" style={{ whiteSpace: "pre-line", margin: 0 }}>
              {product.description}
            </p>
          </div>

          <div className="card">
            <div className="row" style={{ gap: "0.5rem" }}>
              <ShieldIcon width={16} height={16} />
              <h4>Authenticity documents</h4>
            </div>
            {product.certificates.length === 0 ? (
              <p className="note" style={{ margin: "0.5rem 0 0" }}>
                This seller has not uploaded a certificate for this listing. No
                authenticity is claimed.
              </p>
            ) : (
              <div className="stack" style={{ gap: "0.7rem", marginTop: "0.7rem" }}>
                {product.certificates.map((certificate) => (
                  <div key={certificate.id} className="panel" style={{ padding: "0.8rem" }}>
                    <div className="row-between">
                      <strong className="small">{certificate.issuer}</strong>
                      <Badge tone={certificate.status === "APPROVED" ? "success" : "gold"}>
                        {certificate.status === "APPROVED" ? "Reviewed" : "Awaiting review"}
                      </Badge>
                    </div>
                    <div className="spec-list small" style={{ marginTop: "0.4rem" }}>
                      <div className="spec-row">
                        <span>Certificate no.</span>
                        <span className="mono">{certificate.certificateNo}</span>
                      </div>
                      <div className="spec-row">
                        <span>Issued</span>
                        <span>{formatDate(certificate.issuedAt)}</span>
                      </div>
                    </div>
                    <p className="note" style={{ margin: "0.5rem 0 0" }}>
                      {certificate.scope}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <section className="section" style={{ paddingBottom: 0 }}>
        <div className="row-between" style={{ marginBottom: "1rem" }}>
          <h2 style={{ fontSize: "1.6rem" }}>Buyer reviews</h2>
          <span className="note">Only customers whose item was delivered can review.</span>
        </div>
        {product.reviews.length === 0 ? (
          <div className="panel">
            <p className="note" style={{ margin: 0 }}>
              No reviews yet. Reviews appear here only after a real delivered order -
              seeded ratings are never fabricated.
            </p>
          </div>
        ) : (
          <div className="grid grid-2">
            {product.reviews.map((review) => (
              <div key={review.id} className="card">
                <div className="row-between">
                  <strong>{review.title || "Verified purchase"}</strong>
                  <Rating average={review.rating} count={1} showEmpty={false} />
                </div>
                <p className="small" style={{ margin: "0.4rem 0" }}>
                  {review.comment}
                </p>
                <p className="note" style={{ margin: 0 }}>
                  {review.customerName} · {formatDate(review.createdAt)}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section" style={{ paddingBottom: 0 }}>
        <div className="panel row-between" style={{ alignItems: "center" }}>
          <div className="row" style={{ gap: "0.7rem" }}>
            <BoxIcon />
            <div>
              <strong>Multi-seller orders are split automatically</strong>
              <p className="note" style={{ margin: 0 }}>
                Each Winger only sees their own items, fulfilment status and delivery.
              </p>
            </div>
          </div>
          <Link className="btn btn-outline btn-sm" href="/marketplace">
            Keep browsing
          </Link>
        </div>
      </section>
    </div>
  );
}
