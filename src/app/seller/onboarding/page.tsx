import Link from "next/link";
import type { Metadata } from "next";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getSellerByUserId } from "@/lib/modules/sellers";
import { SellerApplicationForm } from "@/components/seller/SellerApplicationForm";
import { Badge, StatusPill } from "@/components/ui";

export const metadata: Metadata = { title: "Shop application" };

export default async function SellerOnboardingPage() {
  const actor = await requirePageUser("/seller/onboarding");
  const seller = getSellerByUserId(actor.id);
  const editable = !seller || ["DRAFT", "REJECTED", "CHANGES_REQUESTED"].includes(seller.status);

  return (
    <DashShell
      variant="seller"
      title={seller ? "Shop profile" : "Become a Winger"}
      subtitle="One application, reviewed by a person. You cannot publish listings until it is approved."
      nav={[]}
      headerActions={<Link className="btn btn-outline btn-sm" href="/seller/verification">Verification status</Link>}
    >
      {seller && !editable ? (
        <div className="card stack">
          <div className="row-between">
            <div>
              <h3>{seller.shopName}</h3>
              <p className="note" style={{ margin: "0.25rem 0 0" }}>
                {seller.region}, {seller.district}
              </p>
            </div>
            <div className="chip-list">
              <StatusPill status={seller.verification.status ?? seller.status} />
              <Badge tone="muted">Submitted {new Date(seller.verification.submittedAt ?? seller.createdAt).toLocaleDateString("en-GB")}</Badge>
            </div>
          </div>
          <p className="note" style={{ margin: 0 }}>
            Your application is with the review team. You will see the reviewer&apos;s
            decision and reason on the verification page. Changes can be submitted if a
            reviewer asks for them.
          </p>
          <Link className="btn btn-sm" href="/seller/verification">
            View verification record
          </Link>
        </div>
      ) : (
        <>
          {seller?.verification.status === "CHANGES_REQUESTED" ? (
            <div className="alert alert-warn" style={{ marginBottom: "1rem" }}>
              <span>
                <strong>Changes requested.</strong> {seller.verification.decisionReason}
              </span>
            </div>
          ) : null}
          {seller?.verification.status === "REJECTED" ? (
            <div className="alert alert-error" style={{ marginBottom: "1rem" }}>
              <span>
                <strong>Previous application was not approved.</strong>{" "}
                {seller.verification.decisionReason} You can submit a corrected application.
              </span>
            </div>
          ) : null}
          <SellerApplicationForm
            initial={
              seller
                ? {
                    shopName: seller.shopName,
                    description: seller.description,
                    region: seller.region,
                    district: seller.district,
                    publicPhone: seller.publicPhone ?? "",
                    publicEmail: seller.publicEmail ?? "",
                    craftFocus: seller.craftFocus ?? "",
                  }
                : undefined
            }
          />
        </>
      )}
    </DashShell>
  );
}
