import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getSellerByUserId } from "@/lib/modules/sellers";
import { listProductsBySeller } from "@/lib/modules/catalog";
import { formatMoney } from "@/lib/money";
import { Badge, EmptyState, StatusPill } from "@/components/ui";

export const metadata: Metadata = { title: "Products" };

export default async function SellerProductsPage() {
  const actor = await requirePageUser("/seller/products");
  const seller = getSellerByUserId(actor.id);
  if (!seller) redirect("/seller/onboarding");
  const products = listProductsBySeller(seller.id, { includeInactive: true });

  return (
    <DashShell
      variant="seller"
      title="Products"
      subtitle="Listings, stock and certificates. Only your own catalogue is visible here."
      nav={[]}
      headerActions={
        <Link className="btn btn-primary btn-sm" href="/seller/products/new">
          New listing
        </Link>
      }
    >
      {products.length === 0 ? (
        <EmptyState
          title="No listings yet"
          action={
            <Link className="btn btn-primary" href="/seller/products/new">
              Create your first listing
            </Link>
          }
        >
          {seller.status === "APPROVED"
            ? "Add a piece with at least one image and some stock, then publish it."
            : "You can prepare drafts now, but publishing needs an approved verification."}
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Listing</th>
                <th>SKU</th>
                <th>Price</th>
                <th>Stock</th>
                <th>Status</th>
                <th>Certificate</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {products.map((product) => (
                <tr key={product.id}>
                  <td>
                    <div className="row" style={{ gap: "0.6rem" }}>
                      {product.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={product.imageUrl}
                          alt=""
                          style={{ width: 40, height: 48, objectFit: "cover", borderRadius: 6 }}
                        />
                      ) : (
                        <div style={{ width: 40, height: 48, borderRadius: 6, background: "var(--parchment-deep)" }} />
                      )}
                      <div>
                        <Link href={`/seller/products/${product.id}`} className="strong">
                          {product.title}
                        </Link>
                        <div className="tiny muted">{product.categoryName}</div>
                      </div>
                    </div>
                  </td>
                  <td className="mono tiny">{product.slug}</td>
                  <td>{formatMoney(product.priceMinor)}</td>
                  <td>
                    <Badge tone={product.available === 0 ? "danger" : product.available <= 2 ? "gold" : "success"}>
                      {product.available} available
                    </Badge>
                  </td>
                  <td>
                    <StatusPill status={product.status} />
                  </td>
                  <td>
                    <span className="tiny muted">
                      {product.certificateState === "APPROVED"
                        ? "Reviewed"
                        : product.certificateState === "PENDING_REVIEW"
                          ? "Pending review"
                          : "None"}
                    </span>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <Link className="btn btn-ghost btn-sm" href={`/seller/products/${product.id}`}>
                      Manage
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashShell>
  );
}
