# Open decisions — Winger Connect V01

**Status: baseline, not signed off.** Nothing in this file has been approved by the business
owner unless it says so. Where code needed a value, a *provisional* safe default was chosen and
marked here. Change a decision → change the default → re-run `npm test` and
`npm run test:journey` before release.

Legend: **OPEN** = not decided, **PROVISIONAL** = a safe default is implemented, **DONE** =
decided and implemented.

| ID | Decision | Status | Implemented default | Where it lives |
|---|---|---|---|---|
| D-01 | Responsive web, PWA or native app for launch | DONE for V01 | Installable web app (PWA): manifest, icons, production-only service worker with an offline page, and an Install app button where the browser allows it. Installing on a real Android and iPhone over HTTPS is still to be tested. Native app not built. | `src/app/manifest.ts`, `public/sw.js`, `public/offline.html` |
| D-02 | Which product category and launch geography | OPEN | Seeded demo catalogue spans 6 craft categories across Arusha, Dar es Salaam and Mbeya. No real seller or region is live. | `scripts/seed.ts` |
| D-03 | Payment provider / method | OPEN | `PAYMENT_PROVIDER=UNCONFIGURED`. Checkout creates `PENDING_PAYMENT` orders with a 15-minute reservation and charges nothing. A generic HMAC adapter exists for the selected provider; webhook signature + idempotency + amount checks are implemented and tested. | `src/lib/providers/payment.ts`, `src/lib/modules/payments.ts` |
| D-04 | Seller payout, settlement, fees, chargebacks | PARTLY BUILT (pilot defaults) | Buyer money is held per Winger until handover with the buyer's code, then a 72-hour checking time (168 hours for certified items) before automatic release. Winger must accept within 24 hours or the buyer is refunded. Buyer reports are decided by an admin within 5 working days (refund, release or split). Payouts go to an admin-approved mobile number after 48 hours. Commission defaults to 0 bps and is taken only on the released part. All windows are admin settings. Still open: live payout/refund provider, chargebacks, two-person approval for large payouts. | `src/lib/modules/escrow.ts`, `src/lib/settings.ts` |
| D-05 | Can one order contain multiple sellers | PROVISIONAL | Yes. One `orders` row → one `seller_orders` row per Winger, each with its own fulfilment and delivery. | `db/migrations/0003_*.sql` |
| D-06 | Which price components are public | PROVISIONAL | Public: item price + delivery fee + total. Hidden: wholesale/supplier cost. Toggle `pricing.show_wholesale_cost` exists but no UI renders wholesale cost at all. | `src/lib/settings.ts`, product page |
| D-07 | Delivery model at launch | PROVISIONAL | Manual: seller books and updates delivery; pickup enabled with zero fee; flat delivery fee of TZS 5,000 per seller group. Every event is labelled manual. | `delivery` module |
| D-08 | Cancellation / return / refund / dispute / lost-goods policy | OPEN | Self-service cancellation only while `PENDING_PAYMENT`, within 60 minutes. Paid orders need support; refunds recorded as `REFUND_PENDING`. No returns flow. Policy page states this is unresolved. | `orders` module, `/policies` |
| D-09 | What makes a seller “verified”; who checks; expiry; revocation | PROVISIONAL | Required evidence: national ID + shop photo. Moderator records `APPROVED` with reviewer, timestamp and reason; validity defaults to 12 months; revocation suspends selling and pauses active listings immediately. Checklist content still needs business sign-off. | `sellers` module, `/admin/seller-applications/[id]` |
| D-10 | Identity documents collected and retention period | OPEN | Minimum set (ID + shop photo, optional licence/TIN/proof of address). Files are private and served via 5-minute signed links. **No retention or deletion job exists yet**; needs local legal/privacy review. | `storage` provider, `/admin/seller-applications/[id]` |
| D-11 | Notifications, channels and languages | OPEN | `NOTIFICATION_PROVIDER=UNCONFIGURED`. Key events write `notifications` rows (status `QUEUED`, reason recorded) for manual follow-up. OTP/reset codes are returned to the browser **only** in non-production demo mode. English UI only. | `src/lib/providers/notifications.ts` |
| D-12 | Platform commission and who funds discounts/referrals | OPEN | Commission default **0 bps**, configurable in admin settings, snapshotted per seller order. No discounts, referrals or funded promotions. | `app_settings` |
| D-13 | Ratings/reviews in initial release | PROVISIONAL | Enabled, restricted to delivered order items, one review per purchased item. No seeded reviews or ratings exist. | `trust` module |
| D-14 | Which courier and finance partners have signed agreements | OPEN | None. Manual delivery only, no courier API, no finance gateway. | `delivery` module |
| D-15 | Budget, delivery date, hosting owner, domain owner, source-code owner | OPEN | Nothing assumed. Deployment guide describes requirements only. | `docs/DEPLOYMENT.md` |

## Technical deviations from the recommended architecture

These are recorded because the specification permits a platform-compatible equivalent as long as
the domain boundaries and security controls are preserved.

1. **Single Next.js application instead of Next.js + NestJS.** The internal module boundaries
   (identity, sellers, catalogue, inventory, cart, orders, payments, delivery, trust, notifications,
   admin/audit) are preserved and every business rule lives server-side behind `/api/v1`. The API is
   the same interface the UI consumes, so splitting the API out later does not change behaviour.
2. **SQLite instead of PostgreSQL/PostGIS.** The pilot has no managed Postgres available on the build
   host and a single-writer file database keeps the pilot cheap. Migrations use portable SQL,
   integer minor-unit money and UTC ISO timestamps; `docs/DEPLOYMENT.md` lists the exact steps and
   known differences (partial unique indexes, `MAX()`, `GROUP_CONCAT`) for the Postgres port. Location
   search is region/district equality, not radius search — PostGIS/radius search is not implemented.
3. **Local object storage instead of S3.** The `storage` provider enforces the same rules (public vs
   private scopes, magic-byte validation, signed expiring links), so an S3 adapter only needs to
   implement the same four functions. No CDN or multipart upload.
4. **Background jobs are an endpoint, not a worker.** `POST /api/v1/internal/jobs/expire-reservations`
   (secret header) expires stale reservations/certificates and purges rate-limit rows. It must be
   scheduled by the host. Order and payment state never depend on it having run: expiry is also
   enforced at settlement and checkout.
5. **TOTP instead of SMS 2FA for admins.** SMS has no approved provider (D-11), so a real
   standards-based second factor was implemented rather than a pretend one.

## Provider status (verified against code, 2 November 2026)

| Integration | Configured | Behaviour when unconfigured |
|---|---|---|
| Payment | No | Checkout succeeds into `PENDING_PAYMENT`; `/payments/{id}/initiate` returns `503 PROVIDER_UNCONFIGURED`; orders expire and release stock |
| SMS / email | No | Messages persist in the local outbox with status `QUEUED` and an explanatory error |
| Maps / geocoding | No | Region and district are typed text fields |
| Courier | No | Manual delivery statuses only |
| Microfinance | No | Not implemented (Version 02) |

Nothing in the UI, README or API claims these are working.

## Still required before public launch

1. Business sign-off for D-02, D-03, D-04, D-06, D-08, D-09, D-10, D-11, D-12, D-14, D-15.
2. A selected payment provider with sandbox credentials, plus reconciliation/refund runbook.
3. A notification provider (SMS gateway + email) with template review in English/Kiswahili.
4. Legal review of privacy, retention, returns and consumer-protection obligations in Tanzania.
5. Hosting, backups (RPO ≤ 24 h / RTO ≤ 8 h target) and a tested restore.
6. Accessibility and load testing against the pilot targets (p95 API < 800 ms, search < 2 s).
