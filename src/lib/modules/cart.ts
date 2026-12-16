import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { errors } from "@/lib/errors";
import type { Actor } from "@/lib/auth/session";
import { getNumberSetting, getBooleanSetting } from "@/lib/settings";

export interface CartLine {
  id: string;
  productId: string;
  slug: string;
  title: string;
  unitPriceMinor: number;
  quantity: number;
  lineTotalMinor: number;
  available: number;
  imageUrl: string | null;
  sellerId: string;
  sellerName: string;
  status: string;
  isDemo: boolean;
  issue: string | null;
}

export interface CartView {
  id: string;
  items: CartLine[];
  sellerCount: number;
  subtotalMinor: number;
  deliveryEstimateMinor: number;
  grandTotalEstimateMinor: number;
  itemCount: number;
}

function getOrCreateCart(userId: string, db: Db): string {
  const existing = db.prepare("SELECT id FROM carts WHERE user_id = ?").get(userId) as { id: string } | undefined;
  if (existing) return existing.id;
  const id = newId();
  db.prepare("INSERT INTO carts (id, user_id, created_at, updated_at) VALUES (?, ?, ?, ?)").run(
    id,
    userId,
    nowIso(),
    nowIso(),
  );
  return id;
}

export function getCart(userId: string, db: Db = getDb()): CartView {
  const cartId = getOrCreateCart(userId, db);
  const rows = db
    .prepare(
      `SELECT ci.id, ci.quantity, p.id AS product_id, p.slug, p.title, p.price_minor, p.status,
              p.quantity AS stock, p.reserved_quantity, w.id AS seller_id, w.shop_name, w.is_demo,
              (SELECT object_key FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order LIMIT 1) AS image_key
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         JOIN winger_profiles w ON w.id = p.winger_id
        WHERE ci.cart_id = ?
        ORDER BY ci.added_at`,
    )
    .all(cartId) as Record<string, unknown>[];

  const items: CartLine[] = rows.map((row) => {
    const available = Math.max(0, Number(row.stock) - Number(row.reserved_quantity));
    const quantity = Number(row.quantity);
    let issue: string | null = null;
    if (Number(row.status) === 0) issue = null;
    if (String(row.status) !== "ACTIVE") issue = "This listing is no longer available.";
    else if (available < quantity) issue = `Only ${available} available for this item.`;
    return {
      id: String(row.id),
      productId: String(row.product_id),
      slug: String(row.slug),
      title: String(row.title),
      unitPriceMinor: Number(row.price_minor),
      quantity,
      lineTotalMinor: Number(row.price_minor) * quantity,
      available,
      imageUrl: row.image_key ? `/api/v1/files?key=${encodeURIComponent(String(row.image_key))}` : null,
      sellerId: String(row.seller_id),
      sellerName: String(row.shop_name),
      status: String(row.status),
      isDemo: Boolean(row.is_demo),
      issue,
    };
  });

  const subtotalMinor = items.reduce((sum, item) => sum + item.lineTotalMinor, 0);
  const sellerCount = new Set(items.map((i) => i.sellerId)).size;
  const deliveryFee = getNumberSetting("delivery.flat_fee_minor", db);
  return {
    id: cartId,
    items,
    sellerCount,
    subtotalMinor,
    deliveryEstimateMinor: items.length ? deliveryFee * sellerCount : 0,
    grandTotalEstimateMinor: subtotalMinor + (items.length ? deliveryFee * sellerCount : 0),
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
  };
}

export function addToCart(
  actor: Actor,
  input: { productId: string; quantity?: number },
  db: Db = getDb(),
): CartView {
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw errors.validation("Choose a quantity between 1 and 20.");
  }
  const product = db
    .prepare(
      `SELECT p.id, p.status, p.quantity, p.reserved_quantity, w.status AS seller_status
         FROM products p JOIN winger_profiles w ON w.id = p.winger_id WHERE p.id = ?`,
    )
    .get(input.productId) as
    | { id: string; status: string; quantity: number; reserved_quantity: number; seller_status: string }
    | undefined;
  if (!product) throw errors.notFound("That product no longer exists.");
  if (product.status !== "ACTIVE" || product.seller_status !== "APPROVED") {
    throw errors.invalidState("That listing is not available right now.");
  }
  const available = product.quantity - product.reserved_quantity;
  const cartId = getOrCreateCart(actor.id, db);
  const existing = db
    .prepare("SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ?")
    .get(cartId, input.productId) as { id: string; quantity: number } | undefined;
  const nextQuantity = (existing?.quantity ?? 0) + quantity;
  if (nextQuantity > available) {
    throw errors.insufficientStock(
      available === 0 ? "That item just sold out." : `Only ${available} available.`,
    );
  }
  if (nextQuantity > 20) throw errors.validation("Maximum 20 units per item per order.");

  if (existing) {
    db.prepare("UPDATE cart_items SET quantity = ? WHERE id = ?").run(nextQuantity, existing.id);
  } else {
    db.prepare(
      "INSERT INTO cart_items (id, cart_id, product_id, quantity, added_at) VALUES (?, ?, ?, ?, ?)",
    ).run(newId(), cartId, input.productId, quantity, nowIso());
  }
  db.prepare("UPDATE carts SET updated_at = ? WHERE id = ?").run(nowIso(), cartId);
  return getCart(actor.id, db);
}

export function updateCartItem(
  actor: Actor,
  itemId: string,
  quantity: number,
  db: Db = getDb(),
): CartView {
  const row = db
    .prepare(
      `SELECT ci.id, ci.cart_id, ci.product_id, p.quantity AS stock, p.reserved_quantity, p.status
         FROM cart_items ci JOIN carts c ON c.id = ci.cart_id JOIN products p ON p.id = ci.product_id
        WHERE ci.id = ? AND c.user_id = ?`,
    )
    .get(itemId, actor.id) as
    | { id: string; cart_id: string; product_id: string; stock: number; reserved_quantity: number; status: string }
    | undefined;
  if (!row) throw errors.notFound("That cart item was not found.");
  if (quantity === 0) {
    db.prepare("DELETE FROM cart_items WHERE id = ?").run(itemId);
    return getCart(actor.id, db);
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw errors.validation("Choose a quantity between 1 and 20.");
  }
  const available = row.stock - row.reserved_quantity;
  if (quantity > available) throw errors.insufficientStock(`Only ${available} available.`);
  db.prepare("UPDATE cart_items SET quantity = ? WHERE id = ?").run(quantity, itemId);
  return getCart(actor.id, db);
}

export function removeCartItem(actor: Actor, itemId: string, db: Db = getDb()): CartView {
  const result = db
    .prepare(
      "DELETE FROM cart_items WHERE id = ? AND cart_id = (SELECT id FROM carts WHERE user_id = ?)",
    )
    .run(itemId, actor.id);
  if (result.changes === 0) throw errors.notFound("That cart item was not found.");
  return getCart(actor.id, db);
}

export function cartItemCount(userId: string, db: Db = getDb()): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(ci.quantity), 0) AS c FROM cart_items ci JOIN carts c ON c.id = ci.cart_id WHERE c.user_id = ?`,
    )
    .get(userId) as { c: number };
  return Number(row.c);
}

export function pickupEnabled(db: Db = getDb()): boolean {
  return getBooleanSetting("delivery.pickup_enabled", db);
}

export function wishlist(userId: string, db: Db = getDb()) {
  return (
    db
      .prepare(
        `SELECT p.id, p.slug, p.title, p.price_minor, p.status,
                (SELECT object_key FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order LIMIT 1) AS image_key
           FROM wishlist_items wi JOIN products p ON p.id = wi.product_id
          WHERE wi.user_id = ? ORDER BY wi.created_at DESC`,
      )
      .all(userId) as Record<string, unknown>[]
  ).map((row) => ({
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    priceMinor: Number(row.price_minor),
    status: String(row.status),
    imageUrl: row.image_key ? `/api/v1/files?key=${encodeURIComponent(String(row.image_key))}` : null,
  }));
}

export function toggleWishlist(userId: string, productId: string, db: Db = getDb()): boolean {
  const product = db.prepare("SELECT id FROM products WHERE id = ? AND status = 'ACTIVE'").get(productId);
  if (!product) throw errors.notFound("That product is not available.");
  const existing = db
    .prepare("SELECT 1 FROM wishlist_items WHERE user_id = ? AND product_id = ?")
    .get(userId, productId);
  if (existing) {
    db.prepare("DELETE FROM wishlist_items WHERE user_id = ? AND product_id = ?").run(userId, productId);
    return false;
  }
  db.prepare("INSERT INTO wishlist_items (user_id, product_id, created_at) VALUES (?, ?, ?)").run(
    userId,
    productId,
    nowIso(),
  );
  return true;
}
