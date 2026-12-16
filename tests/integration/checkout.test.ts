import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { newId, nowIso } from "@/lib/db";
import { addToCart } from "@/lib/modules/cart";
import { adjustInventory } from "@/lib/modules/catalog";
import { checkout, expireStaleReservations, getOrderForActor, settleOrderAsPaid } from "@/lib/modules/orders";
import { addStock, actorFor, createAddress, createCategory, createProduct, createSeller, createUser, freshDb } from "../helpers/db";
import { errors } from "@/lib/errors";

let db: Db;
let customer: ReturnType<typeof createUser>;
let otherCustomer: ReturnType<typeof createUser>;
let seller: ReturnType<typeof createSeller>;
let categoryId: string;
let product: { id: string; slug: string };
let addressId: string;

beforeEach(() => {
  db = freshDb();
  const admin = createUser(db, { roles: ["ADMIN", "SUPPORT"], name: "Admin" });
  seller = createSeller(db, { approved: true, adminId: admin.id });
  customer = createUser(db, { name: "Buyer One" });
  otherCustomer = createUser(db, { name: "Buyer Two" });
  categoryId = createCategory(db);
  product = createProduct(db, { wingerId: seller.wingerId, categoryId, priceMinor: 1_000_000, quantity: 1 });
  addressId = createAddress(db, customer.id);
});

function cartAndCheckout(userId: string, quantity: number, key = crypto.randomUUID()) {
  const actor = actorFor(db, userId);
  addToCart(actor, { productId: product.id, quantity }, db);
  return checkout(
    actor,
    { addressId, deliveryMethod: "DELIVERY", idempotencyKey: key },
    db,
  );
}

describe("checkout and stock", () => {
  it("calculates totals on the server from the database price", () => {
    const actor = actorFor(db, customer.id);
    addToCart(actor, { productId: product.id, quantity: 1 }, db);
    const result = checkout(actor, { addressId, deliveryMethod: "DELIVERY", idempotencyKey: crypto.randomUUID() }, db);
    const order = getOrderForActor(actor, result.orderId, db);
    // Product 1,000,000 minor + default delivery 500,000 minor per seller.
    expect(order.subtotalMinor).toBe(1_000_000);
    expect(order.deliveryTotalMinor).toBe(500_000);
    expect(order.grandTotalMinor).toBe(1_500_000);
    expect(result.amountDue).toBe(1_500_000);
  });

  it("reserves stock without decrementing it until payment is settled", () => {
    const result = cartAndCheckout(customer.id, 1);
    const row = db.prepare("SELECT quantity, reserved_quantity FROM products WHERE id = ?").get(product.id) as {
      quantity: number;
      reserved_quantity: number;
    };
    expect(row.quantity).toBe(1);
    expect(row.reserved_quantity).toBe(1);
    expect(result.status).toBe("PENDING_PAYMENT");
    const reservation = db
      .prepare("SELECT status FROM stock_reservations WHERE order_id = ?")
      .get(result.orderId) as { status: string };
    expect(reservation.status).toBe("ACTIVE");
  });

  it("prevents the same unit being sold twice", () => {
    cartAndCheckout(customer.id, 1);
    expect(() => cartAndCheckout(otherCustomer.id, 1)).toThrowError(/sold out|not enough stock/i);
    const row = db.prepare("SELECT reserved_quantity FROM products WHERE id = ?").get(product.id) as {
      reserved_quantity: number;
    };
    expect(row.reserved_quantity).toBe(1);
  });

  it("rejects adding more than available stock to the cart", () => {
    const actor = actorFor(db, otherCustomer.id);
    expect(() => addToCart(actor, { productId: product.id, quantity: 2 }, db)).toThrow();
  });

  it("is idempotent for the same client key", () => {
    const actor = actorFor(db, customer.id);
    addToCart(actor, { productId: product.id, quantity: 1 }, db);
    const key = "idem-key-123456";
    const first = checkout(actor, { addressId, deliveryMethod: "DELIVERY", idempotencyKey: key }, db);
    const second = checkout(actor, { addressId, deliveryMethod: "DELIVERY", idempotencyKey: key }, db);
    expect(second.orderId).toBe(first.orderId);
    const count = db.prepare("SELECT COUNT(*) AS c FROM orders").get() as { c: number };
    expect(count.c).toBe(1);
    const reserved = db.prepare("SELECT reserved_quantity FROM products WHERE id = ?").get(product.id) as {
      reserved_quantity: number;
    };
    expect(reserved.reserved_quantity).toBe(1);
  });

  it("converts a reservation into a sale exactly once when paid", () => {
    const result = cartAndCheckout(customer.id, 1);
    settleOrderAsPaid(result.orderId, db);
    settleOrderAsPaid(result.orderId, db); // idempotent second call
    const row = db.prepare("SELECT quantity, reserved_quantity FROM products WHERE id = ?").get(product.id) as {
      quantity: number;
      reserved_quantity: number;
    };
    expect(row.quantity).toBe(0);
    expect(row.reserved_quantity).toBe(0);
    const order = db.prepare("SELECT status, payment_status FROM orders WHERE id = ?").get(result.orderId) as {
      status: string;
      payment_status: string;
    };
    expect(order.status).toBe("PAID");
    expect(order.payment_status).toBe("PAID");
    const movements = db
      .prepare("SELECT reason FROM inventory_movements WHERE product_id = ? AND reason = 'SALE'")
      .all(product.id);
    expect(movements).toHaveLength(1);
  });

  it("releases stock when the payment window expires", () => {
    const result = cartAndCheckout(customer.id, 1);
    db.prepare("UPDATE stock_reservations SET expires_at = ? WHERE order_id = ?").run(
      new Date(Date.now() - 60_000).toISOString(),
      result.orderId,
    );
    const expired = expireStaleReservations(db);
    expect(expired).toBe(1);
    const productRow = db.prepare("SELECT reserved_quantity FROM products WHERE id = ?").get(product.id) as {
      reserved_quantity: number;
    };
    expect(productRow.reserved_quantity).toBe(0);
    const order = db.prepare("SELECT status FROM orders WHERE id = ?").get(result.orderId) as { status: string };
    expect(order.status).toBe("EXPIRED");
  });

  it("refuses to settle a payment whose reservation already expired", () => {
    const result = cartAndCheckout(customer.id, 1);
    db.prepare("UPDATE stock_reservations SET expires_at = ? WHERE order_id = ?").run(
      new Date(Date.now() - 60_000).toISOString(),
      result.orderId,
    );
    expect(() => settleOrderAsPaid(result.orderId, db)).toThrow(/expired/i);
  });

  it("rejects checkout with an empty bag", () => {
    expect(() =>
      checkout(
        actorFor(db, customer.id),
        { addressId, deliveryMethod: "DELIVERY", idempotencyKey: "empty-bag-key-1" },
        db,
      ),
    ).toThrow(/empty/i);
  });

  it("requires an address for delivery", () => {
    const actor = actorFor(db, customer.id);
    addToCart(actor, { productId: product.id, quantity: 1 }, db);
    expect(() =>
      checkout(actor, { addressId: null, deliveryMethod: "DELIVERY", idempotencyKey: "no-address-key-1" }, db),
    ).toThrow();
  });
});

describe("order access control", () => {
  it("only exposes the order to the customer, the fulfilling seller and staff", () => {
    const result = cartAndCheckout(customer.id, 1);
    const otherSeller = createSeller(db, { approved: true });
    const stranger = actorFor(db, otherSeller.userId);
    expect(() => getOrderForActor(stranger, result.orderId, db)).toThrow();
    const owner = getOrderForActor(actorFor(db, customer.id), result.orderId, db);
    expect(owner.orderNumber).toBe(result.orderNumber);
  });

  it("refuses to open an order that another seller has no items in", () => {
    const result = cartAndCheckout(customer.id, 1);
    const otherSeller = createSeller(db, { approved: true });
    expect(() => getOrderForActor(actorFor(db, otherSeller.userId), result.orderId, db)).toThrow(/permission/i);
  });
});

describe("order snapshots", () => {
  it("keeps the price paid even after the listing price changes", () => {
    const result = cartAndCheckout(customer.id, 1);
    db.prepare("UPDATE products SET price_minor = 9_999_999 WHERE id = ?").run(product.id);
    const order = getOrderForActor(actorFor(db, customer.id), result.orderId, db);
    expect(order.sellerOrders[0]!.items[0]!.unitPriceMinor).toBe(1_000_000);
    expect(order.grandTotalMinor).toBe(1_500_000);
  });

  it("does not expose internal database identifiers to the browser beyond uuids", () => {
    const result = cartAndCheckout(customer.id, 1);
    expect(result.orderId).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.orderNumber).toMatch(/^WC-/);
  });
});

describe("inventory integrity", () => {
  it("cannot set stock below units reserved by pending orders", () => {
    addStock(db, product.id, 5);
    cartAndCheckout(customer.id, 3);
    expect(() =>
      adjustInventory(
        actorFor(db, seller.userId),
        { productId: product.id, mode: "SET", value: 1 },
        db,
      ),
    ).toThrow(/reserved/i);
  });

  it("records a movement for every stock change", () => {
    adjustInventory(actorFor(db, seller.userId), { productId: product.id, mode: "DELTA", value: 4 }, db);
    const movements = db
      .prepare("SELECT delta, balance_after FROM inventory_movements WHERE product_id = ? ORDER BY created_at")
      .all(product.id) as { delta: number; balance_after: number }[];
    expect(movements.at(-1)!.delta).toBe(4);
    expect(movements.at(-1)!.balance_after).toBe(5);
  });
});

describe("created audit trail", () => {
  it("writes an audit row for order creation", () => {
    const result = cartAndCheckout(customer.id, 1);
    const rows = db
      .prepare("SELECT action FROM audit_logs WHERE entity_type = 'order' AND entity_id = ?")
      .all(result.orderId) as { action: string }[];
    expect(rows.map((r) => r.action)).toContain("order.created");
  });

  it("stores UTC ISO timestamps", () => {
    const result = cartAndCheckout(customer.id, 1);
    const order = db.prepare("SELECT created_at FROM orders WHERE id = ?").get(result.orderId) as {
      created_at: string;
    };
    expect(order.created_at).toBe(new Date(order.created_at).toISOString());
    expect(nowIso()).not.toBe(newId());
  });
});
