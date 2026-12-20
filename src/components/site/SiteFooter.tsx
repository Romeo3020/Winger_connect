import Link from "next/link";
import { runtimeFlags } from "@/lib/settings";
import { BRAND_TAGLINE, BrandMark, Wordmark } from "@/components/site/Brand";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";

export function SiteFooter() {
  const flags = runtimeFlags();
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <Link href="/" className="brand" style={{ color: "var(--parchment)", marginBottom: "0.8rem" }}>
              <BrandMark />
              <span>
                <Wordmark />
                <small style={{ color: "rgba(247,242,231,0.5)" }}>{BRAND_TAGLINE}</small>
              </span>
            </Link>
            <p style={{ maxWidth: "34ch", marginTop: "0.8rem" }}>
              A marketplace built for independent Tanzanian Wingers, with verification
              that is reviewed by people - not auto-generated badges.
            </p>
            <p className="tiny" style={{ color: "rgba(247,242,231,0.45)" }}>
              Version 01 pilot build · Prices in TZS
            </p>
            <InstallAppButton className="btn btn-light btn-sm" />
          </div>
          <div>
            <h4>Shop</h4>
            <div className="footer-links">
              <Link href="/marketplace">All listings</Link>
              <Link href="/marketplace?category=gemstones">Gemstones</Link>
              <Link href="/marketplace?category=paintings">Paintings</Link>
              <Link href="/marketplace?category=baskets">Baskets & weaving</Link>
            </div>
          </div>
          <div>
            <h4>Wingers</h4>
            <div className="footer-links">
              <Link href="/seller/onboarding">Apply to sell</Link>
              <Link href="/seller/verification">Verification</Link>
              <Link href="/login">Winger sign in</Link>
            </div>
          </div>
          <div>
            <h4>Platform status</h4>
            <div className="footer-links">
              <span>
                Payments:{" "}
                <strong style={{ color: flags.paymentConfigured ? "var(--gold-soft)" : "inherit" }}>
                  {flags.paymentConfigured ? flags.paymentProvider : "not configured"}
                </strong>
              </span>
              <span>
                Notifications:{" "}
                <strong style={{ color: flags.notificationsConfigured ? "var(--gold-soft)" : "inherit" }}>
                  {flags.notificationsConfigured ? flags.notificationProvider : "local outbox"}
                </strong>
              </span>
              <Link href="/policies">Policies & limits</Link>
            </div>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} Winger Connect. Built for a pilot in Tanzania.</span>
          <span>
            No payment, SMS, courier or lending provider is claimed as integrated until it is
            configured and tested end to end.
          </span>
        </div>
      </div>
    </footer>
  );
}
