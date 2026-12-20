import type { Metadata } from "next";
import { requirePageUser } from "@/lib/page-auth";
import { getUserById } from "@/lib/modules/identity";
import { TotpSetup } from "@/components/admin/AdminTools";
import { Badge } from "@/components/ui";

export const metadata: Metadata = { title: "Sign-in security" };

/**
 * Two-factor sign-in for Wingers. The concept asks for a second sign-in step
 * for sellers as well as admins; for Wingers it is optional during the pilot,
 * and once it is on every sign-in asks for a code from an authenticator app.
 */
export default async function SellerSecurityPage() {
  const actor = await requirePageUser("/seller/security");
  const user = getUserById(actor.id);
  const enabled = Boolean(user?.totpEnabled);

  return (
    <div className="grid grid-2" style={{ alignItems: "start", gap: "1.25rem" }}>
      <div className="card stack">
        <div className="row-between">
          <h3 style={{ fontSize: "1.15rem" }}>Two-step sign-in</h3>
          <Badge tone={enabled ? "success" : "gold"}>{enabled ? "on" : "recommended"}</Badge>
        </div>
        <TotpSetup enabled={enabled} />
        <p className="note" style={{ margin: 0 }}>
          With two-step sign-in on, your password alone cannot open your shop. Each sign-in
          also asks for the 6-digit code from an authenticator app on your phone, such as
          Google Authenticator or Microsoft Authenticator.
        </p>
      </div>
      <div className="card stack">
        <h3 style={{ fontSize: "1.15rem" }}>Why it matters for Wingers</h3>
        <p style={{ margin: 0 }}>
          Your Winger account holds your payout number, your orders and your buyers&apos;
          delivery details. Someone who learns your password could change where your money
          goes. Two-step sign-in stops them at the door.
        </p>
        <p className="note" style={{ margin: 0 }}>
          Lost your phone? Contact Winger Connect support to reset two-step sign-in after an
          identity check.
        </p>
      </div>
    </div>
  );
}
