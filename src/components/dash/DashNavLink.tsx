"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * Workspace navigation link that marks the current page. On phones the
 * navigation is one scrolling row, so the current link is scrolled into view.
 */
export function DashNavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const isRoot = href === "/seller" || href === "/admin";
  const active = isRoot ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  const ref = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (active && ref.current && window.matchMedia("(max-width: 900px)").matches) {
      ref.current.scrollIntoView({ block: "nearest", inline: "center" });
    }
  }, [active]);

  return (
    <Link ref={ref} href={href} className={`app-nav-link${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
      {children}
    </Link>
  );
}
