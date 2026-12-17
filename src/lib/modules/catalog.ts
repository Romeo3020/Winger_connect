import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { assertOwnedObjectKey } from "@/lib/providers/storage";
import { errors } from "@/lib/errors";
import type { Actor } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { getSellerByUserId, isSellerApproved, publicVerification, slugify } from "@/lib/modules/sellers";

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  productCount: number;
}

export function listCategories(db: Db = getDb(), activeOnly = true): Category[] {
  const rows = db
    .prepare(
      `SELECT c.id, c.name, c.slug, c.description,
              (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'ACTIVE') AS product_count
         FROM categories c
        ${activeOnly ? "WHERE c.is_active = 1" : ""}
        ORDER BY c.sort_order, c.name`,
    )
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    slug: String(r.slug),
    description: String(r.description),
    productCount: Number(r.product_count),
  }));
}

export interface ProductCard {
  id: string;
  slug: string;
  title: string;
  priceMinor: number;
  currency: string;
  region: string;
  district: string;
  available: number;
  status: string;
  imageUrl: string | null;
  isDemo: boolean;
  categoryName: string;
  categorySlug: string;
  sellerName: string;
  sellerSlug: string;
  sellerVerified: boolean;
  ratingAverage: number | null;
  ratingCount: number;
  certificateState: "APPROVED" | "PENDING_REVIEW" | "NONE";
}

const PRODUCT_CARD_SELECT = `
  SELECT p.id, p.slug, p.title, p.description, p.sku, p.category_id, p.winger_id,
         p.price_minor, p.currency, p.region, p.district,
         p.quantity, p.reserved_quantity, p.status, p.is_demo, p.published_at,
         c.name AS category_name, c.slug AS category_slug,
         w.shop_name AS seller_name, w.slug AS seller_slug, w.is_demo AS seller_demo,
         (SELECT object_key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.is_primary DESC LIMIT 1) AS image_key,
         (SELECT AVG(rating) FROM reviews r WHERE r.product_id = p.id AND r.moderation_status = 'PUBLISHED') AS rating_avg,
         (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND r.moderation_status = 'PUBLISHED') AS rating_count,
         (SELECT COUNT(*) FROM authenticity_certificates ac WHERE ac.product_id = p.id AND ac.status = 'APPROVED') AS approved_certs,
         (SELECT COUNT(*) FROM authenticity_certificates ac WHERE ac.product_id = p.id AND ac.status = 'PENDING_REVIEW') AS pending_certs,
         (vc.status = 'APPROVED' AND w.status = 'APPROVED' AND w.is_demo = 0) AS seller_verified
    FROM products p
    JOIN categories c ON c.id = p.category_id
    JOIN winger_profiles w ON w.id = p.winger_id
    LEFT JOIN verification_cases vc ON vc.id = (
      SELECT id FROM verification_cases x WHERE x.winger_id = w.id ORDER BY submitted_at DESC LIMIT 1
    )
`;

function mapCard(row: Record<string, unknown>): ProductCard {
  const approved = Number(row.approved_certs ?? 0);
  const pending = Number(row.pending_certs ?? 0);
  return {
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    priceMinor: Number(row.price_minor),
    currency: String(row.currency),
    region: String(row.region),
    district: String(row.district),
    available: Math.max(0, Number(row.quantity) - Number(row.reserved_quantity)),
    status: String(row.status),
    imageUrl: row.image_key ? `/api/v1/files?key=${encodeURIComponent(String(row.image_key))}` : null,
    isDemo: Boolean(row.is_demo) || Boolean(row.seller_demo),
    categoryName: String(row.category_name),
    categorySlug: String(row.category_slug),
    sellerName: String(row.seller_name),
    sellerSlug: String(row.seller_slug),
    sellerVerified: Boolean(row.seller_verified),
    ratingAverage: row.rating_avg === null ? null : Math.round(Number(row.rating_avg) * 10) / 10,
    ratingCount: Number(row.rating_count),
    certificateState: approved > 0 ? "APPROVED" : pending > 0 ? "PENDING_REVIEW" : "NONE",
  };
}

export interface SearchParams {
  q?: string;
  category?: string;
  minPriceMinor?: number;
  maxPriceMinor?: number;
  region?: string;
  verifiedOnly?: boolean;
  sort?: "newest" | "price_asc" | "price_desc" | "rating";
  page?: number;
  pageSize?: number;
}

/** Only ACTIVE listings from non-suspended sellers are ever publicly searchable. */
export function searchProducts(
  params: SearchParams = {},
  db: Db = getDb(),
): { items: ProductCard[]; total: number; page: number; pageSize: number; pages: number } {
  const pageSize = Math.min(Math.max(params.pageSize ?? 12, 1), 48);
  const page = Math.max(params.page ?? 1, 1);
  const clauses: string[] = ["p.status = 'ACTIVE'", "w.status = 'APPROVED'"];
  const values: unknown[] = [];

  if (params.q) {
    clauses.push("(lower(p.title) LIKE ? OR lower(p.description) LIKE ? OR lower(w.shop_name) LIKE ?)");
    const term = `%${params.q.trim().toLowerCase()}%`;
    values.push(term, term, term);
  }
  if (params.category) {
    clauses.push("c.slug = ?");
    values.push(params.category);
  }
  if (typeof params.minPriceMinor === "number") {
    clauses.push("p.price_minor >= ?");
    values.push(params.minPriceMinor);
  }
  if (typeof params.maxPriceMinor === "number") {
    clauses.push("p.price_minor <= ?");
    values.push(params.maxPriceMinor);
  }
  if (params.region) {
    clauses.push("p.region = ?");
    values.push(params.region);
  }
  if (params.verifiedOnly) {
    clauses.push("EXISTS (SELECT 1 FROM verification_cases v WHERE v.winger_id = w.id AND v.status = 'APPROVED')");
    clauses.push("w.is_demo = 0");
  }

  const where = `WHERE ${clauses.join(" AND ")}`;
  // Ordering happens on the projected subquery, which also keeps the column
  // names identical for the PostgreSQL port.
  const order =
    params.sort === "price_asc"
      ? "ORDER BY price_minor ASC"
      : params.sort === "price_desc"
        ? "ORDER BY price_minor DESC"
        : params.sort === "rating"
          ? "ORDER BY rating_avg DESC NULLS LAST, published_at DESC"
          : "ORDER BY published_at DESC";

  const rows = db
    .prepare(
      `SELECT * FROM (${PRODUCT_CARD_SELECT} ${where}) sub ${order} LIMIT ? OFFSET ?`,
    )
    .all(...values, pageSize, (page - 1) * pageSize) as Record<string, unknown>[];
  const total = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM products p
           JOIN categories c ON c.id = p.category_id
           JOIN winger_profiles w ON w.id = p.winger_id ${where}`,
      )
      .get(...values) as { c: number }
  ).c;
  return {
    items: rows.map(mapCard),
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export function listFeaturedProducts(limit = 8, db: Db = getDb()): ProductCard[] {
  return searchProducts({ pageSize: limit, sort: "newest" }, db).items;
}

export function listProductsBySeller(
  wingerId: string,
  options: { includeInactive?: boolean } = {},
  db: Db = getDb(),
): ProductCard[] {
  const rows = db
    .prepare(
      `${PRODUCT_CARD_SELECT} WHERE p.winger_id = ? ${
        options.includeInactive
          ? ""
          : "AND p.status = 'ACTIVE' AND w.status = 'APPROVED'"
      } ORDER BY p.created_at DESC`,
    )
    .all(wingerId) as Record<string, unknown>[];
  return rows.map(mapCard);
}

export interface ProductDetail extends ProductCard {
  description: string;
  sku: string;
  seller: {
    id: string;
    shopName: string;
    slug: string;
    region: string;
    district: string;
    description: string;
    craftFocus: string | null;
    verifiedState: string;
    verifiedLabel: string;
    memberSince: string;
    isDemo: boolean;
  };
  images: { objectKey: string; altText: string; url: string }[];
  certificates: {
    id: string;
    certificateNo: string;
    issuer: string;
    issuedAt: string | null;
    status: string;
    scope: string;
    url: string | null;
  }[];
  reviews: {
    id: string;
    rating: number;
    title: string | null;
    comment: string | null;
    customerName: string;
    createdAt: string;
  }[];
  categoryId: string;
  wingerId: string;
  quantity: number;
}

export function getProductBySlug(slug: string, db: Db = getDb()): ProductDetail | null {
  const row = db.prepare(`${PRODUCT_CARD_SELECT} WHERE p.slug = ?`).get(slug) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return hydrateDetail(row, db);
}

export function getProductById(productId: string, db: Db = getDb()): ProductDetail | null {
  const row = db.prepare(`${PRODUCT_CARD_SELECT} WHERE p.id = ?`).get(productId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return hydrateDetail(row, db);
}

function hydrateDetail(row: Record<string, unknown>, db: Db): ProductDetail {
  const card = mapCard(row);
  const sellerRow = db
    .prepare("SELECT * FROM winger_profiles WHERE slug = ?")
    .get(String(row.seller_slug)) as Record<string, unknown>;
  const seller = {
    id: String(sellerRow.id),
    shopName: String(sellerRow.shop_name),
    slug: String(sellerRow.slug),
    region: String(sellerRow.region),
    district: String(sellerRow.district),
    description: String(sellerRow.description),
    craftFocus: (sellerRow.craft_focus as string | null) ?? null,
    memberSince: String(sellerRow.created_at),
    isDemo: Boolean(sellerRow.is_demo),
    ...(() => {
      const badge = card.sellerVerified
        ? { state: "VERIFIED", label: "Verified Winger" }
        : { state: "UNVERIFIED", label: card.isDemo ? "Demo seller data" : "Verification in review" };
      return { verifiedState: badge.state, verifiedLabel: badge.label };
    })(),
  };
  const images = db
    .prepare("SELECT object_key, alt_text FROM product_images WHERE product_id = ? ORDER BY sort_order, is_primary DESC")
    .all(card.id) as { object_key: string; alt_text: string }[];
  const certificates = db
    .prepare(
      "SELECT * FROM authenticity_certificates WHERE product_id = ? AND status <> 'REJECTED' ORDER BY created_at DESC",
    )
    .all(card.id) as Record<string, unknown>[];
  const reviews = db
    .prepare(
      `SELECT r.*, u.full_name FROM reviews r JOIN users u ON u.id = r.customer_id
        WHERE r.product_id = ? AND r.moderation_status = 'PUBLISHED' ORDER BY r.created_at DESC LIMIT 20`,
    )
    .all(card.id) as Record<string, unknown>[];

  return {
    ...card,
    description: String(row.description ?? ""),
    sku: String(row.sku),
    quantity: Number(row.quantity),
    categoryId: String(row.category_id),
    wingerId: String(row.winger_id),
    seller,
    images: images.map((i) => ({
      objectKey: i.object_key,
      altText: i.alt_text,
      url: `/api/v1/files?key=${encodeURIComponent(i.object_key)}`,
    })),
    certificates: certificates.map((c) => ({
      id: String(c.id),
      certificateNo: String(c.certificate_no),
      issuer: String(c.issuer),
      issuedAt: (c.issued_at as string | null) ?? null,
      status: String(c.status),
      scope:
        c.status === "APPROVED"
          ? "Document reviewed by a moderator for the fields recorded here. This is not an independent gemological assessment."
          : "Uploaded by the seller. Not yet reviewed - do not treat as verified authenticity.",
      url: null,
    })),
    reviews: reviews.map((r) => ({
      id: String(r.id),
      rating: Number(r.rating),
      title: (r.title as string | null) ?? null,
      comment: (r.comment as string | null) ?? null,
      customerName: String(r.full_name).split(" ")[0],
      createdAt: String(r.created_at),
    })),
  };
}

/** Seller-scoped product record including drafts, with ownership enforced. */
export function getSellerProduct(actor: Actor, productId: string, db: Db = getDb()) {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller) throw errors.forbidden("Submit a Winger application first.");
  const row = db
    .prepare(
      `SELECT p.*, c.name AS category_name,
              (SELECT object_key FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order LIMIT 1) AS primary_image
         FROM products p JOIN categories c ON c.id = p.category_id
        WHERE p.id = ? AND p.winger_id = ?`,
    )
    .get(productId, seller.id) as Record<string, unknown> | undefined;
  if (!row) throw errors.notFound("That listing was not found.");
  const images = db
    .prepare("SELECT id, object_key, alt_text, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order")
    .all(productId) as Record<string, unknown>[];
  const certificates = db
    .prepare("SELECT * FROM authenticity_certificates WHERE product_id = ? ORDER BY created_at DESC")
    .all(productId) as Record<string, unknown>[];
  const movements = db
    .prepare(
      `SELECT m.*, u.full_name AS actor_name FROM inventory_movements m
         LEFT JOIN users u ON u.id = m.actor_id
        WHERE m.product_id = ? ORDER BY m.created_at DESC LIMIT 20`,
    )
    .all(productId) as Record<string, unknown>[];
  return {
    id: String(row.id),
    title: String(row.title),
    slug: String(row.slug),
    description: String(row.description),
    sku: String(row.sku),
    categoryId: String(row.category_id),
    categoryName: String(row.category_name),
    status: String(row.status),
    priceMinor: Number(row.price_minor),
    currency: String(row.currency),
    quantity: Number(row.quantity),
    reserved: Number(row.reserved_quantity),
    region: String(row.region),
    district: String(row.district),
    images: images.map((i) => ({
      id: String(i.id),
      objectKey: String(i.object_key),
      altText: String(i.alt_text),
      url: `/api/v1/files?key=${encodeURIComponent(String(i.object_key))}`,
    })),
    certificates: certificates.map((c) => ({
      id: String(c.id),
      certificateNo: String(c.certificate_no),
      issuer: String(c.issuer),
      status: String(c.status),
      issuedAt: (c.issued_at as string | null) ?? null,
      decisionReason: (c.decision_reason as string | null) ?? null,
      objectKey: String(c.object_key),
    })),
    movements: movements.map((m) => ({
      id: String(m.id),
      delta: Number(m.delta),
      balanceAfter: Number(m.balance_after),
      reason: String(m.reason),
      actorName: (m.actor_name as string | null) ?? "System",
      note: (m.note as string | null) ?? null,
      createdAt: String(m.created_at),
    })),
    seller,
  };
}

export interface ProductInput {
  title: string;
  description: string;
  categoryId: string;
  sku: string;
  priceMinor: number;
  quantity: number;
  region: string;
  district: string;
  images?: { objectKey: string; altText?: string }[];
}

function validateProductInput(input: ProductInput): void {
  if (input.title.trim().length < 4) throw errors.validation("Enter a product title.", { title: "Required" });
  if (input.description.trim().length < 30) {
    throw errors.validation("Describe the product in at least 30 characters.", { description: "Too short" });
  }
  if (!Number.isInteger(input.priceMinor) || input.priceMinor <= 0) {
    throw errors.validation("Enter a valid price.", { price: "Price must be greater than zero." });
  }
  if (input.priceMinor > 2_000_000_000) {
    throw errors.validation("Price is too large.", { price: "Check the price." });
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 0) {
    throw errors.validation("Enter a valid quantity.", { quantity: "Quantity must be 0 or more." });
  }
  if (!input.sku.trim()) throw errors.validation("Enter a SKU.", { sku: "Required" });
  if (!input.region.trim() || !input.district.trim()) {
    throw errors.validation("Set the product location.");
  }
  if ((input.images?.length ?? 0) > 6) throw errors.validation("Up to 6 images are allowed.");
}

function uniqueProductSlug(title: string, db: Db): string {
  const root = slugify(title) || "listing";
  let candidate = root;
  let suffix = 1;
  while (db.prepare("SELECT 1 FROM products WHERE slug = ?").get(candidate)) {
    candidate = `${root}-${suffix++}`;
  }
  return candidate;
}

export function createProduct(
  actor: Actor,
  input: ProductInput,
  db: Db = getDb(),
): { id: string; slug: string } {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller) throw errors.forbidden("Submit a Winger application before listing products.");
  if (!isSellerApproved(seller)) {
    throw errors.forbidden(
      "Only approved Wingers can publish listings. Complete verification first (OPEN_DECISIONS D-09).",
    );
  }
  validateProductInput(input);
  for (const image of input.images ?? []) assertOwnedObjectKey(image.objectKey, actor.id, "PUBLIC");
  const category = db.prepare("SELECT id FROM categories WHERE id = ? AND is_active = 1").get(input.categoryId);
  if (!category) throw errors.validation("Choose a valid category.", { categoryId: "Unknown category" });
  const skuTaken = db.prepare("SELECT 1 FROM products WHERE winger_id = ? AND sku = ?").get(seller.id, input.sku.trim());
  if (skuTaken) throw errors.conflict("You already use that SKU.");

  const id = newId();
  const slug = uniqueProductSlug(input.title, db);
  const timestamp = nowIso();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO products (id, winger_id, category_id, sku, slug, title, description, status, price_minor, currency, quantity, reserved_quantity, region, district, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, 'TZS', ?, 0, ?, ?, 0, ?, ?)`,
    ).run(
      id,
      seller.id,
      input.categoryId,
      input.sku.trim(),
      slug,
      input.title.trim(),
      input.description.trim(),
      input.priceMinor,
      Object.prototype.hasOwnProperty.call(input, "quantity") ? input.quantity : 0,
      input.region.trim(),
      input.district.trim(),
      timestamp,
      timestamp,
    );
    const insertImage = db.prepare(
      "INSERT INTO product_images (id, product_id, object_key, alt_text, sort_order, is_primary) VALUES (?, ?, ?, ?, ?, ?)",
    );
    (input.images ?? []).forEach((image, index) => {
      insertImage.run(newId(), id, image.objectKey, image.altText ?? input.title.trim(), index, index === 0 ? 1 : 0);
    });
    if (input.quantity > 0) {
      db.prepare(
        `INSERT INTO inventory_movements (id, product_id, delta, balance_after, reason, actor_id, note, created_at)
         VALUES (?, ?, ?, ?, 'INITIAL_STOCK', ?, ?, ?)`,
      ).run(newId(), id, input.quantity, input.quantity, actor.id, "Initial listing stock", timestamp);
    }
  })();
  logAudit(
    { actorId: actor.id, actorRole: "WINGER", action: "product.created", entityType: "product", entityId: id, metadata: { title: input.title } },
    db,
  );
  return { id, slug };
}

export function updateProduct(
  actor: Actor,
  productId: string,
  input: Partial<ProductInput>,
  db: Db = getDb(),
): void {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller) throw errors.forbidden();
  const current = db.prepare("SELECT * FROM products WHERE id = ? AND winger_id = ?").get(productId, seller.id) as
    | Record<string, unknown>
    | undefined;
  if (!current) throw errors.notFound("That listing was not found and belongs to no other seller.");

  const merged: ProductInput = {
    title: input.title ?? String(current.title),
    description: input.description ?? String(current.description),
    categoryId: input.categoryId ?? String(current.category_id),
    sku: input.sku ?? String(current.sku),
    priceMinor: input.priceMinor ?? Number(current.price_minor),
    quantity: Number(current.quantity),
    region: input.region ?? String(current.region),
    district: input.district ?? String(current.district),
    images: input.images,
  };
  validateProductInput(merged);
  if (input.images) {
    // Images already on this listing may stay; any new key must be the seller's own upload.
    const existing = new Set(
      (db.prepare("SELECT object_key FROM product_images WHERE product_id = ?").all(productId) as { object_key: string }[]).map(
        (row) => row.object_key,
      ),
    );
    for (const image of input.images) {
      if (!existing.has(image.objectKey)) assertOwnedObjectKey(image.objectKey, actor.id, "PUBLIC");
    }
  }

  const timestamp = nowIso();
  db.transaction(() => {
    db.prepare(
      `UPDATE products SET title = ?, description = ?, category_id = ?, sku = ?, price_minor = ?, region = ?, district = ?, updated_at = ?
        WHERE id = ?`,
    ).run(
      merged.title.trim(),
      merged.description.trim(),
      merged.categoryId,
      merged.sku.trim(),
      merged.priceMinor,
      merged.region.trim(),
      merged.district.trim(),
      timestamp,
      productId,
    );
    if (input.images) {
      db.prepare("DELETE FROM product_images WHERE product_id = ?").run(productId);
      const insertImage = db.prepare(
        "INSERT INTO product_images (id, product_id, object_key, alt_text, sort_order, is_primary) VALUES (?, ?, ?, ?, ?, ?)",
      );
      input.images.forEach((image, index) => {
        insertImage.run(newId(), productId, image.objectKey, image.altText ?? merged.title, index, index === 0 ? 1 : 0);
      });
    }
  })();
  logAudit(
    { actorId: actor.id, actorRole: "WINGER", action: "product.updated", entityType: "product", entityId: productId },
    db,
  );
}

export function setProductStatus(
  actor: Actor,
  productId: string,
  status: "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED",
  db: Db = getDb(),
): void {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller) throw errors.forbidden();
  const current = db
    .prepare("SELECT quantity, reserved_quantity FROM products WHERE id = ? AND winger_id = ?")
    .get(productId, seller.id) as { quantity: number; reserved_quantity: number } | undefined;
  if (!current) throw errors.notFound("That listing was not found.");
  if (status === "ACTIVE") {
    if (!isSellerApproved(seller)) throw errors.forbidden("Verification must be approved before publishing.");
    if (current.quantity - current.reserved_quantity <= 0) {
      throw errors.invalidState("Add stock before publishing this listing.");
    }
    const imageCount = (
      db.prepare("SELECT COUNT(*) AS c FROM product_images WHERE product_id = ?").get(productId) as { c: number }
    ).c;
    if (imageCount === 0) throw errors.invalidState("Add at least one product image before publishing.");
  }
  db.prepare(
    "UPDATE products SET status = ?, updated_at = ?, published_at = COALESCE(published_at, ?) WHERE id = ? AND winger_id = ?",
  ).run(status, nowIso(), status === "ACTIVE" ? nowIso() : null, productId, seller.id);
  logAudit(
    {
      actorId: actor.id,
      actorRole: "WINGER",
      action: `product.${status.toLowerCase()}`,
      entityType: "product",
      entityId: productId,
    },
    db,
  );
}

/** Stock adjust with an immutable movement record. Never allows negative stock. */
export function adjustInventory(
  actor: Actor,
  input: { productId: string; mode: "SET" | "DELTA"; value: number; note?: string; reason?: string },
  db: Db = getDb(),
): { quantity: number } {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller) throw errors.forbidden();
  return db
    .transaction(() => {
      const row = db
        .prepare("SELECT quantity, reserved_quantity FROM products WHERE id = ? AND winger_id = ?")
        .get(input.productId, seller.id) as { quantity: number; reserved_quantity: number } | undefined;
      if (!row) throw errors.notFound("That listing was not found.");
      const next = input.mode === "SET" ? input.value : row.quantity + input.value;
      if (!Number.isInteger(next) || next < 0) {
        throw errors.validation("Stock cannot be negative.", { quantity: "Enter a whole number of 0 or more." });
      }
      if (next < row.reserved_quantity) {
        throw errors.invalidState(
          `Cannot set stock below ${row.reserved_quantity} units that are reserved by pending orders.`,
        );
      }
      db.prepare("UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?").run(next, nowIso(), input.productId);
      db.prepare(
        `INSERT INTO inventory_movements (id, product_id, delta, balance_after, reason, actor_id, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        newId(),
        input.productId,
        next - row.quantity,
        next,
        input.reason ?? (input.mode === "SET" ? "SELLER_CORRECTION" : "SELLER_RESTOCK"),
        actor.id,
        input.note ?? null,
        nowIso(),
      );
      logAudit(
        {
          actorId: actor.id,
          actorRole: "WINGER",
          action: "inventory.adjusted",
          entityType: "product",
          entityId: input.productId,
          metadata: { from: row.quantity, to: next },
        },
        db,
      );
      return { quantity: next };
    })();
}

export function listRegions(db: Db = getDb()): string[] {
  return (db.prepare("SELECT DISTINCT region FROM products WHERE status = 'ACTIVE' ORDER BY region").all() as {
    region: string;
  }[]).map((r) => r.region);
}
