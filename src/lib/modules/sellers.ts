import { addDays, getDb, newId, nowIso, type Db } from "@/lib/db";
import { assertOwnedObjectKey } from "@/lib/providers/storage";
import { errors } from "@/lib/errors";
import type { Actor } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { notifySafely } from "@/lib/providers/notifications";

export type VerificationStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "CHANGES_REQUESTED"
  | "REVOKED";

export interface SellerProfile {
  id: string;
  userId: string;
  shopName: string;
  slug: string;
  description: string;
  region: string;
  district: string;
  publicPhone: string | null;
  publicEmail: string | null;
  craftFocus: string | null;
  status: "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | "CHANGES_REQUESTED" | "SUSPENDED";
  isDemo: boolean;
  createdAt: string;
  verification: {
    caseId: string | null;
    status: VerificationStatus | null;
    submittedAt: string | null;
    reviewedAt: string | null;
    decisionReason: string | null;
    expiresAt: string | null;
  };
}

function mapProfile(row: Record<string, unknown>): Omit<SellerProfile, "verification"> {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    shopName: String(row.shop_name),
    slug: String(row.slug),
    description: String(row.description),
    region: String(row.region),
    district: String(row.district),
    publicPhone: (row.public_phone as string | null) ?? null,
    publicEmail: (row.public_email as string | null) ?? null,
    craftFocus: (row.craft_focus as string | null) ?? null,
    status: row.status as SellerProfile["status"],
    isDemo: Boolean(row.is_demo),
    createdAt: String(row.created_at),
  };
}

function latestCase(wingerId: string, db: Db) {
  return db
    .prepare(
      `SELECT id, status, submitted_at, reviewed_by, reviewed_at, decision_reason, expires_at
         FROM verification_cases WHERE winger_id = ? ORDER BY submitted_at DESC LIMIT 1`,
    )
    .get(wingerId) as
    | {
        id: string;
        status: VerificationStatus;
        submitted_at: string;
        reviewed_by: string | null;
        reviewed_at: string | null;
        decision_reason: string | null;
        expires_at: string | null;
      }
    | undefined;
}

function withCase(profile: Omit<SellerProfile, "verification">, row: ReturnType<typeof latestCase>): SellerProfile {
  return {
    ...profile,
    verification: {
      caseId: row?.id ?? null,
      status: row?.status ?? null,
      submittedAt: row?.submitted_at ?? null,
      reviewedAt: row?.reviewed_at ?? null,
      decisionReason: row?.decision_reason ?? null,
      expiresAt: row?.expires_at ?? null,
    },
  };
}

export function getSellerByUserId(userId: string, db: Db = getDb()): SellerProfile | null {
  const row = db.prepare("SELECT * FROM winger_profiles WHERE user_id = ?").get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return withCase(mapProfile(row), latestCase(String(row.id), db));
}

export function getSellerById(wingerId: string, db: Db = getDb()): SellerProfile | null {
  const row = db.prepare("SELECT * FROM winger_profiles WHERE id = ?").get(wingerId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return withCase(mapProfile(row), latestCase(wingerId, db));
}

export function getSellerBySlug(slug: string, db: Db = getDb()): SellerProfile | null {
  const row = db.prepare("SELECT * FROM winger_profiles WHERE slug = ?").get(slug) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return withCase(mapProfile(row), latestCase(String(row.id), db));
}

/**
 * Selling permission requires an APPROVED case that a real administrator signed
 * off on, that has not expired, and a seller record that is not demo data.
 */
export function isSellerApproved(seller: SellerProfile | null): boolean {
  if (!seller) return false;
  if (seller.status !== "APPROVED") return false;
  if (seller.verification.status !== "APPROVED") return false;
  if (seller.isDemo) return false;
  if (seller.verification.expiresAt && new Date(seller.verification.expiresAt).getTime() < Date.now()) {
    return false;
  }
  return true;
}

/** Public trust badge: only a human-reviewed, non-demo approval earns it. */
export function publicVerification(seller: SellerProfile): {
  state: "VERIFIED" | "PENDING" | "REJECTED" | "NONE";
  label: string;
  reviewedAt: string | null;
  demoData: boolean;
} {
  if (seller.isDemo) {
    return {
      state: "NONE",
      label: "Demo seller data - not a verified business",
      reviewedAt: null,
      demoData: true,
    };
  }
  if (seller.verification.status === "APPROVED" && seller.status === "APPROVED") {
    return {
      state: "VERIFIED",
      label: "Verified Winger",
      reviewedAt: seller.verification.reviewedAt,
      demoData: false,
    };
  }
  if (seller.verification.status === "REJECTED") {
    return { state: "REJECTED", label: "Verification not approved", reviewedAt: null, demoData: false };
  }
  return { state: "PENDING", label: "Verification in review", reviewedAt: null, demoData: false };
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
}

function uniqueSlug(base: string, db: Db): string {
  const root = slugify(base) || "winger";
  let candidate = root;
  let suffix = 1;
  while (db.prepare("SELECT 1 FROM winger_profiles WHERE slug = ?").get(candidate)) {
    candidate = `${root}-${suffix++}`;
  }
  return candidate;
}

export interface ApplicationDocument {
  documentType: "NATIONAL_ID" | "BUSINESS_LICENCE" | "TIN_CERTIFICATE" | "SHOP_PHOTO" | "UTILITY_BILL";
  objectKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface ApplicationInput {
  shopName: string;
  description: string;
  region: string;
  district: string;
  publicPhone?: string;
  publicEmail?: string;
  craftFocus?: string;
  documents: ApplicationDocument[];
}

const REQUIRED_DOCUMENTS: ApplicationDocument["documentType"][] = ["NATIONAL_ID", "SHOP_PHOTO"];

/**
 * Submit (or re-submit) a seller application. A submission creates a NEW case
 * so history is preserved; uploading files is never treated as verification.
 */
export async function submitApplication(
  actor: Actor,
  input: ApplicationInput,
  db: Db = getDb(),
): Promise<SellerProfile> {
  const shopName = input.shopName.trim();
  if (shopName.length < 3) throw errors.validation("Enter your shop name.", { shopName: "Required" });
  if (input.description.trim().length < 40) {
    throw errors.validation("Describe your craft in at least 40 characters.", {
      description: "Tell customers about your craft.",
    });
  }
  if (!input.region.trim() || !input.district.trim()) {
    throw errors.validation("Select your region and district.");
  }
  const existing = getSellerByUserId(actor.id, db);
  if (existing && !["DRAFT", "REJECTED", "CHANGES_REQUESTED"].includes(existing.status)) {
    throw errors.conflict("Your application is already submitted or approved.");
  }
  if (existing?.verification.status === "PENDING") {
    throw errors.conflict("Your application is already with the review team.");
  }
  for (const doc of input.documents) assertOwnedObjectKey(doc.objectKey, actor.id, "PRIVATE");
  const supplied = new Set(input.documents.map((d) => d.documentType));
  const missing = REQUIRED_DOCUMENTS.filter((doc) => !supplied.has(doc));
  if (missing.length > 0) {
    throw errors.validation(`Missing required documents: ${missing.join(", ")}.`, {
      documents: `Attach ${missing.join(" and ")}.`,
    });
  }

  const timestamp = nowIso();
  const result = db.transaction(() => {
    let wingerId = existing?.id;
    if (!wingerId) {
      wingerId = newId();
      db.prepare(
        `INSERT INTO winger_profiles (id, user_id, shop_name, slug, description, region, district, public_phone, public_email, craft_focus, status, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, ?, ?)`,
      ).run(
        wingerId,
        actor.id,
        shopName,
        uniqueSlug(shopName, db),
        input.description.trim(),
        input.region.trim(),
        input.district.trim(),
        input.publicPhone?.trim() || actor.phone,
        input.publicEmail?.trim() || actor.email,
        input.craftFocus?.trim() || null,
        timestamp,
        timestamp,
      );
      const hasRole = db.prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role = 'WINGER'").get(actor.id);
      if (!hasRole) {
        db.prepare("INSERT INTO user_roles (user_id, role, granted_at) VALUES (?, 'WINGER', ?)").run(actor.id, timestamp);
      }
    } else {
      db.prepare(
        `UPDATE winger_profiles SET shop_name = ?, description = ?, region = ?, district = ?, public_phone = ?, public_email = ?, craft_focus = ?, status = 'PENDING', updated_at = ? WHERE id = ?`,
      ).run(
        shopName,
        input.description.trim(),
        input.region.trim(),
        input.district.trim(),
        input.publicPhone?.trim() || actor.phone,
        input.publicEmail?.trim() || actor.email,
        input.craftFocus?.trim() || null,
        timestamp,
        wingerId,
      );
    }

    const caseId = newId();
    db.prepare(
      `INSERT INTO verification_cases (id, winger_id, status, submitted_at, created_at)
       VALUES (?, ?, 'PENDING', ?, ?)`,
    ).run(caseId, wingerId!, timestamp, timestamp);

    const insertDoc = db.prepare(
      `INSERT INTO verification_documents (id, case_id, document_type, object_key, original_name, mime_type, size_bytes, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
    );
    for (const doc of input.documents) {
      insertDoc.run(newId(), caseId, doc.documentType, doc.objectKey, doc.originalName, doc.mimeType, doc.sizeBytes, timestamp);
    }
    return wingerId!;
  });
  const wingerId = result();

  logAudit(
    {
      actorId: actor.id,
      actorRole: "WINGER",
      action: "seller.application.submitted",
      entityType: "winger_profile",
      entityId: wingerId,
      metadata: { shopName, documents: input.documents.map((d) => d.documentType) },
    },
    db,
  );
  await notifySafely(
    {
      userId: actor.id,
      channel: "EMAIL",
      templateKey: "seller.application.received",
      subject: "We received your Winger application",
      body: "Your application is in the review queue. Uploading documents is not verification - a reviewer must approve your case.",
    },
    db,
  );
  return getSellerById(wingerId, db)!;
}

export interface SellerApplicationRow {
  caseId: string;
  wingerId: string;
  shopName: string;
  slug: string;
  region: string;
  district: string;
  applicantName: string;
  applicantEmail: string | null;
  status: VerificationStatus;
  submittedAt: string;
  reviewedAt: string | null;
  decisionReason: string | null;
  documentCount: number;
  pendingDocuments: number;
}

export function listApplications(
  options: { status?: VerificationStatus | "ALL"; limit?: number; offset?: number } = {},
  db: Db = getDb(),
): { rows: SellerApplicationRow[]; total: number } {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);
  const status = options.status && options.status !== "ALL" ? options.status : null;
  const where = status ? "WHERE vc.status = ?" : "";
  const params = status ? [status] : [];
  const rows = db
    .prepare(
      `SELECT vc.id AS case_id, vc.status, vc.submitted_at, vc.reviewed_at, vc.decision_reason,
              w.id AS winger_id, w.shop_name, w.slug, w.region, w.district,
              u.full_name AS applicant_name, u.email AS applicant_email,
              (SELECT COUNT(*) FROM verification_documents d WHERE d.case_id = vc.id) AS document_count,
              (SELECT COUNT(*) FROM verification_documents d WHERE d.case_id = vc.id AND d.status = 'PENDING') AS pending_documents
         FROM verification_cases vc
         JOIN winger_profiles w ON w.id = vc.winger_id
         JOIN users u ON u.id = w.user_id
         ${where}
        ORDER BY CASE vc.status WHEN 'PENDING' THEN 0 ELSE 1 END, vc.submitted_at ASC
        LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Record<string, unknown>[];
  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM verification_cases vc ${where}`).get(...params) as { c: number }
  ).c;
  return {
    rows: rows.map((r) => ({
      caseId: String(r.case_id),
      wingerId: String(r.winger_id),
      shopName: String(r.shop_name),
      slug: String(r.slug),
      region: String(r.region),
      district: String(r.district),
      applicantName: String(r.applicant_name),
      applicantEmail: (r.applicant_email as string | null) ?? null,
      status: r.status as VerificationStatus,
      submittedAt: String(r.submitted_at),
      reviewedAt: (r.reviewed_at as string | null) ?? null,
      decisionReason: (r.decision_reason as string | null) ?? null,
      documentCount: Number(r.document_count),
      pendingDocuments: Number(r.pending_documents),
    })),
    total,
  };
}

export interface ApplicationDetail {
  caseId: string;
  wingerId: string;
  status: VerificationStatus;
  submittedAt: string;
  reviewedAt: string | null;
  decisionReason: string | null;
  reviewerName: string | null;
  shopName: string;
  slug: string;
  region: string;
  district: string;
  description: string;
  applicantName: string;
  applicantEmail: string | null;
  applicantPhone: string | null;
  applicantId: string;
  documents: {
    id: string;
    documentType: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    status: string;
    objectKey: string;
    reviewedAt: string | null;
  }[];
  history: { status: string; submittedAt: string; reviewedAt: string | null; reason: string | null }[];
}

export function getApplicationDetail(caseId: string, db: Db = getDb()): ApplicationDetail | null {
  const row = db
    .prepare(
      `SELECT vc.*, w.shop_name, w.slug, w.region, w.district, w.description, w.user_id,
              u.full_name, u.email, u.phone,
              (SELECT full_name FROM users WHERE id = vc.reviewed_by) AS reviewer_name
         FROM verification_cases vc
         JOIN winger_profiles w ON w.id = vc.winger_id
         JOIN users u ON u.id = w.user_id
        WHERE vc.id = ?`,
    )
    .get(caseId) as Record<string, unknown> | undefined;
  if (!row) return null;
  const docs = db
    .prepare("SELECT * FROM verification_documents WHERE case_id = ? ORDER BY created_at")
    .all(caseId) as Record<string, unknown>[];
  const history = db
    .prepare(
      "SELECT status, submitted_at, reviewed_at, decision_reason FROM verification_cases WHERE winger_id = ? ORDER BY submitted_at DESC",
    )
    .all(String(row.winger_id)) as Record<string, unknown>[];
  return {
    caseId,
    wingerId: String(row.winger_id),
    status: row.status as VerificationStatus,
    submittedAt: String(row.submitted_at),
    reviewedAt: (row.reviewed_at as string | null) ?? null,
    decisionReason: (row.decision_reason as string | null) ?? null,
    reviewerName: (row.reviewer_name as string | null) ?? null,
    shopName: String(row.shop_name),
    slug: String(row.slug),
    region: String(row.region),
    district: String(row.district),
    description: String(row.description),
    applicantName: String(row.full_name),
    applicantEmail: (row.email as string | null) ?? null,
    applicantPhone: (row.phone as string | null) ?? null,
    applicantId: String(row.user_id),
    documents: docs.map((d) => ({
      id: String(d.id),
      documentType: String(d.document_type),
      originalName: String(d.original_name),
      mimeType: String(d.mime_type),
      sizeBytes: Number(d.size_bytes),
      status: String(d.status),
      objectKey: String(d.object_key),
      reviewedAt: (d.reviewed_at as string | null) ?? null,
    })),
    history: history.map((h) => ({
      status: String(h.status),
      submittedAt: String(h.submitted_at),
      reviewedAt: (h.reviewed_at as string | null) ?? null,
      reason: (h.decision_reason as string | null) ?? null,
    })),
  };
}

export type Decision = "APPROVED" | "REJECTED" | "CHANGES_REQUESTED";

/** Admin decision with reviewer, timestamp, reason and audit trail. */
export async function decideApplication(
  actor: Actor,
  input: { caseId: string; decision: Decision; reason: string; validityMonths?: number },
  db: Db = getDb(),
): Promise<void> {
  if (input.reason.trim().length < 10) {
    throw errors.validation("Record a reason of at least 10 characters.", { reason: "Explain the decision." });
  }
  const row = db
    .prepare(
      `SELECT vc.status, vc.winger_id, w.user_id FROM verification_cases vc
        JOIN winger_profiles w ON w.id = vc.winger_id WHERE vc.id = ?`,
    )
    .get(input.caseId) as { status: string; winger_id: string; user_id: string } | undefined;
  if (!row) throw errors.notFound("That application was not found.");
  if (row.status !== "PENDING") throw errors.conflict("This application has already been decided.");

  const timestamp = nowIso();
  const expiresAt =
    input.decision === "APPROVED" ? addDays(30 * (input.validityMonths ?? 12)) : null;

  db.transaction(() => {
    db.prepare(
      "UPDATE verification_cases SET status = ?, reviewed_by = ?, reviewed_at = ?, decision_reason = ?, expires_at = ? WHERE id = ?",
    ).run(input.decision, actor.id, timestamp, input.reason.trim(), expiresAt, input.caseId);
    db.prepare(
      "UPDATE verification_documents SET status = ?, reviewer_id = ?, reviewed_at = ? WHERE case_id = ?",
    ).run(
      input.decision === "APPROVED" ? "APPROVED" : input.decision === "REJECTED" ? "REJECTED" : "PENDING",
      actor.id,
      timestamp,
      input.caseId,
    );
    const profileStatus =
      input.decision === "APPROVED" ? "APPROVED" : input.decision === "REJECTED" ? "REJECTED" : "CHANGES_REQUESTED";
    db.prepare("UPDATE winger_profiles SET status = ?, updated_at = ? WHERE id = ?").run(
      profileStatus,
      timestamp,
      row.winger_id,
    );
  })();

  logAudit(
    {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: `seller.application.${input.decision.toLowerCase()}`,
      entityType: "verification_case",
      entityId: input.caseId,
      metadata: { reason: input.reason.trim(), expiresAt },
    },
    db,
  );
  await notifySafely(
    {
      userId: row.user_id,
      channel: "EMAIL",
      templateKey: `seller.application.${input.decision.toLowerCase()}`,
      subject:
        input.decision === "APPROVED"
          ? "Your Winger application is approved"
          : input.decision === "REJECTED"
            ? "Your Winger application was not approved"
            : "More information is needed for your Winger application",
      body: `Reviewer decision: ${input.decision}. Reason: ${input.reason.trim()}`,
    },
    db,
  );
}

export async function revokeVerification(
  actor: Actor,
  input: { wingerId: string; reason: string },
  db: Db = getDb(),
): Promise<void> {
  if (input.reason.trim().length < 10) throw errors.validation("Record a reason for the revocation.");
  const profile = getSellerById(input.wingerId, db);
  if (!profile) throw errors.notFound("That seller was not found.");
  db.transaction(() => {
    db.prepare(
      `UPDATE verification_cases SET status = 'REVOKED', decision_reason = ?, reviewed_by = ?, reviewed_at = ?
        WHERE winger_id = ? AND status = 'APPROVED'`,
    ).run(input.reason.trim(), actor.id, nowIso(), input.wingerId);
    db.prepare("UPDATE winger_profiles SET status = 'SUSPENDED', updated_at = ? WHERE id = ?").run(
      nowIso(),
      input.wingerId,
    );
    db.prepare("UPDATE products SET status = 'PAUSED', updated_at = ? WHERE winger_id = ? AND status = 'ACTIVE'").run(
      nowIso(),
      input.wingerId,
    );
  })();
  logAudit(
    {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "seller.verification.revoked",
      entityType: "winger_profile",
      entityId: input.wingerId,
      metadata: { reason: input.reason.trim(), shopName: profile.shopName },
    },
    db,
  );
}

export function sellerDocumentRequirements() {
  return {
    required: REQUIRED_DOCUMENTS,
    optional: ["BUSINESS_LICENCE", "TIN_CERTIFICATE", "UTILITY_BILL"] as const,
    acceptedMimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
    maxBytes: 5 * 1024 * 1024,
  };
}
