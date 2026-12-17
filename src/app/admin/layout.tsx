import { DashShell } from "@/components/dash/DashShell";
import { requirePageStaff } from "@/lib/page-auth";
import { getDb } from "@/lib/db";
import {
  ChartIcon,
  ClipboardIcon,
  FileIcon,
  SettingsIcon,
  ShieldIcon,
  UsersIcon,
} from "@/components/icons";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageStaff();
  const db = getDb();
  const pendingApplications = (
    db.prepare("SELECT COUNT(*) AS c FROM verification_cases WHERE status = 'PENDING'").get() as { c: number }
  ).c;
  const moneyAttention = (
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM disputes WHERE status = 'OPEN')
              + (SELECT COUNT(*) FROM payouts WHERE status = 'FAILED')
              + (SELECT COUNT(*) FROM refunds WHERE status = 'FAILED')
              + (SELECT COUNT(*) FROM payout_accounts WHERE status = 'PENDING_APPROVAL') AS c`,
      )
      .get() as { c: number }
  ).c;
  const pendingCertificates = (
    db.prepare("SELECT COUNT(*) AS c FROM authenticity_certificates WHERE status = 'PENDING_REVIEW'").get() as {
      c: number;
    }
  ).c;

  return (
    <DashShell
      variant="admin"
      title="Admin workspace"
      subtitle={`Signed in as ${actor.fullName} · ${actor.roles.join(", ").toLowerCase()}`}
      nav={[]}
      sections={[
        {
          label: "Operations",
          items: [
            { href: "/admin", label: "Dashboard", icon: <ChartIcon width={15} height={15} /> },
            {
              href: "/admin/seller-applications",
              label: "Seller applications",
              icon: <ClipboardIcon width={15} height={15} />,
              badge: pendingApplications || undefined,
            },
            {
              href: "/admin/certificates",
              label: "Certificates",
              icon: <FileIcon width={15} height={15} />,
              badge: pendingCertificates || undefined,
            },
            { href: "/admin/orders", label: "Orders", icon: <ClipboardIcon width={15} height={15} /> },
            {
              href: "/admin/money",
              label: "Held money",
              icon: <ShieldIcon width={15} height={15} />,
              badge: moneyAttention || undefined,
            },
            { href: "/admin/users", label: "Users", icon: <UsersIcon width={15} height={15} /> },
          ],
        },
        {
          label: "Governance",
          items: [
            { href: "/admin/audit-logs", label: "Audit log", icon: <FileIcon width={15} height={15} /> },
            { href: "/admin/settings", label: "Settings", icon: <SettingsIcon width={15} height={15} /> },
            { href: "/admin/security", label: "Security", icon: <ShieldIcon width={15} height={15} /> },
          ],
        },
      ]}
    >
      {children}
    </DashShell>
  );
}
