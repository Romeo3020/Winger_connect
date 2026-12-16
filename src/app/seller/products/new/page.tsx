import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getSellerByUserId, isSellerApproved } from "@/lib/modules/sellers";
import { listCategories } from "@/lib/modules/catalog";
import { ProductForm } from "@/components/seller/ProductTools";

export const metadata: Metadata = { title: "New listing" };

export default async function NewProductPage() {
  const actor = await requirePageUser("/seller/products/new");
  const seller = getSellerByUserId(actor.id);
  if (!seller) redirect("/seller/onboarding");
  const categories = listCategories();
  const approved = isSellerApproved(seller);

  return (
    <DashShell
      variant="seller"
      title="New listing"
      subtitle="Create a draft, add images and stock, then publish."
      nav={[]}
      headerActions={<Link className="btn btn-ghost btn-sm" href="/seller/products">Back to products</Link>}
      notice={
        !approved ? (
          <div className="alert alert-warn" style={{ marginBottom: "1rem" }}>
            <span>
              Verification is not approved yet, so you can save this as a draft but cannot
              publish it. <Link href="/seller/verification" style={{ textDecoration: "underline" }}>Check status</Link>
            </span>
          </div>
        ) : null
      }
    >
      <div style={{ maxWidth: 760 }}>
        <ProductForm categories={categories.map((c) => ({ id: c.id, name: c.name }))} />
      </div>
    </DashShell>
  );
}
