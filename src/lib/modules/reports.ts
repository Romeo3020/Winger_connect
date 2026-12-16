import { getDb, type Db } from "@/lib/db";
import { getSellerBySlug, getSellerByUserId, isSellerApproved, publicVerification } from "@/lib/modules/sellers";
import { listProductsBySeller } from "@/lib/modules/catalog";

export interface AdminDashboard {
  pendingApplications: number;
  pendingCertificates: number;
  ordersPendingPayment: number;
  ordersPaid: number;
  ordersProcessing: number;
  ordersDelivered: number;
  gmvMinor: number;
  platformFeesMinor: number;
  activeSellers: number;
  activeProducts: number;
  users: number;
  lowStock: { id: string; title: string; quantity: number; sellerName: string }[];
  recentOrders: {
    id: string;
    orderNumber: string;
    customerName: string;
    status: string;
    paymentStatus: string;
    grandTotalMinor: number;
    createdAt: string;
  }[];
  notificationBacklog: number;
}

export function adminDashboard(db: Db = getDb()): AdminDashboard {
  const count = (sql: string, ...params: unknown[]) =>
    Number((db.prepare(sql).get(...params) as { c: number }).c);

  const gmv = (db
    .prepare("SELECT COALESCE(SUM(grand_total_minor), 0) AS v FROM orders WHERE payment_status = 'PAID'")
    .get() as { v: number }).v;
  const fees = (db
    .prepare("SELECT COALESCE(SUM(commission_minor), 0) AS v FROM seller_orders")
    .get() as { v: number }).v;

  const lowStock = db
    .prepare(
      `SELECT p.id, p.title, p.quantity, w.shop_name FROM products p
         JOIN winger_profiles w ON w.id = p.winger_id
        WHERE p.status = 'ACTIVE' AND p.quantity - p.reserved_quantity <= 2
        ORDER BY p.quantity - p.reserved_quantity ASC LIMIT 8`,
    )
    .all() as Record<string, unknown>[];

  const recentOrders = db
    .prepare(
      `SELECT o.id, o.order_number, o.status, o.payment_status, o.grand_total_minor, o.created_at, u.full_name
         FROM orders o JOIN users u ON u.id = o.customer_id ORDER BY o.created_at DESC LIMIT 8`,
    )
    .all() as Record<string, unknown>[];

  return {
    pendingApplications: count("SELECT COUNT(*) AS c FROM verification_cases WHERE status = 'PENDING'"),
    pendingCertificates: count("SELECT COUNT(*) AS c FROM authenticity_certificates WHERE status = 'PENDING_REVIEW'"),
    ordersPendingPayment: count("SELECT COUNT(*) AS c FROM orders WHERE status = 'PENDING_PAYMENT'"),
    ordersPaid: count("SELECT COUNT(*) AS c FROM orders WHERE status = 'PAID'"),
    ordersProcessing: count("SELECT COUNT(*) AS c FROM orders WHERE status IN ('PROCESSING','SHIPPED')"),
    ordersDelivered: count("SELECT COUNT(*) AS c FROM orders WHERE status IN ('DELIVERED','COMPLETED')"),
    gmvMinor: Number(gmv),
    platformFeesMinor: Number(fees),
    activeSellers: count(
      "SELECT COUNT(*) AS c FROM winger_profiles w JOIN verification_cases v ON v.winger_id = w.id WHERE v.status = 'APPROVED' AND w.status = 'APPROVED' AND w.is_demo = 0",
    ),
    activeProducts: count("SELECT COUNT(*) AS c FROM products WHERE status = 'ACTIVE'"),
    users: count("SELECT COUNT(*) AS c FROM users"),
    lowStock: lowStock.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      quantity: Number(row.quantity),
      sellerName: String(row.shop_name),
    })),
    recentOrders: recentOrders.map((row) => ({
      id: String(row.id),
      orderNumber: String(row.order_number),
      customerName: String(row.full_name),
      status: String(row.status),
      paymentStatus: String(row.payment_status),
      grandTotalMinor: Number(row.grand_total_minor),
      createdAt: String(row.created_at),
    })),
    notificationBacklog: count("SELECT COUNT(*) AS c FROM notifications WHERE status = 'QUEUED'"),
  };
}

export interface SellerReport {
  revenueMinor: number;
  paidOrderCount: number;
  awaitingAcceptance: number;
  inProgress: number;
  fulfilled: number;
  itemCount: number;
  commissionMinor: number;
  lowStock: { id: string; title: string; quantity: number }[];
  topProducts: { title: string; units: number; revenueMinor: number }[];
}

export function sellerReport(actor: { id: string }, db: Db = getDb()): SellerReport | null {
  const seller = getSellerByUserId(actor.id, db);
  if (!seller) return null;
  const stats = db
    .prepare(
      `SELECT
         COALESCE(SUM(so.subtotal_minor), 0) AS revenue,
         COALESCE(SUM(so.commission_minor), 0) AS commission,
         SUM(CASE WHEN so.status = 'AWAITING_SELLER_ACCEPTANCE' THEN 1 ELSE 0 END) AS awaiting,
         SUM(CASE WHEN so.status IN ('ACCEPTED','READY') THEN 1 ELSE 0 END) AS in_progress,
         SUM(CASE WHEN so.status = 'FULFILLED' THEN 1 ELSE 0 END) AS fulfilled
       FROM seller_orders so JOIN orders o ON o.id = so.order_id
       WHERE so.winger_id = ? AND o.payment_status = 'PAID'`,
    )
    .get(seller.id) as Record<string, unknown>;

  const items = db
    .prepare(
      `SELECT COALESCE(SUM(oi.quantity), 0) AS units FROM order_items oi
         JOIN seller_orders so ON so.id = oi.seller_order_id JOIN orders o ON o.id = so.order_id
        WHERE so.winger_id = ? AND o.payment_status = 'PAID'`,
    )
    .get(seller.id) as { units: number };

  const lowStock = db
    .prepare(
      "SELECT id, title, quantity FROM products WHERE winger_id = ? AND status = 'ACTIVE' AND quantity - reserved_quantity <= 2 ORDER BY quantity LIMIT 6",
    )
    .all(seller.id) as Record<string, unknown>[];

  const topProducts = db
    .prepare(
      `SELECT oi.product_title AS title, SUM(oi.quantity) AS units, SUM(oi.line_total_minor) AS revenue
         FROM order_items oi JOIN seller_orders so ON so.id = oi.seller_order_id
         JOIN orders o ON o.id = so.order_id
        WHERE so.winger_id = ? AND o.payment_status = 'PAID'
        GROUP BY oi.product_title ORDER BY units DESC LIMIT 5`,
    )
    .all(seller.id) as Record<string, unknown>[];

  return {
    revenueMinor: Number(stats.revenue ?? 0),
    commissionMinor: Number(stats.commission ?? 0),
    paidOrderCount: Number(stats.awaiting ?? 0) + Number(stats.in_progress ?? 0) + Number(stats.fulfilled ?? 0),
    awaitingAcceptance: Number(stats.awaiting ?? 0),
    inProgress: Number(stats.in_progress ?? 0),
    fulfilled: Number(stats.fulfilled ?? 0),
    itemCount: Number(items.units ?? 0),
    lowStock: lowStock.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      quantity: Number(row.quantity),
    })),
    topProducts: topProducts.map((row) => ({
      title: String(row.title),
      units: Number(row.units),
      revenueMinor: Number(row.revenue),
    })),
  };
}

export interface PublicSellerPage {
  seller: NonNullable<ReturnType<typeof getSellerBySlug>>;
  products: ReturnType<typeof listProductsBySeller>;
  badge: ReturnType<typeof publicVerification>;
  approved: boolean;
  stats: { productCount: number; ratingAverage: number | null; ratingCount: number; salesCount: number };
}

export function publicSellerPage(slug: string, db: Db = getDb()): PublicSellerPage | null {
  const seller = getSellerBySlug(slug, db);
  if (!seller) return null;
  const products = seller.status === "APPROVED" ? listProductsBySeller(seller.id, {}, db) : [];
  const rating = db
    .prepare(
      `SELECT AVG(r.rating) AS avg, COUNT(*) AS count FROM reviews r
         JOIN products p ON p.id = r.product_id
        WHERE p.winger_id = ? AND r.moderation_status = 'PUBLISHED'`,
    )
    .get(seller.id) as { avg: number | null; count: number };
  const sales = db
    .prepare(
      `SELECT COALESCE(SUM(oi.quantity), 0) AS units FROM order_items oi
         JOIN seller_orders so ON so.id = oi.seller_order_id JOIN orders o ON o.id = so.order_id
        WHERE so.winger_id = ? AND o.payment_status = 'PAID'`,
    )
    .get(seller.id) as { units: number };
  return {
    seller,
    products,
    badge: publicVerification(seller),
    approved: isSellerApproved(seller),
    stats: {
      productCount: products.length,
      ratingAverage: rating.avg === null ? null : Math.round(Number(rating.avg) * 10) / 10,
      ratingCount: Number(rating.count),
      salesCount: Number(sales.units),
    },
  };
}
