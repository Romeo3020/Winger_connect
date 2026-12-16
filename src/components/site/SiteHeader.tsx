import Link from "next/link";
import { getActor } from "@/lib/http";
import { cartItemCount } from "@/lib/modules/cart";
import { getSellerByUserId } from "@/lib/modules/sellers";
import { BagIcon, SearchIcon } from "@/components/icons";

export async function SiteHeader() {
  const actor = await getActor();
  const cartCount = actor ? cartItemCount(actor.id) : 0;
  const seller = actor ? getSellerByUserId(actor.id) : null;
  const sellerLink =
    seller?.status === "APPROVED"
      ? "/seller"
      : seller
        ? "/seller/verification"
        : "/seller/onboarding";

  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link href="/" className="brand" aria-label="Winger Connect home">
          <span className="brand-mark" aria-hidden>
            W
          </span>
          <span>
            Winger Connect
            <small>Tanzanian makers</small>
          </span>
        </Link>

        <form className="header-search" action="/marketplace" method="get" role="search">
          <span className="search-icon" aria-hidden>
            <SearchIcon />
          </span>
          <input
            type="search"
            name="q"
            placeholder="Search gemstones, paintings, baskets…"
            aria-label="Search the marketplace"
          />
        </form>

        <nav className="header-nav" aria-label="Main">
          <Link href="/marketplace" className="nav-link hide-sm">
            Marketplace
          </Link>
          <Link href="/seller" className="nav-link hide-sm">
            {seller ? "Winger workspace" : "Sell with us"}
          </Link>
          {actor ? (
            <Link href={sellerLink === "/seller" ? "/account" : sellerLink} className="nav-link hide-sm">
              {actor.fullName.split(" ")[0]}
            </Link>
          ) : (
            <Link href="/login" className="nav-link">
              Sign in
            </Link>
          )}
          <Link href="/cart" className="cart-link" aria-label={`Bag, ${cartCount} items`}>
            <BagIcon />
            <span className="mobile-only">Bag</span>
            <span className="cart-count">{cartCount}</span>
          </Link>
        </nav>
      </div>
    </header>
  );
}
