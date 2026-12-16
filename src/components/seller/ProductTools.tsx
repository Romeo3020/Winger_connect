"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { uploadFile } from "@/lib/upload";
import { formatMoney } from "@/lib/money";
import { Badge, StatusPill } from "@/components/ui";
import { PlusIcon } from "@/components/icons";

interface ImageRef {
  objectKey: string;
  url: string;
  altText?: string;
}

export function ProductForm({
  categories,
  initial,
}: {
  categories: { id: string; name: string }[];
  initial?: {
    id: string;
    title: string;
    description: string;
    categoryId: string;
    sku: string;
    priceMinor: number;
    region: string;
    district: string;
    status: string;
    images: ImageRef[];
  };
}) {
  const router = useRouter();
  const { run, submitting, error, fields } = useSubmit<{ product: { id: string; slug?: string } }>();
  const [values, setValues] = useState({
    title: initial?.title ?? "",
    description: initial?.description ?? "",
    categoryId: initial?.categoryId ?? categories[0]?.id ?? "",
    sku: initial?.sku ?? "",
    price: initial ? String(initial.priceMinor / 100) : "",
    region: initial?.region ?? "",
    district: initial?.district ?? "",
    quantity: "0",
  });
  const [images, setImages] = useState<ImageRef[]>(initial?.images ?? []);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    setUploadError(null);
    setUploading(true);
    try {
      const uploaded: ImageRef[] = [];
      for (const file of Array.from(files).slice(0, 6 - images.length)) {
        const result = await uploadFile(file, "PUBLIC");
        uploaded.push({ objectKey: result.objectKey, url: result.url, altText: values.title });
      }
      setImages((current) => [...current, ...uploaded].slice(0, 6));
    } catch (problem) {
      setUploadError(problem instanceof Error ? problem.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <form
      className="stack form-card"
      style={{ gap: "1rem" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const body: Record<string, unknown> = {
          title: values.title,
          description: values.description,
          categoryId: values.categoryId,
          sku: values.sku,
          priceMinor: Math.round(Number(values.price) * 100),
          region: values.region,
          district: values.district,
          images: images.map((image) => ({ objectKey: image.objectKey, altText: image.altText })),
        };
        if (!initial) body.quantity = Number(values.quantity);
        const result = initial
          ? await run(`/api/v1/seller/products/${initial.id}`, { method: "PATCH", body, refresh: false })
          : await run("/api/v1/seller/products", { body, refresh: false });
        if (result?.product?.id) {
          if (!initial) router.push(`/seller/products/${result.product.id}`);
          else router.refresh();
        }
      }}
    >
      <div className="row-between">
        <h3 style={{ fontSize: "1.15rem" }}>{initial ? "Edit listing" : "New listing"}</h3>
        {initial ? <StatusPill status={initial.status} /> : <Badge tone="muted">Starts as draft</Badge>}
      </div>

      <div className="field">
        <label htmlFor="title">Title</label>
        <input
          id="title"
          className="input"
          value={values.title}
          onChange={(event) => setValues({ ...values, title: event.target.value })}
          required
        />
        {fields.title ? <span className="field-error">{fields.title}</span> : null}
      </div>

      <div className="field">
        <label htmlFor="description">Description</label>
        <textarea
          id="description"
          className="textarea"
          minLength={30}
          value={values.description}
          onChange={(event) => setValues({ ...values, description: event.target.value })}
          required
        />
        {fields.description ? <span className="field-error">{fields.description}</span> : null}
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="category">Category</label>
          <select
            id="category"
            className="select"
            value={values.categoryId}
            onChange={(event) => setValues({ ...values, categoryId: event.target.value })}
            required
          >
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="sku">SKU</label>
          <input
            id="sku"
            className="input"
            value={values.sku}
            onChange={(event) => setValues({ ...values, sku: event.target.value })}
            required
          />
          {fields.sku ? <span className="field-error">{fields.sku}</span> : null}
        </div>
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="price">Price (TZS)</label>
          <input
            id="price"
            className="input"
            type="number"
            min={1}
            step={500}
            value={values.price}
            onChange={(event) => setValues({ ...values, price: event.target.value })}
            required
          />
          {fields.priceMinor ? <span className="field-error">{fields.priceMinor}</span> : null}
          <span className="field-hint">
            {values.price ? `Customers see ${formatMoney(Math.round(Number(values.price) * 100))}` : "Whole shillings"}
          </span>
        </div>
        <div className="field">
          <label htmlFor="quantity">{initial ? "Stock (use the inventory panel)" : "Opening stock"}</label>
          <input
            id="quantity"
            className="input"
            type="number"
            min={0}
            value={initial ? "" : values.quantity}
            disabled={Boolean(initial)}
            onChange={(event) => setValues({ ...values, quantity: event.target.value })}
          />
        </div>
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="region">Region</label>
          <input
            id="region"
            className="input"
            value={values.region}
            onChange={(event) => setValues({ ...values, region: event.target.value })}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="district">District</label>
          <input
            id="district"
            className="input"
            value={values.district}
            onChange={(event) => setValues({ ...values, district: event.target.value })}
            required
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="images">Images (up to 6)</label>
        <input
          id="images"
          className="input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={uploading || images.length >= 6}
          onChange={(event) => handleFiles(event.target.files)}
        />
        <span className="field-hint">
          {uploading ? "Uploading…" : "The first image is used on cards. JPEG, PNG or WebP up to 5 MB."}
        </span>
        {uploadError ? <span className="field-error">{uploadError}</span> : null}
        <div className="cluster" style={{ marginTop: "0.5rem" }}>
          {images.map((image) => (
            <div key={image.objectKey} style={{ position: "relative" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image.url}
                alt=""
                style={{ width: 76, height: 76, objectFit: "cover", borderRadius: 8, border: "1px solid rgba(16,36,29,0.12)" }}
              />
              <button
                type="button"
                className="icon-btn"
                style={{ position: "absolute", top: -6, right: -6, width: "1.4rem", height: "1.4rem", fontSize: "0.7rem" }}
                aria-label="Remove image"
                onClick={() => setImages((current) => current.filter((item) => item.objectKey !== image.objectKey))}
              >
                ×
              </button>
            </div>
          ))}
          {images.length === 0 ? (
            <span className="note">No images yet. Publishing requires at least one.</span>
          ) : null}
        </div>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}
      <div className="row">
        <button className="btn btn-primary" type="submit" disabled={submitting || uploading}>
          {submitting ? "Saving…" : initial ? "Save changes" : "Create listing"}
        </button>
      </div>
    </form>
  );
}

export function InventoryControl({
  productId,
  quantity,
  reserved,
}: {
  productId: string;
  quantity: number;
  reserved: number;
}) {
  const router = useRouter();
  const { run, submitting, error } = useSubmit();
  const [mode, setMode] = useState<"SET" | "DELTA">("DELTA");
  const [value, setValue] = useState("0");
  const [note, setNote] = useState("");

  return (
    <form
      className="stack"
      style={{ gap: "0.6rem" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run(`/api/v1/seller/products/${productId}/inventory`, {
          method: "PATCH",
          body: { mode, value: Number(value), note: note || undefined },
        });
        if (result) {
          setValue("0");
          setNote("");
          router.refresh();
        }
      }}
    >
      <div className="row-between">
        <div>
          <span className="label">Stock on hand</span>
          <strong style={{ fontFamily: "var(--font-display)", fontSize: "1.6rem" }}>{quantity}</strong>
          <p className="note" style={{ margin: 0 }}>
            {reserved} reserved by pending orders · {quantity - reserved} purchasable
          </p>
        </div>
        <Badge tone={quantity - reserved <= 0 ? "danger" : quantity - reserved <= 2 ? "gold" : "success"}>
          {quantity - reserved <= 0 ? "Sold out" : quantity - reserved <= 2 ? "Low stock" : "In stock"}
        </Badge>
      </div>
      <div className="row" style={{ gap: "0.4rem" }}>
        <select className="select" value={mode} onChange={(event) => setMode(event.target.value as "SET" | "DELTA")} style={{ width: "auto" }}>
          <option value="DELTA">Add / remove</option>
          <option value="SET">Set to</option>
        </select>
        <input
          className="input"
          type="number"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          style={{ width: "110px" }}
          aria-label="Stock adjustment"
        />
        <button className="btn btn-sm" type="submit" disabled={submitting}>
          {submitting ? "Saving…" : "Update stock"}
        </button>
      </div>
      <input
        className="input"
        placeholder="Reason (optional, recorded in movement history)"
        value={note}
        maxLength={200}
        onChange={(event) => setNote(event.target.value)}
      />
      {error ? <div className="alert alert-error">{error}</div> : null}
    </form>
  );
}

export function ProductStatusControl({ productId, status }: { productId: string; status: string }) {
  const router = useRouter();
  const { run, submitting, error } = useSubmit();
  const options =
    status === "ACTIVE"
      ? [
          { value: "PAUSED", label: "Pause listing" },
          { value: "ARCHIVED", label: "Archive" },
        ]
      : status === "ARCHIVED"
        ? [{ value: "DRAFT", label: "Restore as draft" }]
        : [
            { value: "ACTIVE", label: "Publish" },
            status === "PAUSED" ? { value: "DRAFT", label: "Move to draft" } : { value: "ARCHIVED", label: "Archive" },
          ];

  return (
    <div className="stack" style={{ gap: "0.4rem" }}>
      <div className="cluster">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`btn btn-sm ${option.value === "ACTIVE" ? "btn-primary" : "btn-outline"}`}
            disabled={submitting}
            onClick={() => run(`/api/v1/seller/products/${productId}/status`, { body: { status: option.value } })}
          >
            {option.label}
          </button>
        ))}
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      <p className="note" style={{ margin: 0 }}>
        Publishing requires an approved verification, at least one image and available stock.
      </p>
    </div>
  );
}

export function CertificateUploadForm({ productId }: { productId: string }) {
  const router = useRouter();
  const { run, submitting, error, fields } = useSubmit();
  const [certificateNo, setCertificateNo] = useState("");
  const [issuer, setIssuer] = useState("");
  const [issuedAt, setIssuedAt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="stack"
      style={{ gap: "0.6rem" }}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!file) return;
        setBusy(true);
        try {
          const uploaded = await uploadFile(file, "PRIVATE");
          const result = await run(`/api/v1/seller/products/${productId}/certificates`, {
            body: {
              certificateNo,
              issuer,
              issuedAt: issuedAt || undefined,
              objectKey: uploaded.objectKey,
            },
          });
          if (result) {
            setCertificateNo("");
            setIssuer("");
            setIssuedAt("");
            setFile(null);
            router.refresh();
          }
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="field-row">
        <div className="field">
          <label htmlFor="cert-no">Certificate number</label>
          <input
            id="cert-no"
            className="input"
            value={certificateNo}
            onChange={(event) => setCertificateNo(event.target.value)}
            required
          />
          {fields.certificateNo ? <span className="field-error">{fields.certificateNo}</span> : null}
        </div>
        <div className="field">
          <label htmlFor="cert-issuer">Issuer / lab</label>
          <input
            id="cert-issuer"
            className="input"
            value={issuer}
            onChange={(event) => setIssuer(event.target.value)}
            required
          />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="cert-date">Issued on</label>
          <input id="cert-date" className="input" type="date" value={issuedAt} onChange={(event) => setIssuedAt(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="cert-file">Document</label>
          <input
            id="cert-file"
            className="input"
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            required
          />
        </div>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      <button className="btn btn-sm" type="submit" disabled={submitting || busy || !file}>
        {busy || submitting ? "Uploading…" : "Submit for review"}
      </button>
      <p className="note" style={{ margin: 0 }}>
        The document stays private. A moderator decides whether it is approved, rejected or
        expired; only then can the listing show a reviewed certificate.
      </p>
    </form>
  );
}

export function AddProductLink() {
  return (
    <a className="btn btn-primary btn-sm" href="/seller/products/new">
      <PlusIcon width={14} height={14} /> New listing
    </a>
  );
}
