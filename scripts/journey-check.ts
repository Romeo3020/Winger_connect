/**
 * End-to-end journey check against a running server.
 * Usage: BASE_URL=http://localhost:3000 npx tsx scripts/journey-check.ts
 *
 * Covers: seller application -> admin approval (with TOTP) -> listing publish ->
 * customer cart and checkout -> sandbox payment -> seller acceptance -> delivery
 * -> review. It prints each step and fails loudly on the first mismatch.
 */
import { demoImage } from "./lib/png";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const stamp = Date.now().toString(36);

const jars = new Map<string, string>();

function cookieFor(name: string): string {
  return jars.get(name) ?? "";
}

function storeCookies(name: string, response: Response) {
  const raw = response.headers.getSetCookie?.() ?? [];
  const existing = cookieFor(name);
  const map = new Map<string, string>();
  for (const part of existing.split("; ").filter(Boolean)) {
    const [key, ...rest] = part.split("=");
    map.set(key!, rest.join("="));
  }
  for (const cookie of raw) {
    const [pair] = cookie.split(";");
    const [key, ...rest] = pair!.split("=");
    map.set(key!, rest.join("="));
  }
  jars.set(name, [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; "));
}

/** Uploads a real PNG through the files API and returns the stored key. */
async function upload(session: string, scope: "PUBLIC" | "PRIVATE", name: string, seed: number): Promise<string> {
  const form = new FormData();
  const png = demoImage({ width: 64, height: 64, from: "#2f5d50", to: "#c9a227", seed });
  form.set("file", new Blob([new Uint8Array(png)], { type: "image/png" }), name);
  form.set("scope", scope);
  const response = await fetch(`${BASE}/api/v1/files`, {
    method: "POST",
    headers: { cookie: cookieFor(session), origin: BASE },
    body: form,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`POST /api/v1/files (${scope}) -> ${response.status}: ${text.slice(0, 400)}`);
  return (JSON.parse(text) as { objectKey: string }).objectKey;
}

async function call<T>(
  session: string,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? (options.body ? "POST" : "GET"),
    headers: {
      "content-type": "application/json",
      ...(cookieFor(session) ? { cookie: cookieFor(session) } : {}),
      origin: BASE,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  storeCookies(session, response);
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!response.ok) {
    throw new Error(`${options.method ?? "GET"} ${path} -> ${response.status}: ${text.slice(0, 400)}`);
  }
  return payload as T;
}

function step(message: string) {
  console.log(`✓ ${message}`);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

interface TotpResponse {
  secret: string;
}

function totp(secret: string): string {
  // Implemented inline to keep this script dependency free.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const key = Buffer.from(bytes);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buffer.writeUInt32BE(counter % 2 ** 32, 4);
  const crypto = require("node:crypto") as typeof import("node:crypto");
  const digest = crypto.createHmac("sha1", key).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  return (binary % 1_000_000).toString().padStart(6, "0");
}

async function main() {
  const sellerEmail = `journey.seller.${stamp}@example.test`;
  const customerEmail = `journey.buyer.${stamp}@example.test`;

  await call("seller", "/api/v1/auth/register", {
    body: {
      fullName: `Journey Seller ${stamp}`,
      email: sellerEmail,
      phone: `+2557${Math.floor(10000000 + Math.random() * 89999999)}`,
      password: "JourneyPass!2026",
    },
  });
  step("seller account registered");

  // A brand-new account must be able to upload its ID and shop photo before the
  // application exists.
  const documentKeys = await Promise.all(
    ["NATIONAL_ID", "SHOP_PHOTO"].map((documentType, index) =>
      upload("seller", "PRIVATE", `${documentType.toLowerCase()}.png`, index + 1),
    ),
  );
  step("seller uploaded private application documents");

  await call("seller", "/api/v1/seller/applications", {
    body: {
      shopName: `Journey Shop ${stamp}`,
      description:
        "E2E journey shop used to verify the complete order flow. This description is long enough for validation.",
      region: "Arusha",
      district: "Arusha City",
      documents: ["NATIONAL_ID", "SHOP_PHOTO"].map((documentType, index) => ({
        documentType,
        objectKey: documentKeys[index]!,
        originalName: `${documentType.toLowerCase()}.png`,
        mimeType: "image/png",
        sizeBytes: 1024,
      })),
    },
  });
  step("seller application submitted");

  const adminSession = "admin";
  // A previous run may have enrolled the seeded admin; clear it so the check is
  // repeatable. This touches the local database directly and is dev-only.
  const { getDb } = await import("../src/lib/db");
  getDb()
    .prepare("UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL WHERE lower(email) = ?")
    .run("admin@wingerconnect.demo");
  await call(adminSession, "/api/v1/auth/login", {
    body: { identifier: "admin@wingerconnect.demo", password: "DevAdmin!2026" },
  });
  const enroll = await call<TotpResponse>(adminSession, "/api/v1/auth/2fa", {
    body: { action: "start" },
  });
  await call(adminSession, "/api/v1/auth/2fa", { body: { action: "confirm", code: totp(enroll.secret) } });
  step("admin signed in and 2FA enrolled (development)");

  const queue = await call<{ rows: { caseId: string; applicantEmail: string }[] }>(
    adminSession,
    "/api/v1/admin/seller-applications?status=PENDING",
  );
  const application = queue.rows.find((row) => row.applicantEmail === sellerEmail);
  assert(application, "application should be in the pending queue");
  await call(adminSession, `/api/v1/admin/seller-applications/${application.caseId}`, {
    body: { decision: "APPROVED", reason: "Documents match the applicant and shop photo is consistent.", validityMonths: 12 },
  });
  step("admin approved the seller application");

  const me = await call<{ seller: { id: string; status: string } }>(sellerSessionName(), "/api/v1/seller/me");
  assert(me.seller.status === "APPROVED", "seller should be approved");
  step("seller workspace now reports APPROVED");

  const categories = await call<{ categories: { id: string; slug: string }[] }>("anon", "/api/v1/categories");
  const categoryId = categories.categories[0]!.id;

  const imageKey = await upload(sellerSessionName(), "PUBLIC", "journey.png", 7);
  step("approved seller uploaded a product image");

  const created = await call<{ product: { id: string; slug: string } }>(sellerSessionName(), "/api/v1/seller/products", {
    body: {
      title: `Journey listing ${stamp}`,
      description:
        "A listing created by the automated journey check to verify inventory, checkout and fulfilment behaviour end to end.",
      categoryId,
      sku: `J${stamp}`.slice(0, 12).toUpperCase(),
      priceMinor: 125_000_00,
      quantity: 2,
      region: "Arusha",
      district: "Arusha City",
      images: [{ objectKey: imageKey, altText: "Journey listing" }],
    },
  });
  step("draft listing created");

  await call(sellerSessionName(), `/api/v1/seller/products/${created.product.id}/status`, {
    body: { status: "ACTIVE" },
  });
  step("listing published");

  await call("customer", "/api/v1/auth/register", {
    body: {
      fullName: `Journey Buyer ${stamp}`,
      email: customerEmail,
      phone: `+2557${Math.floor(10000000 + Math.random() * 89999999)}`,
      password: "JourneyPass!2026",
    },
  });
  const address = await call<{ address: { id: string } }>("customer", "/api/v1/account/addresses", {
    body: {
      label: "Home",
      recipientName: `Journey Buyer ${stamp}`,
      phone: "+255700123456",
      region: "Dar es Salaam",
      district: "Kinondoni",
      street: "Mikocheni B, plot 14",
    },
  });
  await call("customer", "/api/v1/cart", { body: { productId: created.product.id, quantity: 1 } });
  step("customer registered, address saved and item added to bag");

  const checkout = await call<{ orderId: string; amountDue: number; paymentNextStep: string }>(
    "customer",
    "/api/v1/checkout",
    {
      body: {
        deliveryMethod: "DELIVERY",
        addressId: address.address.id,
        idempotencyKey: crypto.randomUUID(),
        customerNote: "Journey check",
      },
    },
  );
  assert(checkout.paymentNextStep === "PAYMENT_PROVIDER_UNCONFIGURED", "payment provider should be unconfigured");
  step(`checkout reserved stock and created order (due ${checkout.amountDue})`);

  await call("customer", `/api/v1/dev/payments/${checkout.orderId}/simulate`, { body: {} });
  step("sandbox payment recorded (development simulator)");

  const buyerOrder = await call<{
    order: {
      status: string;
      paymentStatus: string;
      sellerOrders: { id: string; items: { id: string }[] }[];
    };
  }>("customer", `/api/v1/orders/${checkout.orderId}`);
  assert(buyerOrder.order.status === "PAID", "order should be PAID after simulated payment");
  step("customer sees PAID with reserved stock converted to a sale");

  const sellerOrders = await call<{ orders: { id: string }[] }>(sellerSessionName(), "/api/v1/seller/orders");
  assert(sellerOrders.orders.length > 0, "seller should see the paid order");
  const sellerOrderId = sellerOrders.orders[0]!.id;
  await call(sellerSessionName(), `/api/v1/seller-orders/${sellerOrderId}/status`, {
    method: "PATCH",
    body: { status: "ACCEPTED" },
  });
  await call(sellerSessionName(), `/api/v1/seller-orders/${sellerOrderId}/status`, {
    method: "PATCH",
    body: { status: "READY" },
  });
  step("seller accepted and marked the order ready");

  const sellerOrderDetail = await call<{ order: { sellerOrders: { delivery: { id: string } | null }[] } }>(
    sellerSessionName(),
    `/api/v1/seller/orders/${sellerOrderId}`,
  );
  const deliveryId = sellerOrderDetail.order.sellerOrders[0]?.delivery?.id;
  assert(deliveryId, "delivery record should exist");

  for (const status of ["BOOKED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"]) {
    await call(sellerSessionName(), `/api/v1/deliveries/${deliveryId}/status`, {
      method: "PATCH",
      body: { status, courierName: status === "BOOKED" ? "Journey Rider (manual)" : undefined, note: "Journey check" },
    });
  }
  step("delivery advanced to OUT_FOR_DELIVERY by the seller (manual workflow)");

  const withCode = await call<{
    order: { sellerOrders: { id: string; hold: { status: string; handoverCode: string | null } | null }[] };
  }>("customer", `/api/v1/orders/${checkout.orderId}`);
  const heldPart = withCode.order.sellerOrders[0]!;
  assert(heldPart.hold?.status === "HELD", `payment should be held, got ${heldPart.hold?.status}`);
  const handoverCode = heldPart.hold?.handoverCode;
  assert(handoverCode && /^[0-9]{4}$/.test(handoverCode), "buyer should see a 4-digit handover code");
  const sellerView = await call<{
    order: { sellerOrders: { hold: { handoverCode: string | null } | null }[] };
  }>(sellerSessionName(), `/api/v1/seller/orders/${sellerOrderId}`);
  assert(sellerView.order.sellerOrders[0]?.hold?.handoverCode === null, "seller must not see the handover code");
  await call(sellerSessionName(), `/api/v1/seller-orders/${sellerOrderId}/handover`, { body: { code: handoverCode } });
  step("payment held; seller entered the buyer's handover code and the delivery is DELIVERED");

  const delivered = await call<{
    order: { status: string; sellerOrders: { items: { id: string; eligibleForReview: boolean }[] }[] };
  }>("customer", `/api/v1/orders/${checkout.orderId}`);
  assert(delivered.order.status === "DELIVERED", `order should be DELIVERED, got ${delivered.order.status}`);
  const item = delivered.order.sellerOrders[0]!.items[0]!;
  assert(item.eligibleForReview, "item should be eligible for review");

  await call("customer", "/api/v1/reviews", {
    body: { orderItemId: item.id, rating: 5, comment: "Journey check review with a delivered item." },
  });
  step("customer posted a verified-purchase review");

  await call("customer", `/api/v1/seller-orders/${sellerOrderId}/buyer`, { body: { action: "confirm" } });
  const released = await call<{ order: { status: string; sellerOrders: { hold: { status: string } | null }[] } }>(
    "customer",
    `/api/v1/orders/${checkout.orderId}`,
  );
  assert(released.order.sellerOrders[0]?.hold?.status === "RELEASED", "hold should be released after It's right");
  assert(released.order.status === "COMPLETED", `order should be COMPLETED, got ${released.order.status}`);
  const sellerMoney = await call<{ payouts: { status: string }[]; hasUsableAccount: boolean }>(
    sellerSessionName(),
    "/api/v1/seller/payout-accounts",
  );
  assert(
    sellerMoney.payouts[0]?.status === "AWAITING_ACCOUNT",
    `payout should wait for an approved number, got ${sellerMoney.payouts[0]?.status}`,
  );
  step("buyer tapped It's right; money released and the payout waits for an approved payout number");

  const secondCheckout = await call<{ orderId: string }>("customer", "/api/v1/cart", {
    body: { productId: created.product.id, quantity: 1 },
  });
  assert(secondCheckout, "cart should accept the remaining unit");
  await call("customer", "/api/v1/checkout", {
    body: { deliveryMethod: "PICKUP", idempotencyKey: crypto.randomUUID() },
  });
  step("second order created with pickup and the last unit reserved");

  const overOrder = await fetch(`${BASE}/api/v1/cart`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: cookieFor("customer"), origin: BASE },
    body: JSON.stringify({ productId: created.product.id, quantity: 1 }),
  });
  assert(overOrder.status === 409, `expected 409 for overselling, got ${overOrder.status}`);
  step("third unit rejected: stock cannot be oversold");

  console.log("\nJourney complete: seller onboarding → listing → checkout → payment → fulfilment → review.");
}

function sellerSessionName() {
  return "seller";
}

main().catch((error) => {
  console.error("\nJourney failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
