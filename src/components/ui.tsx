import Link from "next/link";
import type { ReactNode } from "react";
import { formatMoney } from "@/lib/money";
import { ShieldIcon, StarIcon } from "@/components/icons";
import type { ProductCard as ProductCardModel } from "@/lib/modules/catalog";

export function Badge({
  children,
  tone = "default",
  className = "",
}: {
  children: ReactNode;
  tone?: "default" | "clay" | "gold" | "success" | "danger" | "muted" | "demo";
  className?: string;
}) {
  const cls =
    tone === "default"
      ? "badge"
      : tone === "muted"
        ? "badge badge-muted"
        : `badge badge-${tone}`;
  return <span className={`${cls} ${className}`}>{children}</span>;
}

const STATUS_TONES: Record<string, "default" | "clay" | "gold" | "success" | "danger" | "muted"> = {
  ACTIVE: "success",
  APPROVED: "success",
  PAID: "success",
  DELIVERED: "success",
  COMPLETED: "success",
  FULFILLED: "success",
  PUBLISHED: "success",
  PENDING: "gold",
  PENDING_REVIEW: "gold",
  PENDING_PAYMENT: "gold",
  PENDING_PROVIDER: "gold",
  AWAITING_SELLER_ACCEPTANCE: "gold",
  CHANGES_REQUESTED: "gold",
  PROCESSING: "default",
  ACCEPTED: "default",
  READY: "default",
  BOOKED: "default",
  SHIPPED: "default",
  IN_TRANSIT: "default",
  OUT_FOR_DELIVERY: "default",
  PICKED_UP: "default",
  DRAFT: "muted",
  PAUSED: "muted",
  ARCHIVED: "muted",
  NOT_REQUIRED: "muted",
  INACTIVE: "muted",
  REJECTED: "danger",
  CANCELLED: "danger",
  EXPIRED: "danger",
  FAILED: "danger",
  SUSPENDED: "danger",
  REVOKED: "danger",
  REFUND_PENDING: "clay",
};

export function StatusPill({ status }: { status: string }) {
  const tone = STATUS_TONES[status] ?? "muted";
  return (
    <Badge tone={tone}>
      <span className="status-dot" />
      {status.replaceAll("_", " ").toLowerCase()}
    </Badge>
  );
}

export function Price({
  minor,
  currency = "TZS",
  size = "md",
}: {
  minor: number;
  currency?: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span className={size === "lg" ? "price price-lg" : size === "sm" ? "price small" : "price"}>
      {formatMoney(minor, currency)}
    </span>
  );
}

export function Rating({
  average,
  count,
  showEmpty = true,
}: {
  average: number | null;
  count: number;
  showEmpty?: boolean;
}) {
  if (!average && !count) {
    return showEmpty ? <span className="rating">No reviews yet</span> : null;
  }
  return (
    <span className="rating" aria-label={`${average ?? 0} out of 5 from ${count} reviews`}>
      <span className="star">
        <StarIcon filled />
      </span>
      {average?.toFixed(1) ?? "—"} <span className="muted">({count})</span>
    </span>
  );
}

export function VerifiedMark({ state, label }: { state: string; label: string }) {
  if (state !== "VERIFIED") {
    return <span className="badge badge-muted">{label}</span>;
  }
  return (
    <span className="badge badge-success" title="Reviewed and approved by a Winger Connect moderator">
      <ShieldIcon width={12} height={12} /> {label}
    </span>
  );
}

export function ProductCard({ product }: { product: ProductCardModel }) {
  return (
    <article className="product-card">
      <Link href={`/products/${product.slug}`} className="product-media" aria-label={product.title}>
        {product.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.imageUrl} alt={product.title} loading="lazy" />
        ) : (
          <div style={{ width: "100%", height: "100%" }} />
        )}
        <div className="media-badges">
          <span className="chip-list">
            {product.certificateState === "APPROVED" ? <Badge tone="gold">Certificate reviewed</Badge> : null}
            {product.available === 0 ? <Badge tone="danger">Sold out</Badge> : null}
          </span>
          {product.isDemo ? <Badge tone="demo">Demo listing</Badge> : null}
        </div>
      </Link>
      <div className="product-body">
        <span className="tiny muted" style={{ letterSpacing: "0.08em", textTransform: "uppercase" }}>
          {product.categoryName}
        </span>
        <Link href={`/products/${product.slug}`} className="product-title">
          {product.title}
        </Link>
        <Link href={`/sellers/${product.sellerSlug}`} className="product-seller">
          {product.sellerName}
          {product.sellerVerified ? <ShieldIcon width={12} height={12} /> : null}
        </Link>
        <div className="product-meta">
          <Price minor={product.priceMinor} currency={product.currency} />
          <Rating average={product.ratingAverage} count={product.ratingCount} />
        </div>
      </div>
    </article>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      {children ? <div className="muted small" style={{ maxWidth: "46ch", margin: "0 auto 1rem" }}>{children}</div> : null}
      {action}
    </div>
  );
}

export function Pagination({
  page,
  pages,
  hrefFor,
}: {
  page: number;
  pages: number;
  hrefFor: (page: number) => string;
}) {
  if (pages <= 1) return null;
  const numbers = Array.from({ length: pages }, (_, i) => i + 1).filter(
    (n) => n === 1 || n === pages || Math.abs(n - page) <= 1,
  );
  return (
    <nav className="pagination" aria-label="Pagination">
      <Link
        className={`page-link ${page <= 1 ? "is-disabled" : ""}`}
        href={hrefFor(Math.max(1, page - 1))}
        aria-disabled={page <= 1}
      >
        Prev
      </Link>
      {numbers.map((n, index) => (
        <span key={n} style={{ display: "contents" }}>
          {index > 0 && n - numbers[index - 1]! > 1 ? <span className="page-link is-disabled">…</span> : null}
          <Link className={`page-link ${n === page ? "is-active" : ""}`} href={hrefFor(n)}>
            {n}
          </Link>
        </span>
      ))}
      <Link
        className={`page-link ${page >= pages ? "is-disabled" : ""}`}
        href={hrefFor(Math.min(pages, page + 1))}
        aria-disabled={page >= pages}
      >
        Next
      </Link>
    </nav>
  );
}

export function Breadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`} style={{ display: "contents" }}>
          {index > 0 ? <span aria-hidden>/</span> : null}
          {item.href ? <Link href={item.href}>{item.label}</Link> : <span>{item.label}</span>}
        </span>
      ))}
    </nav>
  );
}

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint ? <span className="stat-hint">{hint}</span> : null}
    </div>
  );
}

export function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Dar_es_Salaam",
  }).format(new Date(value));
}

export function formatDateTime(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Dar_es_Salaam",
  }).format(new Date(value));
}
