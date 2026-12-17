import Link from "next/link";
import type { ReactNode } from "react";
import { LogoutButton } from "@/components/dash/LogoutButton";
import { Badge } from "@/components/ui";
import { DashNavLink } from "@/components/dash/DashNavLink";

export interface NavItem {
  href: string;
  label: string;
  icon?: ReactNode;
  badge?: number;
}

export function DashShell({
  title,
  subtitle,
  variant,
  nav,
  sections,
  headerActions,
  children,
  notice,
}: {
  title: string;
  subtitle?: string;
  variant: "seller" | "admin";
  nav: NavItem[];
  sections?: { label: string; items: NavItem[] }[];
  headerActions?: ReactNode;
  children: ReactNode;
  notice?: ReactNode;
}) {
  const groups = sections ?? [{ label: "", items: nav }];
  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <Link href="/" className="app-brand">
          <span className="brand-mark" aria-hidden style={{ width: 30, height: 30, fontSize: "0.8rem" }}>
            W
          </span>
          <span className="app-brand-text">
            Winger Connect
            <small style={{ display: "block", fontSize: "0.6rem", letterSpacing: "0.16em", textTransform: "uppercase", color: "rgba(247,242,231,0.45)" }}>
              {variant === "admin" ? "Admin workspace" : "Winger workspace"}
            </small>
          </span>
        </Link>
        {groups.map((group, index) => (
          <div key={group.label || index} className="stack app-nav-group" style={{ gap: "0.15rem" }}>
            {group.label ? <span className="app-nav-label">{group.label}</span> : null}
            {group.items.map((item) => (
              <DashNavLink key={item.href} href={item.href}>
                {item.icon}
                <span>{item.label}</span>
                {item.badge ? (
                  <span className="app-nav-badge">
                    <Badge tone="gold">{item.badge}</Badge>
                  </span>
                ) : null}
              </DashNavLink>
            ))}
          </div>
        ))}
        <div className="app-sidebar-foot">
          <Link href="/" className="app-nav-link">
            ← Storefront
          </Link>
          <LogoutButton />
        </div>
      </aside>

      <main className="app-main">
        <div className="app-header">
          <div>
            <h1>{title}</h1>
            {subtitle ? <p className="muted small" style={{ margin: "0.35rem 0 0" }}>{subtitle}</p> : null}
          </div>
          {headerActions ? <div className="cluster">{headerActions}</div> : null}
        </div>
        {notice}
        {children}
      </main>
    </div>
  );
}
