import Link from "next/link";
import { ShieldIcon } from "@/components/icons";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-shell">
      <aside className="auth-aside">
        <Link href="/" className="brand" style={{ color: "var(--parchment)" }}>
          <span className="brand-mark" aria-hidden>
            W
          </span>
          <span>
            Winger Connect
            <small style={{ color: "rgba(247,242,231,0.55)" }}>Tanzanian makers</small>
          </span>
        </Link>

        <div style={{ maxWidth: "34ch", position: "relative", zIndex: 1 }}>
          <h2 style={{ color: "var(--white)", fontSize: "clamp(1.8rem, 3vw, 2.5rem)" }}>
            Trust is built in the workflow.
          </h2>
          <p style={{ color: "rgba(247,242,231,0.75)", marginTop: "0.8rem" }}>
            Sellers are reviewed by people. Certificates are reviewed separately from
            uploads. Payments only change state after a verified provider event.
          </p>
          <div className="chip-list" style={{ marginTop: "1.2rem" }}>
            <span className="badge" style={{ background: "rgba(247,242,231,0.12)", color: "var(--parchment)" }}>
              <ShieldIcon width={12} height={12} /> Server-side permissions
            </span>
            <span className="badge" style={{ background: "rgba(247,242,231,0.12)", color: "var(--parchment)" }}>
              HttpOnly sessions
            </span>
          </div>
        </div>

        <p className="tiny" style={{ color: "rgba(247,242,231,0.5)", position: "relative", zIndex: 1 }}>
          Version 01 pilot · Tanzania · TZS
        </p>
      </aside>
      <main className="auth-main">{children}</main>
    </div>
  );
}
