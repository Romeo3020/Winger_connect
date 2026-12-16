"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { uploadFile } from "@/lib/upload";
import { Badge } from "@/components/ui";

const REGIONS = [
  "Arusha",
  "Dar es Salaam",
  "Dodoma",
  "Geita",
  "Iringa",
  "Kagera",
  "Katavi",
  "Kigoma",
  "Kilimanjaro",
  "Lindi",
  "Manyara",
  "Mara",
  "Mbeya",
  "Morogoro",
  "Mtwara",
  "Mwanza",
  "Njombe",
  "Pwani",
  "Rukwa",
  "Ruvuma",
  "Shinyanga",
  "Simiyu",
  "Singida",
  "Songwe",
  "Tabora",
  "Tanga",
  "Zanzibar",
];

interface DocumentSpec {
  type: "NATIONAL_ID" | "SHOP_PHOTO" | "BUSINESS_LICENCE" | "TIN_CERTIFICATE" | "UTILITY_BILL";
  label: string;
  required: boolean;
  hint: string;
}

const DOCUMENTS: DocumentSpec[] = [
  { type: "NATIONAL_ID", label: "National ID or passport", required: true, hint: "Photo or PDF of the identity page." },
  { type: "SHOP_PHOTO", label: "Shop or workspace photo", required: true, hint: "A photo showing where you work or display stock." },
  { type: "BUSINESS_LICENCE", label: "Business licence", required: false, hint: "If your business is registered." },
  { type: "TIN_CERTIFICATE", label: "TIN certificate", required: false, hint: "If you have a tax identification number." },
  { type: "UTILITY_BILL", label: "Proof of address", required: false, hint: "Utility bill or lease, if requested by the reviewer." },
];

export function SellerApplicationForm({
  initial,
}: {
  initial?: {
    shopName: string;
    description: string;
    region: string;
    district: string;
    publicPhone: string;
    publicEmail: string;
    craftFocus: string;
  };
}) {
  const router = useRouter();
  const { run, submitting, error, fields } = useSubmit<{ seller: { status: string } }>();
  const [values, setValues] = useState({
    shopName: initial?.shopName ?? "",
    description: initial?.description ?? "",
    region: initial?.region ?? "",
    district: initial?.district ?? "",
    publicPhone: initial?.publicPhone ?? "",
    publicEmail: initial?.publicEmail ?? "",
    craftFocus: initial?.craftFocus ?? "",
  });
  const [files, setFiles] = useState<Partial<Record<DocumentSpec["type"], File>>>({});
  const [uploadState, setUploadState] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  return (
    <form
      className="stack"
      style={{ gap: "1.25rem" }}
      onSubmit={async (event) => {
        event.preventDefault();
        setUploadError(null);
        const missing = DOCUMENTS.filter((doc) => doc.required && !files[doc.type]);
        if (missing.length > 0) {
          setUploadError(`Attach ${missing.map((doc) => doc.label).join(" and ")}.`);
          return;
        }
        try {
          const documents = [];
          for (const spec of DOCUMENTS) {
            const file = files[spec.type];
            if (!file) continue;
            setUploadState(`Uploading ${spec.label}…`);
            const uploaded = await uploadFile(file, "PRIVATE");
            documents.push({
              documentType: spec.type,
              objectKey: uploaded.objectKey,
              originalName: file.name,
              mimeType: uploaded.mimeType,
              sizeBytes: uploaded.size,
            });
          }
          setUploadState("Submitting application…");
          const result = await run("/api/v1/seller/applications", { body: { ...values, documents } });
          if (result) router.push("/seller/verification");
        } catch (uploadProblem) {
          setUploadError(uploadProblem instanceof Error ? uploadProblem.message : "The upload failed.");
        } finally {
          setUploadState(null);
        }
      }}
    >
      <div className="form-card stack">
        <div className="row-between">
          <h3 style={{ fontSize: "1.2rem" }}>Shop details</h3>
          <Badge tone="muted">Reviewed by a moderator</Badge>
        </div>
        <div className="field">
          <label htmlFor="shopName">Shop name</label>
          <input
            id="shopName"
            className="input"
            value={values.shopName}
            onChange={(event) => setValues({ ...values, shopName: event.target.value })}
            required
          />
          {fields.shopName ? <span className="field-error">{fields.shopName}</span> : null}
          <span className="field-hint">This is the public name customers will see.</span>
        </div>
        <div className="field">
          <label htmlFor="description">What do you make or sell?</label>
          <textarea
            id="description"
            className="textarea"
            minLength={40}
            maxLength={2000}
            value={values.description}
            onChange={(event) => setValues({ ...values, description: event.target.value })}
            required
          />
          {fields.description ? <span className="field-error">{fields.description}</span> : null}
          <span className="field-hint">{values.description.trim().length}/40 characters minimum.</span>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="region">Region</label>
            <select
              id="region"
              className="select"
              value={values.region}
              onChange={(event) => setValues({ ...values, region: event.target.value })}
              required
            >
              <option value="">Select a region</option>
              {REGIONS.map((region) => (
                <option key={region} value={region}>
                  {region}
                </option>
              ))}
            </select>
            {fields.region ? <span className="field-error">{fields.region}</span> : null}
          </div>
          <div className="field">
            <label htmlFor="district">District / town</label>
            <input
              id="district"
              className="input"
              value={values.district}
              onChange={(event) => setValues({ ...values, district: event.target.value })}
              required
            />
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="publicPhone">Public phone (optional)</label>
            <input
              id="publicPhone"
              className="input"
              inputMode="tel"
              value={values.publicPhone}
              onChange={(event) => setValues({ ...values, publicPhone: event.target.value })}
              placeholder="+2557XXXXXXXX"
            />
          </div>
          <div className="field">
            <label htmlFor="craftFocus">Craft focus (optional)</label>
            <input
              id="craftFocus"
              className="input"
              value={values.craftFocus}
              onChange={(event) => setValues({ ...values, craftFocus: event.target.value })}
              placeholder="Gemstones, weaving, painting…"
            />
          </div>
        </div>
      </div>

      <div className="form-card stack">
        <div>
          <h3 style={{ fontSize: "1.2rem" }}>Evidence for review</h3>
          <p className="note" style={{ margin: "0.3rem 0 0" }}>
            Documents are private. Reviewers open them through short-lived links. Uploading
            a document does not verify your shop - a person must approve the case.
          </p>
        </div>
        {DOCUMENTS.map((spec) => (
          <div key={spec.type} className="field">
            <label htmlFor={`doc-${spec.type}`}>
              {spec.label} {spec.required ? <span style={{ color: "var(--clay)" }}>*</span> : null}
            </label>
            <input
              id={`doc-${spec.type}`}
              className="input"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(event) => {
                const file = event.target.files?.[0];
                setFiles((current) => ({ ...current, [spec.type]: file }));
              }}
            />
            <span className="field-hint">
              {spec.hint} JPEG, PNG, WebP or PDF up to 5 MB.{" "}
              {files[spec.type] ? `Selected: ${files[spec.type]!.name}` : ""}
            </span>
          </div>
        ))}
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {uploadError ? <div className="alert alert-error">{uploadError}</div> : null}
      {uploadState ? <div className="alert alert-info">{uploadState}</div> : null}

      <div className="row">
        <button className="btn btn-primary" type="submit" disabled={submitting || Boolean(uploadState)}>
          {submitting ? "Submitting…" : "Submit application"}
        </button>
        <span className="note">You can browse the marketplace while you wait.</span>
      </div>
    </form>
  );
}
