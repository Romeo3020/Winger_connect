import Link from "next/link";
import type { Metadata } from "next";
import { requirePageUser } from "@/lib/page-auth";
import { getUserById, listAddresses } from "@/lib/modules/identity";
import { getSellerByUserId } from "@/lib/modules/sellers";
import { ProfileForm, AddressBook } from "@/components/account/AccountForms";
import { Badge, StatusPill } from "@/components/ui";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const actor = await requirePageUser("/account");
  const user = getUserById(actor.id);
  const addresses = listAddresses(actor.id);
  const seller = getSellerByUserId(actor.id);

  return (
    <div className="container section-tight">
      <div className="page-head">
        <div>
          <span className="eyebrow">Account</span>
          <h1 style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.4rem)", marginTop: "0.3rem" }}>
            Hello, {actor.fullName.split(" ")[0]}
          </h1>
          <div className="cluster" style={{ marginTop: "0.5rem" }}>
            {actor.roles.map((role) => (
              <Badge key={role} tone="muted">
                {role.toLowerCase()}
              </Badge>
            ))}
          </div>
        </div>
        <div className="cluster">
          <Link className="btn btn-outline btn-sm" href="/account/orders">
            My orders
          </Link>
          <Link className="btn btn-outline btn-sm" href="/account/saved">
            Saved items
          </Link>
        </div>
      </div>

      <div className="grid grid-2" style={{ gap: "1.25rem", alignItems: "start" }}>
        <div className="stack" style={{ gap: "1.25rem" }}>
          <ProfileForm
            fullName={user?.fullName ?? actor.fullName}
            email={user?.email ?? null}
            phone={user?.phone ?? null}
            phoneVerified={user?.phoneVerified ?? false}
            totpEnabled={user?.totpEnabled ?? false}
          />
          <AddressBook addresses={addresses} />
        </div>

        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="card stack">
            <h3 style={{ fontSize: "1.2rem" }}>Selling on Winger Connect</h3>
            {seller ? (
              <>
                <div className="spec-list">
                  <div className="spec-row">
                    <span>Shop</span>
                    <span>{seller.shopName}</span>
                  </div>
                  <div className="spec-row">
                    <span>Application</span>
                    <span>
                      <StatusPill status={seller.verification.status ?? seller.status} />
                    </span>
                  </div>
                </div>
                <Link className="btn btn-sm" href={seller.status === "APPROVED" ? "/seller" : "/seller/verification"}>
                  {seller.status === "APPROVED" ? "Open Winger workspace" : "View application"}
                </Link>
              </>
            ) : (
              <>
                <p className="note" style={{ margin: 0 }}>
                  You do not have a Winger shop yet. Applications include an ID document
                  and a shop photo, reviewed by a moderator.
                </p>
                <Link className="btn btn-sm" href="/seller/onboarding">
                  Apply to sell
                </Link>
              </>
            )}
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.2rem" }}>Security</h3>
            <p className="note" style={{ margin: 0 }}>
              Two-factor authentication is required for administrators before privileged
              actions and is available to any account. Sessions are HttpOnly cookies and
              can be revoked by signing out.
            </p>
            {actor.roles.includes("ADMIN") ? (
              <Link className="btn btn-outline btn-sm" href="/admin/security">
                Manage admin 2FA
              </Link>
            ) : null}
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.2rem" }}>Notifications</h3>
            <p className="note" style={{ margin: 0 }}>
              No SMS or email provider is connected in this pilot, so order and
              application messages are queued in the platform outbox for manual follow-up.
              This is recorded as an open decision.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
