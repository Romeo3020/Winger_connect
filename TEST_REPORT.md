# Test report — Winger Connect V01

**Date:** 2 November 2026
**Environment:** Windows 11, Node 22.23.1, npm 10.9.8, Next.js 16.4.3 (Turbopack), SQLite 3
**Build under test:** local `npm run build` from the repository root
**Verdict:** Version 01 scope is implemented and the complete customer→seller→admin journey passes
against a running server. Nothing that requires an unapproved provider is claimed to work.

---

## 1. Checks executed

| Check | Command | Result |
|---|---|---|
| Type safety | `npm run typecheck` | **PASS** — 0 errors |
| Production build | `npm run build` | **PASS** — compiled, 60 routes emitted |
| Unit tests | `npm test` | **PASS** — 3 files, 23 tests |
| Integration tests | `npm run test:integration` | **PASS** — 2 files, 36 tests |
| Full journey (HTTP) | `BASE_URL=… npm run test:journey` | **PASS** — 16 steps |
| Authenticated page render | `BASE_URL=… npm run test:smoke` | **PASS** — 26/26 pages |
| OpenAPI validity | `npx @redocly/cli lint docs/openapi.json` | **PASS** — valid, 45 paths / 56 operations |
| Manual browser walk-through | Preview tab + DOM assertions | **PASS** — see §5 |

```text
Test Files  3 passed (3)      Tests  23 passed (23)      Duration 4.43s     # unit
Test Files  2 passed (2)      Tests  36 passed (36)      Duration 19.62s    # integration
All 26 page checks passed.                                                        # smoke
Journey complete: seller onboarding → listing → checkout → payment → fulfilment → review.
```

## 2. Unit tests (23)

`tests/unit/money.test.ts` — 8 tests
- Minor-unit conversion, NaN/Infinity rejection, integer-quantity validation.
- Per-seller delivery charging, discount clamping, basis-point commission rounding, TZS formatting.

`tests/unit/auth-security.test.ts` — 9 tests
- scrypt hashing verifies correct password, rejects wrong password, unique salts, rejects short
  passwords and malformed hashes.
- TOTP matches the RFC 6238 SHA-1 vector (`94287082` → `287082` at t=59s), ±1 step drift, rejects
  stale/malformed codes; HMAC and constant-time comparison helpers.

`tests/unit/delivery-state.test.ts` — 6 tests
- Transitions reference only known statuses, terminal states have no exits, happy path intact, no
  skipping booking→delivered, no cancelling after pickup, no self-loops.

## 3. Integration tests (36, real database transactions)

`tests/integration/checkout.test.ts` — 20 tests
- Server-calculated totals (item + delivery), client totals never trusted.
- Reservation increments `reserved_quantity` without decrementing `quantity`.
- **Overselling blocked**: second buyer of the last unit receives an insufficient-stock error.
- Cart refuses quantities above availability.
- Checkout idempotency: same key → same order, one row, one reservation.
- Settlement converts reservation to sale exactly once and writes exactly one `SALE` movement.
- Expiry releases stock and marks the order `EXPIRED`; settling an expired reservation is refused.
- Empty bag and missing delivery address are rejected.
- Order access: stranger/other seller gets 403; customer sees the order; seller cannot open an order
  they have no items in.
- Price snapshot survives a later listing price change.
- Stock cannot be set below reserved units; every adjustment writes a movement with balance.
- Audit row written for order creation; timestamps are UTC ISO.

`tests/integration/access-and-payments.test.ts` — 16 tests
- Unapproved seller cannot create products; publishing without stock is refused.
- Demo seller is never treated as verified and never shows a public badge.
- A submitted application stays `PENDING` and does not enable selling.
- A seller cannot read another seller's product.
- Public search hides drafts and listings from unapproved sellers; verified-only filter excludes demo
  shops.
- Certificate upload stays `PENDING_REVIEW` with no reviewer; a decision records reviewer, timestamp
  and reason.
- Reviews refused before delivery, allowed after, duplicates refused, non-buyer refused.
- Payment webhook: invalid signature rejected; valid event marks PAID and a replay is acknowledged as
  duplicate with no second event; amount mismatch rejected and order stays `PENDING_PAYMENT`;
  browser-facing order view cannot change payment state.
- Admin 2FA: blocked before enrolment, allowed after, customer always blocked.

## 4. End-to-end journey (running server, real HTTP, real cookies)

`scripts/journey-check.ts` — verified sequence:

1. Register seller → 2. submit application with ID + shop photo → 3. admin login, TOTP enrolment,
4. approve application with reason → 5. seller workspace reports `APPROVED` → 6. create listing (DRAFT)
→ 7. publish → 8. register customer, add address → 9. add to bag → 10. checkout (stock reserved,
`PAYMENT_PROVIDER_UNCONFIGURED` reported honestly) → 11. sandbox payment recorded
(`DEV_SIMULATOR`, `signature_valid = 0`) → 12. customer sees `PAID` → 13. seller accepts + marks ready
→ 14. delivery `BOOKED → PICKED_UP → IN_TRANSIT → OUT_FOR_DELIVERY → DELIVERED` (manual source)
→ 15. customer posts a verified-purchase review → 16. pickup order reserves the last unit and a third
unit is rejected with 409.

## 5. Browser verification (Preview tab, real UI)

Performed against the dev server with the seeded demo catalogue:

- Landing page rendered 8 product cards, hero, categories, how-it-works; no console errors.
- Signed in through the UI as the demo customer; header reflected the session and bag count.
- Opened a product, incremented quantity, clicked **Add to bag** → cart badge went 0 → 1.
- Cart page showed the correct server totals (`TZS 140,000` + `TZS 5,000` delivery).
- Checkout showed the saved address, honest "no payment provider connected" warning, and the correct
  total (`TZS 145,000`); placing the order navigated to the order page with status
  `PENDING_PAYMENT` and the reservation notice.
- Clicked **Simulate sandbox payment** → order became `PAID`, seller group
  `AWAITING_SELLER_ACCEPTANCE`, payment buttons disappeared.
- Console remained free of application errors; only HMR/React DevTools notices.

**Limitation:** the environment's preview webview produced no composited frames, so PNG screenshots
could not be captured (`preview_screenshot` returned "no frames"). Verification above used DOM
assertions, accessibility snapshots and console logs instead. No screenshot is claimed.

## 6. What this report does **not** prove

| Not verified | Reason |
|---|---|
| Real payment, refund and payout flows | No provider approved (D-03, D-04); only adapters, signature verification and reconciliation exist |
| Real SMS/email delivery | No provider approved (D-11); messages are queued in the local outbox |
| Courier API tracking | No courier partner (D-14); manual delivery only |
| PostgreSQL behaviour | Pilot runs SQLite; port steps documented but not executed |
| Object storage at scale / CDN | Local disk driver only |
| Backup restore drill | Documented in `docs/DEPLOYMENT.md`, not executed on a production-like host |
| Load, soak and accessibility audits | Not run; targets exist in the specification |
| Legal/privacy compliance | Requires local review (D-10) |
| Any performance claim | No benchmark was run, so no speed claim is made |

## 7. How to reproduce

```bash
npm install
cp .env.example .env.local        # set SESSION_SECRET, JOBS_SECRET
npm run db:migrate && npm run db:seed
npm run typecheck
npm test
npm run test:integration
npm run build
npm run dev &
BASE_URL=http://localhost:3000 npm run test:journey
BASE_URL=http://localhost:3000 npm run test:smoke
npm run openapi:generate && npx --yes @redocly/cli@2 lint docs/openapi.json
```

Seeded credentials are listed in `README.md`; all seeded content is labelled demo data and no demo
seller is presented as verified.
