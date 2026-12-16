import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashShell } from "@/components/dash/DashShell";
import { requirePageUser } from "@/lib/page-auth";
import { getSellerProduct, listCategories } from "@/lib/modules/catalog";
import {
  CertificateUploadForm,
  InventoryControl,
  ProductForm,
  ProductStatusControl,
} from "@/components/seller/ProductTools";
import { Badge, StatusPill, formatDateTime } from "@/components/ui";

export const metadata: Metadata = { title: "Manage listing" };

export default async function SellerProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePageUser(`/seller/products/${id}`);
  let product;
  try {
    product = getSellerProduct(actor, id);
  } catch {
    redirect("/seller/products");
  }
  const categories = listCategories();

  return (
    <DashShell
      variant="seller"
      title={product.title}
      subtitle={`${product.categoryName} · ${product.region}`}
      nav={[]}
      headerActions={
        <>
          <StatusPill status={product.status} />
          <Link className="btn btn-outline btn-sm" href={`/products/${product.slug}`}>
            View public page
          </Link>
        </>
      }
    >
      <div className="grid grid-2" style={{ gap: "1.25rem", alignItems: "start" }}>
        <div className="stack" style={{ gap: "1.25rem" }}>
          <ProductForm
            categories={categories.map((c) => ({ id: c.id, name: c.name }))}
            initial={{
              id: product.id,
              title: product.title,
              description: product.description,
              categoryId: product.categoryId,
              sku: product.sku,
              priceMinor: product.priceMinor,
              region: product.region,
              district: product.district,
              status: product.status,
              images: product.images.map((image) => ({
                objectKey: image.objectKey,
                url: image.url,
                altText: image.altText,
              })),
            }}
          />

          <div className="card stack">
            <h3 style={{ fontSize: "1.1rem" }}>Certificate</h3>
            {product.certificates.length === 0 ? (
              <p className="note" style={{ margin: 0 }}>
                No certificate uploaded for this listing.
              </p>
            ) : (
              <div className="stack" style={{ gap: "0.6rem" }}>
                {product.certificates.map((certificate) => (
                  <div key={certificate.id} className="panel" style={{ padding: "0.7rem" }}>
                    <div className="row-between">
                      <strong className="small">{certificate.certificateNo}</strong>
                      <StatusPill status={certificate.status} />
                    </div>
                    <p className="note" style={{ margin: "0.2rem 0 0" }}>
                      {certificate.issuer}
                      {certificate.decisionReason ? ` · ${certificate.decisionReason}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            )}
            <div className="divider" />
            <CertificateUploadForm productId={product.id} />
          </div>
        </div>

        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="card">
            <InventoryControl productId={product.id} quantity={product.quantity} reserved={product.reserved} />
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.1rem" }}>Publishing</h3>
            <ProductStatusControl productId={product.id} status={product.status} />
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.1rem" }}>Stock history</h3>
            {product.movements.length === 0 ? (
              <p className="note" style={{ margin: 0 }}>No movements recorded.</p>
            ) : (
              <div className="stack" style={{ gap: "0.45rem" }}>
                {product.movements.map((movement) => (
                  <div key={movement.id} className="row-between" style={{ fontSize: "0.82rem", gap: "0.6rem" }}>
                    <div>
                      <strong style={{ color: movement.delta >= 0 ? "var(--success)" : "var(--clay)" }}>
                        {movement.delta > 0 ? "+" : ""}
                        {movement.delta}
                      </strong>{" "}
                      <span className="muted">{movement.reason.replaceAll("_", " ").toLowerCase()}</span>
                      <div className="tiny muted">
                        {movement.actorName} · {formatDateTime(movement.createdAt)}
                      </div>
                    </div>
                    <Badge tone="muted">{movement.balanceAfter} left</Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </DashShell>
  );
}
