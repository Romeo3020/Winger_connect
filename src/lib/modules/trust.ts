import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { assertOwnedObjectKey } from "@/lib/providers/storage";
import { errors } from "@/lib/errors";
import type { Actor } from "@/lib/auth/session";
import { hasRole } from "@/lib/auth/guards";
import { logAudit } from "@/lib/audit";
import { notifySafely } from "@/lib/providers/notifications";
import { getSellerById, getSellerByUserId } from "@/lib/modules/sellers";

export type CertificateStatus = "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "EXPIRED";

export interface PendingCertificateRow {
  id: string;
  productId: string;
  productTitle: string;
  productSlug: string;
  sellerName: string;
  wingerId: string;
  certificateNo: string;
  issuer: string;
  issuedAt: string | null;
  expiresAt: string | null;
  status: CertificateStatus;
  objectKey: string;
  createdAt: string;
  reviewedAt: string | null;
  decisionReason: string | null;
}

export function listCertificates(
  options: { status?: CertificateStatus | "ALL"; wingerId?: string; limit?: number } = {},
  db: Db = getDb(),
): PendingCertificateRow[] {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (options.status && options.status !== "ALL") {
    clauses.push("ac.status = ?");
    params.push(options.status);
  }
  if (options.wingerId) {
    clauses.push("p.winger_id = ?");
    params.push(options.wingerId);
  }
  const rows = db
    .prepare(
      `SELECT ac.*, p.title AS product_title, p.slug AS product_slug, p.winger_id, w.shop_name
         FROM authenticity_certificates ac
         JOIN products p ON p.id = ac.product_id
         JOIN winger_profiles w ON w.id = p.winger_id
        ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
        ORDER BY CASE ac.status WHEN 'PENDING_REVIEW' THEN 0 ELSE 1 END, ac.created_at DESC
        LIMIT ?`,
    )
    .all(...params, Math.min(options.limit ?? 50, 200)) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    productId: String(row.product_id),
    productTitle: String(row.product_title),
    productSlug: String(row.product_slug),
    sellerName: String(row.shop_name),
    wingerId: String(row.winger_id),
    certificateNo: String(row.certificate_no),
    issuer: String(row.issuer),
    issuedAt: (row.issued_at as string | null) ?? null,
    expiresAt: (row.expires_at as string | null) ?? null,
    status: row.status as CertificateStatus,
    objectKey: String(row.object_key),
    createdAt: String(row.created_at),
    reviewedAt: (row.reviewed_at as string | null) ?? null,
    decisionReason: (row.decision_reason as string | null) ?? null,
  }));
}

/**
 * Uploading a certificate creates a PENDING_REVIEW record. It never marks the
 * product as authenticated: only an explicit moderator decision can do that.
 */
export async function createCertificate(
  actor: Actor,
  input: {
    productId: string;
    certificateNo: string;
    issuer: string;
    issuedAt?: string | null;
    expiresAt?: string | null;
    objectKey: string;
  },
  db: Db = getDb(),
): Promise<{ id: string; status: CertificateStatus }> {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller) throw errors.forbidden("Submit a Winger application first.");
  const product = db
    .prepare("SELECT id FROM products WHERE id = ? AND winger_id = ?")
    .get(input.productId, seller.id) as { id: string } | undefined;
  if (!product) throw errors.notFound("That listing was not found under your shop.");
  if (!input.certificateNo.trim() || !input.issuer.trim()) {
    throw errors.validation("Enter the certificate number and issuer.");
  }
  assertOwnedObjectKey(input.objectKey, actor.id, "PRIVATE");
  const duplicate = db
    .prepare("SELECT 1 FROM authenticity_certificates WHERE product_id = ? AND certificate_no = ?")
    .get(input.productId, input.certificateNo.trim());
  if (duplicate) throw errors.conflict("That certificate number is already recorded for this listing.");

  const id = newId();
  db.prepare(
    `INSERT INTO authenticity_certificates (id, product_id, object_key, certificate_no, issuer, issued_at, expires_at, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_REVIEW', ?)`,
  ).run(
    id,
    input.productId,
    input.objectKey,
    input.certificateNo.trim(),
    input.issuer.trim(),
    input.issuedAt ?? null,
    input.expiresAt ?? null,
    nowIso(),
  );
  logAudit(
    {
      actorId: actor.id,
      actorRole: "WINGER",
      action: "certificate.uploaded",
      entityType: "authenticity_certificate",
      entityId: id,
      metadata: { productId: input.productId, certificateNo: input.certificateNo.trim() },
    },
    db,
  );
  return { id, status: "PENDING_REVIEW" };
}

export async function decideCertificate(
  actor: Actor,
  input: {
    certificateId: string;
    decision: "APPROVED" | "REJECTED" | "EXPIRED";
    reason: string;
  },
  db: Db = getDb(),
): Promise<void> {
  if (input.reason.trim().length < 10) {
    throw errors.validation("Record a review note of at least 10 characters.", {
      reason: "Explain the decision.",
    });
  }
  const row = db
    .prepare(
      `SELECT ac.*, p.winger_id, w.user_id AS seller_user_id, p.title
         FROM authenticity_certificates ac
         JOIN products p ON p.id = ac.product_id
         JOIN winger_profiles w ON w.id = p.winger_id
        WHERE ac.id = ?`,
    )
    .get(input.certificateId) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound("That certificate was not found.");
  if (!["PENDING_REVIEW", "APPROVED"].includes(String(row.status))) {
    throw errors.conflict("This certificate has already been closed.");
  }

  db.prepare(
    "UPDATE authenticity_certificates SET status = ?, reviewed_by = ?, reviewed_at = ?, decision_reason = ? WHERE id = ?",
  ).run(input.decision, actor.id, nowIso(), input.reason.trim(), input.certificateId);

  logAudit(
    {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: `certificate.${input.decision.toLowerCase()}`,
      entityType: "authenticity_certificate",
      entityId: input.certificateId,
      metadata: { productId: row.product_id, reason: input.reason.trim() },
    },
    db,
  );
  await notifySafely(
    {
      userId: String(row.seller_user_id),
      channel: "EMAIL",
      templateKey: `certificate.${input.decision.toLowerCase()}`,
      subject: `Certificate review for "${String(row.title)}"`,
      body: `Reviewer decision: ${input.decision}. Note: ${input.reason.trim()}`,
    },
    db,
  );
}

export interface ReviewInput {
  orderItemId: string;
  rating: number;
  title?: string;
  comment?: string;
}

/**
 * Reviews are only accepted for an item the customer actually received, which
 * is checked via the order item join, never a client flag.
 */
export async function createReview(actor: Actor, input: ReviewInput, db: Db = getDb()): Promise<{ id: string }> {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw errors.validation("Choose a rating from 1 to 5.");
  }
  if ((input.comment?.length ?? 0) > 1000) {
    throw errors.validation("Keep your review under 1000 characters.");
  }
  const item = db
    .prepare(
      `SELECT oi.id, oi.product_id, oi.winger_id, so.order_id, o.customer_id, o.status AS order_status,
              d.status AS delivery_status, w.user_id AS seller_user_id, oi.product_title
         FROM order_items oi
         JOIN seller_orders so ON so.id = oi.seller_order_id
         JOIN orders o ON o.id = so.order_id
         JOIN winger_profiles w ON w.id = oi.winger_id
         LEFT JOIN deliveries d ON d.seller_order_id = so.id
        WHERE oi.id = ?`,
    )
    .get(input.orderItemId) as Record<string, unknown> | undefined;
  if (!item) throw errors.notFound("That purchased item was not found.");
  if (String(item.customer_id) !== actor.id) throw errors.forbidden();
  const delivered =
    item.delivery_status === "DELIVERED" ||
    item.delivery_status === "NOT_REQUIRED" ||
    ["DELIVERED", "COMPLETED"].includes(String(item.order_status));
  if (!delivered) {
    throw errors.invalidState("You can review this item after it has been delivered.");
  }
  const existing = db.prepare("SELECT id FROM reviews WHERE order_item_id = ?").get(input.orderItemId);
  if (existing) throw errors.conflict("You have already reviewed this item.");

  const id = newId();
  db.prepare(
    `INSERT INTO reviews (id, order_item_id, product_id, customer_id, rating, title, comment, moderation_status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'PUBLISHED', ?)`,
  ).run(
    id,
    input.orderItemId,
    String(item.product_id),
    actor.id,
    input.rating,
    input.title?.trim() || null,
    input.comment?.trim() || null,
    nowIso(),
  );
  logAudit(
    {
      actorId: actor.id,
      actorRole: "CUSTOMER",
      action: "review.created",
      entityType: "review",
      entityId: id,
      metadata: { orderItemId: input.orderItemId, rating: input.rating },
    },
    db,
  );
  await notifySafely(
    {
      userId: String(item.seller_user_id),
      channel: "IN_APP",
      templateKey: "review.created",
      subject: `New review for "${String(item.product_title)}"`,
      body: `A verified buyer left a ${input.rating}-star review.`,
    },
    db,
  );
  return { id };
}

export function moderateReview(actor: Actor, reviewId: string, hidden: boolean, db: Db = getDb()): void {
  if (!hasRole(actor, "ADMIN", "SUPPORT")) throw errors.forbidden();
  const result = db
    .prepare("UPDATE reviews SET moderation_status = ? WHERE id = ?")
    .run(hidden ? "HIDDEN" : "PUBLISHED", reviewId);
  if (result.changes === 0) throw errors.notFound("That review was not found.");
  logAudit(
    {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: hidden ? "review.hidden" : "review.restored",
      entityType: "review",
      entityId: reviewId,
    },
    db,
  );
}

export function publicSellerTrust(shopSlug: string, db: Db = getDb()) {
  const row = db.prepare("SELECT id FROM winger_profiles WHERE slug = ?").get(shopSlug) as
    | { id: string }
    | undefined;
  if (!row) return null;
  const seller = getSellerById(row.id, db);
  if (!seller) return null;
  return seller;
}
