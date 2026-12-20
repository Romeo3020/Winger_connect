import Link from "next/link";
import { listCategories, listFeaturedProducts } from "@/lib/modules/catalog";
import { getDb } from "@/lib/db";
import { ProductCard, Badge, EmptyState } from "@/components/ui";
import { ArrowRight, BoxIcon, PinIcon, SearchIcon, ShieldIcon, SparkIcon } from "@/components/icons";
import { runtimeFlags } from "@/lib/settings";

export default async function LandingPage() {
  const featured = listFeaturedProducts(8);
  const categories = listCategories();
  const counts = getDb()
    .prepare(
      `SELECT (SELECT COUNT(*) FROM products WHERE status = 'ACTIVE') AS listings,
              (SELECT COUNT(*) FROM winger_profiles WHERE status = 'APPROVED' AND is_demo = 1) AS demo_sellers,
              (SELECT COUNT(*) FROM products WHERE is_demo = 1) AS demo_listings,
              (SELECT COUNT(DISTINCT region) FROM products WHERE status = 'ACTIVE') AS regions`,
    )
    .get() as { listings: number; demo_sellers: number; demo_listings: number; regions: number };
  const flags = runtimeFlags();
  const heroImage = featured.find((item) => item.imageUrl)?.imageUrl ?? null;
  const demoOnly = counts.demo_listings === counts.listings;

  const tones = ["tone-a", "tone-b", "tone-c", "tone-d", "tone-e", "tone-f"];

  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <div>
            <span className="eyebrow" style={{ color: "var(--gold-soft)" }}>
              Made in Tanzania · Sold with provenance
            </span>
            <h1 style={{ marginTop: "0.8rem" }}>
              Craft with a <em>name</em> behind it.
            </h1>
            <p className="hero-lede">
              Winger Connect connects you directly to artisans, gemstone cutters and
              weavers across Tanzania. Every shop is reviewed by a person, every price
              is shown up front, and every seller keeps their own stock.
            </p>

            <form className="hero-search" action="/marketplace" method="get" role="search">
              <input
                type="search"
                name="q"
                placeholder="Try “tanzanite”, “sisal basket”, “Tingatinga”"
                aria-label="Search products"
              />
              <button className="btn btn-primary" type="submit">
                <SearchIcon width={16} height={16} /> Search
              </button>
            </form>

            <div className="hero-actions">
              <Link className="btn btn-light btn-lg" href="/marketplace">
                Browse the marketplace <ArrowRight width={16} height={16} />
              </Link>
              <Link className="btn btn-outline btn-lg" href="/seller/onboarding" style={{ color: "var(--parchment)", borderColor: "rgba(247,242,231,0.35)" }}>
                Become a Winger
              </Link>
            </div>

            <div className="hero-stats">
              <div className="hero-stat">
                <strong>{counts.listings}</strong>
                <span>Active listings</span>
              </div>
              <div className="hero-stat">
                <strong>{counts.regions}</strong>
                <span>Regions represented</span>
              </div>
              <div className="hero-stat">
                <strong>{categories.length}</strong>
                <span>Craft categories</span>
              </div>
              <div className="hero-stat">
                <strong>TZS</strong>
                <span>One transparent currency</span>
              </div>
            </div>
          </div>

          <div className="hero-art">
            {heroImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={heroImage} alt="Featured demonstration listing" />
            ) : null}
            <div className="hero-tag">
              <span>
                <strong style={{ display: "block", color: "var(--white)" }}>Demo catalogue</strong>
                Generated imagery, labelled throughout
              </span>
              <Badge tone="demo">Not real stock</Badge>
            </div>
          </div>
        </div>
      </section>

      <section className="section-tight">
        <div className="container">
          <div className="grid grid-2" style={{ gap: "0.9rem" }}>
            <div className="card" style={{ display: "flex", gap: "0.8rem", alignItems: "flex-start" }}>
              <span className="brand-mark" style={{ flex: "0 0 auto" }}>
                <ShieldIcon width={18} height={18} />
              </span>
              <div>
                <strong>Verification is a workflow, not a badge upload</strong>
                <p className="note" style={{ margin: "0.25rem 0 0" }}>
                  A shop only earns the verified badge after a moderator records a
                  decision with a reason and a reviewer. Seeded demo shops never show
                  that badge.
                </p>
              </div>
            </div>
            <div className="card" style={{ display: "flex", gap: "0.8rem", alignItems: "flex-start" }}>
              <span className="brand-mark" style={{ flex: "0 0 auto" }}>
                <BoxIcon width={18} height={18} />
              </span>
              <div>
                <strong>Stock is held by the Winger, not invented by the platform</strong>
                <p className="note" style={{ margin: "0.25rem 0 0" }}>
                  Quantities, reservations and sold-out states are enforced on the
                  server, in a single transaction per checkout.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="row-between" style={{ marginBottom: "1.4rem" }}>
            <div>
              <span className="eyebrow">Shop by craft</span>
              <h2 style={{ marginTop: "0.4rem" }}>Six traditions, one marketplace</h2>
            </div>
            <Link href="/marketplace" className="btn btn-outline btn-sm">
              All listings <ArrowRight width={14} height={14} />
            </Link>
          </div>
          <div className="grid grid-3">
            {categories.map((category, index) => (
              <Link
                key={category.id}
                href={`/marketplace?category=${category.slug}`}
                className={`category-tile ${tones[index % tones.length]}`}
              >
                <div className="row-between" style={{ alignItems: "flex-start" }}>
                  <span className="tiny" style={{ color: "rgba(247,242,231,0.7)" }}>
                    {category.productCount} listings
                  </span>
                  <ArrowRight width={16} height={16} />
                </div>
                <h3>{category.name}</h3>
                <span>{category.description}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="row-between" style={{ marginBottom: "1.4rem" }}>
            <div>
              <span className="eyebrow">Newest arrivals</span>
              <h2 style={{ marginTop: "0.4rem" }}>From the workshop floor</h2>
            </div>
            <span className="note" style={{ maxWidth: "36ch" }}>
              {demoOnly
                ? "These are seeded development listings with generated imagery. No real seller, price or certificate is being offered."
                : "Listings are published by approved Wingers only."}
            </span>
          </div>
          {featured.length === 0 ? (
            <EmptyState
              title="No listings yet"
              action={
                <Link className="btn" href="/seller/onboarding">
                  Apply to become a Winger
                </Link>
              }
            >
              Approved Wingers will appear here as soon as they publish their first
              listing.
            </EmptyState>
          ) : (
            <div className="grid grid-4">
              {featured.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="surface-dark" style={{ padding: "clamp(1.6rem, 4vw, 3rem)" }}>
            <div className="grid grid-2" style={{ alignItems: "start", gap: "2rem" }}>
              <div>
                <span className="eyebrow" style={{ color: "var(--gold-soft)" }}>
                  How ordering works
                </span>
                <h2 style={{ marginTop: "0.5rem", maxWidth: "20ch" }}>
                  Four steps from browsing to a safe delivery
                </h2>
                <p className="muted" style={{ maxWidth: "42ch" }}>
                  Prices are recalculated on the server at checkout. Stock is reserved
                  for a short window while payment is confirmed, then released if it is
                  not - so nobody is left holding a promise.
                </p>
                <div className="hero-actions">
                  <Link className="btn btn-light" href="/policies">
                    Read the pilot policies
                  </Link>
                </div>
              </div>
              <div className="stack" style={{ gap: "1rem" }}>
                {[
                  {
                    title: "Find a Winger",
                    body: "Filter by craft, region, price and reviewed verification status.",
                  },
                  {
                    title: "Add to bag",
                    body: "The bag validates live stock and never keeps a price the server does not confirm.",
                  },
                  {
                    title: "Checkout with a reservation",
                    body: "Stock is reserved for 15 minutes while payment is completed.",
                  },
                  {
                    title: "Your money waits for you",
                    body: "The Winger is paid only after you give your handover code and the checking time ends, or you tap It's right. Report a problem and the money stays put until an admin decides.",
                  },
                ].map((step, index) => (
                  <div key={step.title} className="row" style={{ alignItems: "flex-start", gap: "0.9rem" }}>
                    <span
                      className="brand-mark"
                      style={{ flex: "0 0 auto", background: "rgba(247,242,231,0.1)", fontSize: "0.8rem" }}
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <strong style={{ color: "var(--white)" }}>{step.title}</strong>
                      <p className="note" style={{ color: "rgba(247,242,231,0.66)", margin: "0.15rem 0 0" }}>
                        {step.body}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container grid grid-2" style={{ gap: "2rem", alignItems: "center" }}>
          <div>
            <span className="eyebrow">For Wingers</span>
            <h2 style={{ marginTop: "0.4rem", maxWidth: "22ch" }}>
              Your shop, your stock, your pricing
            </h2>
            <p className="muted">
              Apply once, upload the documents a reviewer needs, and manage your own
              listings, stock movements and orders. You only ever see your own order
              items - never another seller&apos;s customer data.
            </p>
            <div className="cluster" style={{ marginTop: "1rem" }}>
              <Link className="btn" href="/seller/onboarding">
                Start an application
              </Link>
              <Link className="btn btn-ghost" href="/login">
                Winger sign in <ArrowRight width={14} height={14} />
              </Link>
            </div>
          </div>
          <div className="card stack">
            <div className="row" style={{ gap: "0.6rem" }}>
              <SparkIcon />
              <strong>What the pilot reviews</strong>
            </div>
            <div className="spec-list">
              <div className="spec-row">
                <span>Seller evidence</span>
                <span>ID + shop photo required</span>
              </div>
              <div className="spec-row">
                <span>Publishing</span>
                <span>Blocked until approved</span>
              </div>
              <div className="spec-row">
                <span>Certificates</span>
                <span>Reviewed separately from upload</span>
              </div>
              <div className="spec-row">
                <span>Payments</span>
                <span>{flags.paymentConfigured ? flags.paymentProvider : "Open decision (D-03)"}</span>
              </div>
              <div className="spec-row">
                <span>Delivery</span>
                <span>Manual workflow</span>
              </div>
            </div>
            <p className="note" style={{ margin: 0 }}>
              <PinIcon width={13} height={13} /> Pilot geography, commission and refund
              policy are still open decisions recorded in OPEN_DECISIONS.md.
            </p>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }} aria-labelledby="coming-next">
        <div className="container">
          <div>
            <div>
              <span className="eyebrow">Coming next</span>
              <h2 id="coming-next" style={{ marginTop: "0.4rem", maxWidth: "24ch" }}>
                Planned for Version 02, not available yet
              </h2>
            </div>
          </div>
          <p className="muted" style={{ maxWidth: "62ch" }}>
            These parts of the Winger Connect plan need signed partners or legal review before
            they can go live. Nothing here can be used or paid for today.
          </p>
          <div className="grid grid-3" style={{ marginTop: "1.2rem" }}>
            {COMING_NEXT.map((item) => (
              <div key={item.title} className="card stack" style={{ gap: "0.4rem" }}>
                <div className="row-between">
                  <strong>{item.title}</strong>
                  <Badge tone="muted">planned</Badge>
                </div>
                <p className="note" style={{ margin: 0 }}>
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

const COMING_NEXT = [
  {
    title: "Regional hubs and shared rides",
    body: "Drop-off hubs in each region and a board where Wingers offer or ask for a ride to share transport costs.",
  },
  {
    title: "Courier booking and tracking",
    body: "Book a courier from an order and follow live tracking, once a courier partner signs on.",
  },
  {
    title: "Bundles",
    body: "Wingers group two to five products with a bundle discount, and buyers add the whole set in one tap.",
  },
  {
    title: "Marketing tools",
    body: "Ready-made posts, share links, referrals and a Product of the Day spot for approved Wingers.",
  },
  {
    title: "Loyalty tiers",
    body: "Badges and tiers for reliable Wingers and repeat buyers, earned from real order history.",
  },
  {
    title: "Micro-loans through partners",
    body: "Stock loans offered by a licensed lender. The lender decides, never Winger Connect.",
  },
];
