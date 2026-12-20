import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import {
  BoxIcon,
  ChartIcon,
  ClipboardIcon,
  FileIcon,
  ShieldIcon,
} from "@/components/icons";

export default async function SellerLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageUser("/seller");
  return (
    <DashShell
      variant="seller"
      title="Winger workspace"
      subtitle={`Signed in as ${actor.fullName}`}
      nav={[]}
      sections={[
        {
          label: "Overview",
          items: [
            { href: "/seller", label: "Dashboard", icon: <ChartIcon width={15} height={15} /> },
            { href: "/seller/orders", label: "Orders", icon: <ClipboardIcon width={15} height={15} /> },
            { href: "/seller/payouts", label: "Payouts", icon: <ShieldIcon width={15} height={15} /> },
          ],
        },
        {
          label: "Catalogue",
          items: [
            { href: "/seller/products", label: "Products", icon: <BoxIcon width={15} height={15} /> },
            { href: "/seller/reports", label: "Reports", icon: <FileIcon width={15} height={15} /> },
          ],
        },
        {
          label: "Account",
          items: [
            { href: "/seller/verification", label: "Verification", icon: <ShieldIcon width={15} height={15} /> },
            { href: "/seller/onboarding", label: "Shop profile", icon: <FileIcon width={15} height={15} /> },
            { href: "/seller/security", label: "Sign-in security", icon: <ShieldIcon width={15} height={15} /> },
          ],
        },
      ]}
    >
      {children}
    </DashShell>
  );
}
