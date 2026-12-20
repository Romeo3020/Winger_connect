# Architecture — Winger Connect V01

## 1. Shape of the system

A modular monolith: one deployable Next.js application. Server Components render read views
directly from the domain modules; every mutation goes through the REST API under `/api/v1`, so the
UI exercises the same contract an integration partner would use.

```mermaid
flowchart LR
  C[Customer] --> WEB[Responsive web app]
  W[Winger] --> WEB
  A[Admin / support] --> WEB
  WEB -->|server components, read| MOD[Domain modules]
  WEB -->|REST /api/v1, mutate| API[Route handlers]
  API --> MOD
  MOD --> DB[(Relational database)]
  MOD --> FS[Object storage - public + private]
  MOD --> AUD[(Audit log / outbox)]
  MOD -.adapter.-> PAY[Payment provider - OPEN]
  MOD -.adapter.-> MSG[SMS / email provider - OPEN]
```

### Module boundaries

| Module | File | Responsibility |
|---|---|---|
| Identity | `src/lib/modules/identity.ts` | Registration, login, OTP, sessions, 2FA, profile, addresses |
| Sellers | `src/lib/modules/sellers.ts` | Applications, verification cases, approval/revocation, public badge derivation |
| Catalogue | `src/lib/modules/catalog.ts` | Categories, products, images, search, publishing rules, inventory |
| Cart | `src/lib/modules/cart.ts` | Server-side cart, availability validation, wishlist |
| Orders | `src/lib/modules/orders.ts` | Checkout transaction, reservations, snapshots, fulfilment, status rollup |
| Payments | `src/lib/modules/payments.ts` | Intent creation, webhook verification, idempotency, reconciliation |
| Delivery | `src/lib/modules/delivery.ts` | Manual delivery state machine and events |
| Trust | `src/lib/modules/trust.ts` | Certificate review workflow, verified-purchase reviews |
| Reports | `src/lib/modules/reports.ts` | Admin dashboard, seller report, public seller page |
| Providers | `src/lib/providers/*` | `PaymentProvider`, notification outbox, storage scopes + signed links |

Cross-cutting: `config.ts` (validated env), `auth/*` (scrypt, sessions, TOTP, guards), `http.ts`
(API envelope, cookies, CSRF origin check), `rate-limit.ts`, `audit.ts`, `settings.ts`, `money.ts`.

## 2. Data model

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : has
  USERS ||--o{ SESSIONS : opens
  USERS ||--o{ ADDRESSES : saves
  USERS ||--o| WINGER_PROFILES : owns
  USERS ||--o{ ORDERS : places
  USERS ||--o{ REVIEWS : writes
  USERS ||--o{ NOTIFICATIONS : receives

  WINGER_PROFILES ||--o{ VERIFICATION_CASES : submits
  VERIFICATION_CASES ||--o{ VERIFICATION_DOCUMENTS : includes
  WINGER_PROFILES ||--o{ PRODUCTS : lists
  WINGER_PROFILES ||--o{ SELLER_ORDERS : fulfils

  CATEGORIES ||--o{ PRODUCTS : categorises
  PRODUCTS ||--o{ PRODUCT_IMAGES : has
  PRODUCTS ||--o{ INVENTORY_MOVEMENTS : records
  PRODUCTS ||--o{ AUTHENTICITY_CERTIFICATES : supports
  PRODUCTS ||--o{ REVIEWS : receives
  PRODUCTS ||--o{ WISHLIST_ITEMS : saved
  PRODUCTS ||--o{ CART_ITEMS : in

  CARTS ||--o{ CART_ITEMS : contains
  ORDERS ||--o{ SELLER_ORDERS : groups
  ORDERS ||--o{ PAYMENTS : paid_by
  ORDERS ||--o{ STOCK_RESERVATIONS : holds
  SELLER_ORDERS ||--o{ ORDER_ITEMS : contains
  SELLER_ORDERS ||--o| DELIVERIES : ships
  DELIVERIES ||--o{ DELIVERY_EVENTS : records
  PAYMENTS ||--o{ PAYMENT_EVENTS : verified_by
  ORDER_ITEMS ||--o| REVIEWS : reviewed_by
```

Key invariants enforced by schema and code:

- Money is `INTEGER` minor units (1/100 TZS) in every table; `currency` is stored explicitly.
- Timestamps are UTC ISO-8601 strings; the UI renders `Africa/Dar_es_Salaam`.
- `products.reserved_quantity <= products.quantity` (CHECK) and stock updates use a conditional
  `WHERE quantity - reserved_quantity >= ?`.
- Order lines store product title/slug/SKU/unit price snapshots; later edits never rewrite history.
- `payment_events.provider_event_id` is UNIQUE → duplicate webhooks cannot double-apply.
- One review per `order_item_id` (UNIQUE).
- Seller records are soft-suspended, never hard-deleted while orders reference them.
- Public identifiers are UUIDs; sequential data is never exposed as an identifier.

## 3. Transactions and concurrency

**Checkout** (`checkout()`), inside one transaction:

1. Re-read the cart lines, prices, product status and seller status from the database.
2. Reject if any line is inactive, from an unapproved seller, or short on available stock.
3. For each line: `UPDATE products SET reserved_quantity = reserved_quantity + ?
   WHERE id = ? AND quantity - reserved_quantity >= ?` — if `changes !== 1`, abort.
4. Insert `orders` (PENDING_PAYMENT), one `seller_orders` per Winger, `order_items` snapshots,
   ACTIVE `stock_reservations` (15 min) and `deliveries` (AWAITING_ASSIGNMENT or NOT_REQUIRED).
5. Clear the cart. Commit.

**Payment success** (`settleOrderAsPaid()`): converts ACTIVE reservations to CONSUMED, decrements
`quantity` and `reserved_quantity` together, writes a `SALE` movement per product, flips the order to
PAID. Idempotent: a second call returns immediately.

**Expiry** (`expireOrder` / `expireStaleReservations`): releases reservations, marks the order
EXPIRED and seller groups CANCELLED. Triggered by the scheduled job, opportunistically at checkout,
and enforced again when settling a payment whose reservation has expired.

## 4. State machines

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT
  PENDING_PAYMENT --> PAID: verified payment
  PENDING_PAYMENT --> EXPIRED: reservation timeout
  PENDING_PAYMENT --> CANCELLED: customer / admin
  PAID --> PROCESSING: seller accepts
  PAID --> CANCELLED: admin / seller reject (refund pending)
  PROCESSING --> SHIPPED: ready or in transit
  SHIPPED --> DELIVERED: delivery delivered / pickup fulfilled
  DELIVERED --> COMPLETED: customer confirms receipt
```

Seller order: `AWAITING_SELLER_ACCEPTANCE → ACCEPTED → READY → FULFILLED`, with `REJECTED` and
`CANCELLED` as terminal branches. Allowed transitions are declared in
`src/lib/modules/orders.ts`; anything else returns `409 INVALID_STATE`.

Delivery: `NOT_REQUIRED` for pickup, otherwise `AWAITING_ASSIGNMENT → BOOKED → PICKED_UP →
IN_TRANSIT → OUT_FOR_DELIVERY → DELIVERED`, with `FAILED_ATTEMPT`, `CANCELLED`,
`RETURN_TO_SELLER`, `LOST`, `DAMAGED`. Declared in `src/lib/modules/delivery.ts` and unit-tested
for reachability, terminals and no self-loops.

Payment hold (one per seller order, created when the order is paid; `src/lib/modules/escrow.ts`):

```mermaid
stateDiagram-v2
  [*] --> HELD: order paid
  HELD --> REFUNDED: not accepted in time / rejected / cancelled before handover
  HELD --> HELD: handover code accepted (checking time starts)
  HELD --> RELEASED: buyer taps "It's right" / checking time ends
  HELD --> DISPUTED: buyer reports a problem during checking time
  DISPUTED --> REFUNDED: admin decision
  DISPUTED --> RELEASED: admin decision
  DISPUTED --> SPLIT: admin decision
```

Release and refund write `payouts` / `refunds` rows (`QUEUED → SENT → SUCCEEDED | FAILED`) in the
same transaction; a sender then hands them to the payment provider with a reference fixed by the
row id, and only a signed webhook marks them SUCCEEDED. Payouts go only to an admin-approved
mobile number after a 48-hour wait; until then they wait as `AWAITING_ACCOUNT`. Delivery cannot
reach DELIVERED, and a pickup cannot be marked collected, without the buyer's 4-digit code
(admins can override, and the override is audited).

Payment: `INITIATED → PENDING → SUCCEEDED | FAILED | CANCELLED`, plus refund states. Only a
verified webhook, an audited admin reconciliation, or the dev simulator (non-production, recorded
with `signature_valid = 0`) can produce SUCCEEDED.

## 5. Trust and verification derivation

- `is_verified` is never a stored, client-editable flag. The public badge is derived:
  `verification_cases.status = APPROVED` **and** profile `APPROVED` **and** not expired **and**
  `winger_profiles.is_demo = 0` **and** reviewed by a real admin.
- Selling permission (`isSellerApproved`) follows the same rule, so a demo shop cannot create or
  publish listings through the API even though seeded rows exist for the demo catalogue.
- Certificates are `PENDING_REVIEW` on upload. Product pages expose the reviewer decision and a
  scope statement ("document reviewed for the recorded fields; not an independent assessment").
- Reviews require a delivered/pickup-fulfilled order item owned by the reviewer.

## 6. Security controls

| Control | Implementation |
|---|---|
| Passwords | scrypt (N=16384, r=8, p=1), 16-byte salt, `scrypt$N$r$p$salt$hash` |
| Sessions | 32-byte token, HMAC-SHA256 hash stored, HttpOnly/SameSite=Lax/secure-in-prod cookie, 7-day TTL, revocation |
| OTP | 6 digits, HMAC-hashed, 10-minute expiry, 5 attempts, resend limits |
| Admin 2FA | RFC 6238 TOTP, ±30 s drift, enrollment before privileged endpoints |
| RBAC | `guards.ts`: `requireActor`, `requireRole`, `requireCustomer`, `requireStaff`, `requireAdminTwoFactor`, ownership helpers |
| Object ownership | Orders scoped by customer/seller/staff; addresses by user; products by owning Winger; documents by signed link |
| CSRF | SameSite=Lax + `assertSameOrigin` on mutations |
| Rate limits | DB-backed fixed window: login 10/15 min per IP + 20/15 min per user, OTP 5/h, register 10/h, password reset 5/h, reviews 10/h, uploads 40/h, webhooks 120/min |
| Uploads | Declared MIME allow-list + magic bytes, 5 MB cap, `pages` naming, private objects outside the web root |
| Secrets | Server-only env; production startup rejects a weak/placeholder `SESSION_SECRET`; no secrets in `app_settings` |
| Audit | Approval/rejection, revocation, certificate decisions, cancellation, manual reconciliation, simulator use, user status, settings |
| Headers | `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, no `X-Powered-By` |

## 7. UI architecture

- Server Components read via the domain modules; client components mutate via `apiRequest()` to the
  public API, then `router.refresh()`.
- One design system in `src/app/globals.css`: parchment/forest/clay palette, Fraunces display +
  Manrope UI, cards, badges, timelines, tables, dashboards, responsive breakpoints at 920/900/860/620 px.
- Honest UI states: demo banners and chips, "payment provider not configured" notices, laboured
  wording on manual delivery events, empty review states instead of invented ratings.
- Forms surface field-level API errors (`fields` map), keep idempotency keys for checkout, and
  disable submit while in flight.

## 8. Known architectural gaps

- No PostGIS radius search, no map picker (D-14, no maps provider).
- No background worker process; the job endpoint must be scheduled by the host.
- No S3/CDN adapter (interface is ready).
- Payment hold phase 1: no live payment gateway, no two-person approval for large payouts, and
  the Winger cannot see the buyer's report photos (private files are visible to the uploader and
  staff only).
- No notification delivery adapter (outbox only).
- No database-enforced row-level security; isolation is enforced in the query layer and tested.
- SQLite is single-writer; concurrent pilot load is fine, higher write volume should move to Postgres.
