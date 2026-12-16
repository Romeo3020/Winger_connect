import Link from "next/link";
import type { Metadata } from "next";
import { listCategories, listRegions, searchProducts } from "@/lib/modules/catalog";
import { toMinor } from "@/lib/money";
import { EmptyState, Pagination, ProductCard } from "@/components/ui";
import { SearchIcon } from "@/components/icons";

export const metadata: Metadata = {
  title: "Marketplace",
  description: "Browse Tanzanian gemstones, paintings, crafts, textiles and baskets from independent Wingers.",
};

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function MarketplacePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const q = single(params.q);
  const category = single(params.category);
  const region = single(params.region);
  const verified = single(params.verified) === "true";
  const sort = (single(params.sort) || "newest") as "newest" | "price_asc" | "price_desc" | "rating";
  const page = Math.max(1, Number(single(params.page) || 1));
  const minPrice = Number(single(params.minPrice) || 0);
  const maxPrice = Number(single(params.maxPrice) || 0);

  const result = searchProducts({
    q: q || undefined,
    category: category || undefined,
    region: region || undefined,
    verifiedOnly: verified,
    sort,
    page,
    pageSize: 12,
    minPriceMinor: minPrice > 0 ? toMinor(minPrice) : undefined,
    maxPriceMinor: maxPrice > 0 ? toMinor(maxPrice) : undefined,
  });
  const categories = listCategories();
  const regions = listRegions();

  const hrefFor = (nextPage: number) => {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (category) query.set("category", category);
    if (region) query.set("region", region);
    if (verified) query.set("verified", "true");
    if (sort !== "newest") query.set("sort", sort);
    if (minPrice > 0) query.set("minPrice", String(minPrice));
    if (maxPrice > 0) query.set("maxPrice", String(maxPrice));
    query.set("page", String(nextPage));
    return `/marketplace?${query.toString()}`;
  };

  const activeCategory = categories.find((c) => c.slug === category);

  return (
    <div className="container section-tight">
      <div className="page-head">
        <div>
          <span className="eyebrow">Marketplace</span>
          <h1 style={{ fontSize: "clamp(1.9rem, 3.4vw, 2.8rem)", marginTop: "0.35rem" }}>
            {activeCategory ? activeCategory.name : q ? `Results for “${q}”` : "All listings"}
          </h1>
          <p className="muted small" style={{ margin: "0.4rem 0 0" }}>
            {result.total} listing{result.total === 1 ? "" : "s"}
            {region ? ` in ${region}` : ""}
            {verified ? " from reviewed sellers" : ""}
          </p>
        </div>
        <form className="row" action="/marketplace" method="get" style={{ gap: "0.5rem" }}>
          {category ? <input type="hidden" name="category" value={category} /> : null}
          <div className="header-search" style={{ minWidth: "230px" }}>
            <span className="search-icon" aria-hidden>
              <SearchIcon />
            </span>
            <input type="search" name="q" defaultValue={q} placeholder="Search listings" aria-label="Search listings" />
          </div>
          <select className="select" name="sort" defaultValue={sort} aria-label="Sort by" style={{ width: "auto" }}>
            <option value="newest">Newest</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
            <option value="rating">Best rated</option>
          </select>
          <button className="btn btn-sm" type="submit">
            Apply
          </button>
        </form>
      </div>

      <div className="listing-layout">
        <aside className="filter-rail" aria-label="Filters">
          <form action="/marketplace" method="get" className="stack" style={{ gap: "1.1rem" }}>
            {q ? <input type="hidden" name="q" value={q} /> : null}
            {sort !== "newest" ? <input type="hidden" name="sort" value={sort} /> : null}

            <div className="filter-group">
              <span className="filter-title">Category</span>
              <label className="filter-option">
                <input type="radio" name="category" value="" defaultChecked={!category} /> All crafts
              </label>
              {categories.map((item) => (
                <label className="filter-option" key={item.id}>
                  <input
                    type="radio"
                    name="category"
                    value={item.slug}
                    defaultChecked={category === item.slug}
                  />
                  {item.name}
                  <span className="muted tiny">({item.productCount})</span>
                </label>
              ))}
            </div>

            <div className="filter-group">
              <span className="filter-title">Price (TZS)</span>
              <div className="row" style={{ gap: "0.4rem" }}>
                <input
                  className="input"
                  type="number"
                  name="minPrice"
                  min={0}
                  step={1000}
                  placeholder="Min"
                  defaultValue={minPrice || ""}
                  aria-label="Minimum price"
                />
                <input
                  className="input"
                  type="number"
                  name="maxPrice"
                  min={0}
                  step={1000}
                  placeholder="Max"
                  defaultValue={maxPrice || ""}
                  aria-label="Maximum price"
                />
              </div>
            </div>

            {regions.length > 0 ? (
              <div className="filter-group">
                <span className="filter-title">Region</span>
                <select className="select" name="region" defaultValue={region}>
                  <option value="">All regions</option>
                  {regions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="filter-group">
              <span className="filter-title">Trust</span>
              <label className="filter-option">
                <input type="checkbox" name="verified" value="true" defaultChecked={verified} />
                Reviewed &amp; verified sellers only
              </label>
              <p className="note" style={{ margin: 0 }}>
                Demo sellers never qualify, so this filter returns nothing while the
                catalogue is seeded.
              </p>
            </div>

            <div className="stack" style={{ gap: "0.5rem" }}>
              <button className="btn btn-sm btn-block" type="submit">
                Show results
              </button>
              <Link className="btn btn-ghost btn-sm btn-block" href="/marketplace">
                Clear filters
              </Link>
            </div>
          </form>
        </aside>

        <div>
          {result.items.length === 0 ? (
            <EmptyState
              title="Nothing matches those filters"
              action={
                <Link className="btn" href="/marketplace">
                  Clear filters
                </Link>
              }
            >
              Try a different craft, a wider price range, or remove the verified-only
              filter - the seeded catalogue is demo data and no demo shop is verified.
            </EmptyState>
          ) : (
            <div className="grid grid-3">
              {result.items.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
          <Pagination page={result.page} pages={result.pages} hrefFor={hrefFor} />
        </div>
      </div>
    </div>
  );
}
