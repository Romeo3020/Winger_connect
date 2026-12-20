"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BagIcon, BoxIcon, SearchIcon, ShieldIcon } from "@/components/icons";

function HomeIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 11 12 4l8 7" />
      <path d="M6 10v10h12V10" />
    </svg>
  );
}

export function MobileTabLinks({
  cartCount,
  signedIn,
  sellHref,
  sellLabel,
}: {
  cartCount: number;
  signedIn: boolean;
  sellHref: string;
  sellLabel: string;
}) {
  const pathname = usePathname() ?? "/";
  const tabs = [
    { href: "/", label: "Home", icon: <HomeIcon />, match: (p: string) => p === "/" },
    { href: "/marketplace", label: "Shop", icon: <SearchIcon width={20} height={20} />, match: (p: string) => p.startsWith("/marketplace") || p.startsWith("/products") || p.startsWith("/sellers") },
    { href: "/cart", label: "Bag", icon: <BagIcon width={20} height={20} />, badge: cartCount, match: (p: string) => p.startsWith("/cart") || p.startsWith("/checkout") },
    {
      href: signedIn ? "/account/orders" : "/login",
      label: signedIn ? "Orders" : "Sign in",
      icon: <BoxIcon width={20} height={20} />,
      match: (p: string) => p.startsWith("/account") || p.startsWith("/orders"),
    },
    { href: sellHref, label: sellLabel, icon: <ShieldIcon width={20} height={20} />, match: (p: string) => p.startsWith("/seller") },
  ];
  return (
    <>
      <nav className="tab-bar" aria-label="App">
        {tabs.map((tab) => {
          const active = tab.match(pathname);
          return (
            <Link key={tab.label} href={tab.href} className={`tab-bar-link${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
              <span className="tab-bar-icon">
                {tab.icon}
                {tab.badge ? <span className="tab-bar-badge">{tab.badge}</span> : null}
              </span>
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="tab-bar-spacer" aria-hidden />
    </>
  );
}
