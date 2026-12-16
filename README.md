# Winger Connect — Version 01 (MVP)

A database-backed multi-vendor marketplace for Tanzanian artisans, gemstone sellers and craft
workshops. Built from the supplied architecture specification (`Winger_Connect_Architecture.md`)
for the Version 01 scope only.

Customers browse and buy; Wingers apply for review, manage their own catalogue and fulfil their own
orders; administrators decide verification cases, certificates and exceptions. Every privileged
action is authorized on the server and recorded in an audit log.

> This repository is a working pilot build, not proof of production readiness. Payment, SMS/email,
> maps, courier and lending providers are **not** configured. See `OPEN_DECISIONS.md` and
> `TEST_REPORT.md` for exactly what is proven and what is still open.

---

## What is implemented (Version 01)

| Area | Status | Notes |
|---|---|---|
| Customer accounts, login, phone OTP, password reset | ✅ | scrypt password hashing, HttpOnly server sessions, hashed OTPs, rate limits |
| Two-factor (TOTP) for privileged actions | ✅ | RFC 6238, enforced for admin decisions and settings changes |
| Seller application with private evidence | ✅ | New case per submission, private files, reviewer-only access |
| Seller verification decision workflow | ✅ | Approve / reject / request changes with reviewer, timestamp, reason, expiry, revocation |
| Catalogue: create, edit, publish, images | ✅ | Publishing requires approval + stock + image |
| Inventory with movements and reservations | ✅ | Conditional stock update in a transaction; no overselling |
| Search & discovery | ✅ | Keyword, category, price, region, verified-only, sorting, pagination |
| Cart (server-side) | ✅ | Live availability checks, max 20 per line |
| Checkout & orders | ✅ | Server-authoritative totals, price snapshots per order line, multi-seller split |
| Payment state machine + adapters | ✅ / ⚠️ | Adapter contract, HMAC webhook verification, idempotency, manual reconciliation; **no provider configured** |
| Delivery workflow | ✅ | Manual, labelled as manual, full transition guard |
| Certificates | ✅ | Upload ≠ verified; moderator decision required |
| Reviews | ✅ | Only for delivered items, one per purchased item |
| Notifications | ✅ / ⚠️ | Outbox rows for key events; **no SMS/email provider configured** |
| Admin: users, orders, settings, audit log | ✅ | 2FA gate, allow-listed settings, append-only audit |
| Responsive storefront, seller and admin UI | ✅ | Editorial design system, keyboard/focus states, reduced-motion support |

Out of scope on purpose: hubs, shared rides, courier API automation, bundle builder, loyalty,
referrals, marketing automation, micro-loans, social auto-posting, wallets.

## Stack

- **Next.js 16 (App Router) + React 19 + TypeScript** — one deployment, strict internal module
  boundaries (modular monolith).
- **REST API under `/api/v1`** — the same endpoints the UI calls; described by `docs/openapi.json`.
- **SQLite via better-sqlite3** for the pilot, with migrations written to port to PostgreSQL
  (see `docs/DEPLOYMENT.md`). Deviation from the recommended Postgres recorded in `OPEN_DECISIONS.md`.
- **Local object storage adapter** with `PUBLIC` / `PRIVATE` scopes and signed, expiring links.
- **Zod** validation, no ORM, no client-side business logic.

## Quick start

```bash
npm install
cp .env.example .env.local     # then set SESSION_SECRET (32+ chars) and a JOBS_SECRET
npm run db:migrate             # applies db/migrations/*.sql
npm run db:seed                # clearly labelled demo catalogue + demo accounts
npm run dev                    # http://localhost:3000
```

Generate a session secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Demo accounts (development seed only)

| Role | Email | Password |
|---|---|---|
| Admin | `admin@wingerconnect.demo` | `DevAdmin!2026` |
| Customer | `customer@wingerconnect.demo` | `DevCustomer!2026` |
| Winger | `amina@wingerconnect.demo` | `DevSeller!2026` |

The admin is prompted to enrol an authenticator app before any privileged action. Every seeded
seller, product, certificate and image is labelled **demo**; demo sellers never show a verified
badge.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests (money, passwords, TOTP, delivery state machine) |
| `npm run test:integration` | Integration tests against an in-memory database |
| `npm run test:journey` | Full HTTP journey against a running server (needs `BASE_URL`) |
| `npm run test:smoke` | Authenticated page-render smoke test (needs `BASE_URL`) |
| `npm run db:migrate` / `db:seed` / `db:reset` | Database lifecycle |
| `npm run openapi:generate` | Regenerate `docs/openapi.json` |

Full journey check:

```bash
npm run dev                                   # terminal 1
BASE_URL=http://localhost:3000 npm run test:journey
BASE_URL=http://localhost:3000 npm run test:smoke
```

## Project layout

```
db/migrations/          SQL migrations (identity, catalogue, orders/payments/delivery)
src/app/(storefront)/   Public marketplace, cart, checkout, account, policies
src/app/(auth)/         Login, registration, phone verification, password reset
src/app/seller/         Winger workspace (dashboard, products, orders, reports, verification)
src/app/admin/          Admin workspace (queues, users, orders, settings, audit, security)
src/app/api/v1/         REST API route handlers
src/lib/modules/        Domain modules: identity, sellers, catalog, cart, orders, payments,
                        delivery, trust, reports
src/lib/providers/      Provider adapters: payment, notifications, storage
src/lib/                Auth, guards, config, db, money, rate limiting, audit, settings
scripts/                Migrate, seed, reset, OpenAPI generator, journey + smoke checks
tests/                  Unit and integration suites with fixtures
docs/                   openapi.json, ARCHITECTURE.md, DEPLOYMENT.md, API.md
```

## Security model (summary)

- Passwords: scrypt with per-user salt; no plain-text storage.
- Sessions: 32-byte random token, only its HMAC hash is stored, HttpOnly + SameSite=Lax cookie,
  revocation on sign-out, suspension and password reset.
- Authorization: server-side role checks plus object-ownership checks (`getOrderForActor`,
  seller-scoped queries, address ownership). Hiding a button is never the control.
- CSRF: `SameSite=Lax` plus an Origin check on every mutating API request.
- Admin 2FA: TOTP enrolment required before privileged endpoints; 10 attempts / 15 min limit.
- Rate limits: login, OTP, registration, password reset, reviews, uploads, checkout, payment
  initiation, webhooks.
- Uploads: type + magic-byte checks, size cap, private documents served only via signed links.
- Money and stock: integer minor units, server-side totals, transactional reservations.
- Payments: signatures verified before any state change, provider event ids deduplicated, amounts
  compared to the recorded payment, browser redirects can never mark an order paid.
- Audit: approvals, certificate decisions, revocations, refunds/cancellations, role and setting
  changes, manual reconciliation, dev simulator use.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, ERD, state machines, deviations.
- [docs/API.md](docs/API.md) — conventions plus the generated OpenAPI contract.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — environments, migrations, jobs, backups, Postgres path.
- [OPEN_DECISIONS.md](OPEN_DECISIONS.md) — every open business/provider decision and the safe default.
- [TEST_REPORT.md](TEST_REPORT.md) — what was tested, results, and what remains unverified.
- [docs/openapi.json](docs/openapi.json) — 45 paths / 56 operations.

## Licence and ownership

Source ownership, hosting, domain and budget are unresolved (decision D-15). Do not deploy publicly
until that record is agreed.
