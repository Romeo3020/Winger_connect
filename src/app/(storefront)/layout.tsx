import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { MobileTabBar } from "@/components/site/MobileTabBar";
import { getConfig } from "@/lib/config";

export default function StorefrontLayout({ children }: { children: React.ReactNode }) {
  const config = getConfig();
  return (
    <>
      {config.DEMO_DATA_ENABLED ? (
        <div className="demo-banner">
          <div className="container">
            <span>
              <strong>Development environment.</strong> Every seller, product, rating and
              certificate here is clearly labelled demo data.
            </span>
            <span className="tiny">No real orders, payments or verified businesses.</span>
          </div>
        </div>
      ) : null}
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
      <MobileTabBar />
    </>
  );
}
