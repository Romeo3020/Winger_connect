/**
 * Authenticated page smoke test against a running server.
 * Usage: BASE_URL=http://localhost:3000 npx tsx scripts/page-smoke.ts
 *
 * Logs in as each role and checks that every key screen renders server-side
 * (HTTP 200 plus an expected marker) instead of trusting a build exit code.
 */
import { createHmac } from "node:crypto";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const jars = new Map<string, string>();

function store(name: string, response: Response) {
  const lines = response.headers.getSetCookie?.() ?? [];
  const map = new Map<string, string>();
  for (const part of (jars.get(name) ?? "").split("; ").filter(Boolean)) {
    const [key, ...rest] = part.split("=");
    map.set(key!, rest.join("="));
  }
  for (const cookie of lines) {
    const [pair] = cookie.split(";");
    const [key, ...rest] = pair!.split("=");
    map.set(key!, rest.join("="));
  }
  jars.set(name, [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; "));
}

async function request(
  session: string,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<{ status: number; html: string }> {
  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? (options.body ? "POST" : "GET"),
    headers: {
      "content-type": "application/json",
      ...(jars.get(session) ? { cookie: jars.get(session)! } : {}),
      origin: BASE,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    redirect: "manual",
  });
  store(session, response);
  return { status: response.status, html: await response.text() };
}

async function login(session: string, identifier: string, password: string) {
  const result = await request(session, "/api/v1/auth/login", { body: { identifier, password } });
  if (result.status !== 200) throw new Error(`Login failed for ${identifier}: ${result.status} ${result.html.slice(0, 200)}`);
  return JSON.parse(result.html) as { status: string; userId: string };
}

function totp(secret: string): string {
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
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buffer.writeUInt32BE(counter % 2 ** 32, 4);
  const digest = createHmac("sha1", Buffer.from(bytes)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  return (binary % 1_000_000).toString().padStart(6, "0");
}

async function main() {
  const { getDb } = await import("../src/lib/db");
  getDb()
    .prepare("UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL WHERE lower(email) = ?")
    .run("admin@wingerconnect.demo");

  const adminLogin = await login("admin", "admin@wingerconnect.demo", "DevAdmin!2026");
  if (adminLogin.status === "TOTP_ENROLLMENT_REQUIRED") {
    const start = await request("admin", "/api/v1/auth/2fa", { body: { action: "start" } });
    const { secret } = JSON.parse(start.html) as { secret: string };
    await request("admin", "/api/v1/auth/2fa", { body: { action: "confirm", code: totp(secret) } });
  }
  await login("seller", "amina@wingerconnect.demo", "DevSeller!2026");
  await login("customer", "customer@wingerconnect.demo", "DevCustomer!2026");

  const checks: { session: string; path: string; marker: string }[] = [
    { session: "anon", path: "/", marker: "Craft with a" },
    { session: "anon", path: "/marketplace", marker: "All listings" },
    { session: "anon", path: "/marketplace?category=gemstones&sort=price_asc", marker: "Gemstones" },
    { session: "anon", path: "/products/amn-tz-210-demo", marker: "Tanzanite" },
    { session: "anon", path: "/sellers/demo-amina", marker: "Mama Amina" },
    { session: "anon", path: "/policies", marker: "Policies, limits and open decisions" },
    { session: "anon", path: "/login", marker: "Welcome back" },
    { session: "anon", path: "/register", marker: "Join Winger Connect" },
    { session: "customer", path: "/account", marker: "Account details" },
    { session: "customer", path: "/account/orders", marker: "Your orders" },
    { session: "customer", path: "/account/saved", marker: "Saved items" },
    { session: "customer", path: "/cart", marker: "bag" },
    { session: "seller", path: "/seller", marker: "Winger workspace" },
    { session: "seller", path: "/seller/products", marker: "Products" },
    { session: "seller", path: "/seller/orders", marker: "Orders" },
    { session: "seller", path: "/seller/verification", marker: "Verification" },
    { session: "seller", path: "/seller/reports", marker: "Reports" },
    { session: "seller", path: "/seller/payouts", marker: "Payout number" },
    { session: "seller", path: "/seller/security", marker: "Two-step sign-in" },
    { session: "seller", path: "/seller/products/new", marker: "New listing" },
    { session: "admin", path: "/admin", marker: "Latest orders" },
    { session: "admin", path: "/admin/seller-applications", marker: "Shop" },
    { session: "admin", path: "/admin/certificates", marker: "certificate" },
    { session: "admin", path: "/admin/orders", marker: "Order" },
    { session: "admin", path: "/admin/money", marker: "Buyer reports" },
    { session: "admin", path: "/admin/users", marker: "User" },
    { session: "admin", path: "/admin/audit-logs", marker: "events" },
    { session: "admin", path: "/admin/settings", marker: "Platform settings" },
    { session: "admin", path: "/admin/security", marker: "Two-factor" },
    // Installable app: manifest, service worker, offline page and phone navigation.
    { session: "anon", path: "/manifest.webmanifest", marker: '"display":"standalone"' },
    { session: "anon", path: "/sw.js", marker: "OFFLINE_URL" },
    { session: "anon", path: "/offline.html", marker: "You are offline" },
    { session: "anon", path: "/", marker: 'class="tab-bar"' },
    { session: "anon", path: "/", marker: "Planned for Version 02, not available yet" },
    { session: "anon", path: "/products/amn-tz-210-demo", marker: "Certificate status" },
    { session: "customer", path: "/account/orders", marker: 'aria-current="page"' },
    { session: "seller", path: "/seller/orders", marker: 'aria-current="page"' },
  ];

  let failures = 0;
  for (const check of checks) {
    const result = await request(check.session, check.path);
    const ok = result.status === 200 && result.html.includes(check.marker);
    if (!ok) {
      failures += 1;
      console.error(`✗ ${check.session} ${check.path} -> ${result.status} (marker "${check.marker}" ${result.html.includes(check.marker) ? "found" : "missing"})`);
    } else {
      console.log(`✓ ${check.session.padEnd(8)} ${check.path}`);
    }
  }

  if (failures > 0) throw new Error(`${failures} page checks failed`);
  console.log(`\nAll ${checks.length} page checks passed.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
