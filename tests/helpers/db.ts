import Database from "better-sqlite3";
import { closeDb, migrate, migrationsDir, useTestDatabase, type Db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { newId, nowIso } from "@/lib/db";

/** Fresh, fully migrated in-memory database bound to the module singleton. */
export function freshDb(): Db {
  closeDb();
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  migrate(db, migrationsDir());
  useTestDatabase(db);
  return db;
}

export interface TestUser {
  id: string;
  email: string;
  phone: string;
}

export function createUser(
  db: Db,
  options: {
    email?: string;
    name?: string;
    roles?: string[];
    password?: string;
    verified?: boolean;
  } = {},
): TestUser {
  const id = newId();
  const email = options.email ?? `user-${id.slice(0, 8)}@example.test`;
  const phone = `+2557${Math.floor(10_000_000 + Math.random() * 89_000_000)}`;
  const timestamp = nowIso();
  db.prepare(
    `INSERT INTO users (id, full_name, email, phone, password_hash, status, phone_verified_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
  ).run(
    id,
    options.name ?? "Test User",
    email,
    phone,
    hashPassword(options.password ?? "TestPassword!1"),
    options.verified === false ? null : timestamp,
    timestamp,
    timestamp,
  );
  for (const role of options.roles ?? ["CUSTOMER"]) {
    db.prepare("INSERT INTO user_roles (user_id, role, granted_at) VALUES (?, ?, ?)").run(id, role, timestamp);
  }
  return { id, email, phone };
}

export function createSeller(
  db: Db,
  options: {
    approved?: boolean;
    demo?: boolean;
    name?: string;
    region?: string;
    adminId?: string;
    emailOverride?: string;
  } = {},
): { userId: string; wingerId: string; shopName: string; email: string } {
  const user = createUser(db, {
    roles: ["CUSTOMER", "WINGER"],
    name: options.name ?? "Test Winger",
    email: options.emailOverride ?? undefined,
  });
  const wingerId = newId();
  const shopName = options.name ?? `Test Shop ${wingerId.slice(0, 5)}`;
  const timestamp = nowIso();
  db.prepare(
    `INSERT INTO winger_profiles (id, user_id, shop_name, slug, description, region, district, status, is_demo, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    wingerId,
    user.id,
    shopName,
    `shop-${wingerId.slice(0, 8)}`,
    "A test seller profile with enough description for validation.",
    options.region ?? "Arusha",
    "Arusha City",
    options.approved === false ? "PENDING" : "APPROVED",
    options.demo ? 1 : 0,
    timestamp,
    timestamp,
  );
  const caseId = newId();
  db.prepare(
    `INSERT INTO verification_cases (id, winger_id, status, submitted_at, reviewed_by, reviewed_at, decision_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    caseId,
    wingerId,
    options.approved === false ? "PENDING" : "APPROVED",
    timestamp,
    options.approved === false ? null : options.adminId ?? null,
    options.approved === false ? null : timestamp,
    options.approved === false ? null : "Test approval recorded by helper",
    timestamp,
  );
  return { userId: user.id, wingerId, shopName, email: user.email };
}

export function createCategory(db: Db, slug = "crafts-test"): string {
  const id = newId();
  db.prepare(
    "INSERT INTO categories (id, name, slug, description, is_active, sort_order) VALUES (?, ?, ?, '', 1, 0)",
  ).run(id, `Category ${slug}`, slug);
  return id;
}

export function createProduct(
  db: Db,
  options: {
    wingerId: string;
    categoryId: string;
    priceMinor?: number;
    quantity?: number;
    status?: string;
    isDemo?: boolean;
  },
): { id: string; slug: string } {
  const id = newId();
  const slug = `product-${id.slice(0, 8)}`;
  const timestamp = nowIso();
  db.prepare(
    `INSERT INTO products (id, winger_id, category_id, sku, slug, title, description, status, price_minor, currency, quantity, reserved_quantity, region, district, is_demo, created_at, updated_at, published_at)
     VALUES (?, ?, ?, ?, ?, 'Test product', 'A test product description long enough.', ?, ?, 'TZS', ?, 0, 'Arusha', 'Arusha City', ?, ?, ?, ?)`,
  ).run(
    id,
    options.wingerId,
    options.categoryId,
    `SKU-${id.slice(0, 6)}`,
    slug,
    options.status ?? "ACTIVE",
    options.priceMinor ?? 10_000_00,
    options.quantity ?? 1,
    options.isDemo ? 1 : 0,
    timestamp,
    timestamp,
    timestamp,
  );
  db.prepare(
    "INSERT INTO product_images (id, product_id, object_key, alt_text, sort_order, is_primary) VALUES (?, ?, ?, 'test', 0, 1)",
  ).run(newId(), id, `public/test/${id}.png`);
  return { id, slug };
}

export function createAddress(db: Db, userId: string): string {
  const id = newId();
  const timestamp = nowIso();
  db.prepare(
    `INSERT INTO addresses (id, user_id, label, recipient_name, phone, region, district, street, is_default, created_at, updated_at)
     VALUES (?, ?, 'Home', 'Test Buyer', '+255700000000', 'Dar es Salaam', 'Kinondoni', 'Test street 1', 1, ?, ?)`,
  ).run(id, userId, timestamp, timestamp);
  return id;
}

export function actorFor(db: Db, userId: string) {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as Record<string, unknown>;
  const roles = (db.prepare("SELECT role FROM user_roles WHERE user_id = ?").all(userId) as { role: string }[]).map(
    (r) => r.role,
  );
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    email: (row.email as string | null) ?? null,
    phone: (row.phone as string | null) ?? null,
    roles: roles as ("CUSTOMER" | "WINGER" | "ADMIN" | "SUPPORT" | "COURIER")[],
    status: "ACTIVE" as const,
    phoneVerified: Boolean(row.phone_verified_at),
    totpEnabled: Boolean(row.totp_enabled_at),
    sessionId: "test-session",
  };
}

export function addStock(db: Db, productId: string, quantity: number): void {
  db.prepare("UPDATE products SET quantity = ? WHERE id = ?").run(quantity, productId);
}

/**
 * An object key shaped like the ones saveObject returns for this user. Records
 * may only reference files their own account uploaded.
 */
export function ownedKey(userId: string, scope: "PUBLIC" | "PRIVATE", ext = "png"): string {
  return `${scope === "PUBLIC" ? "public" : "private"}/${userId}/${newId()}.${ext}`;
}
