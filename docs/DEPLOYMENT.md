# Deployment guide — Winger Connect V01

> Do not publish this build as a production marketplace until the decisions listed in
> `OPEN_DECISIONS.md` are signed off, a payment provider is configured in sandbox, and the
> backup/restore procedure below has been exercised.

## 1. Requirements

- Node.js 20.9+ (tested on Node 22.23).
- A persistent filesystem for the SQLite database and the upload directory (or the Postgres +
  S3 port described in §8).
- HTTPS termination at the edge; the app sets `secure` cookies when `NODE_ENV=production`.
- A scheduler able to call one endpoint with a secret header (cron, Cloud Scheduler, GitHub Actions
  schedule, etc.).

## 2. Environment

Copy `.env.example` to the platform's secret store. Required for production:

| Variable | Notes |
|---|---|
| `NODE_ENV=production` | Rejects a placeholder `SESSION_SECRET` or `JOBS_SECRET` at startup |
| `SESSION_SECRET` | 32+ random bytes; rotating it invalidates sessions and signed file links |
| `DATABASE_PATH` | Absolute path on a persistent volume |
| `SITE_URL` | Public origin, used in docs and metadata |
| `JOBS_SECRET` | 32+ random characters; sent as `x-jobs-secret` by the scheduler. The development default is refused in production |
| `CLIENT_IP_HEADER` | Header your proxy sets to the real client IP (e.g. `x-real-ip`, `cf-connecting-ip`). Empty = last `X-Forwarded-For` entry. Rate limits depend on this |
| `PAYMENT_PROVIDER`, `PAYMENT_API_KEY`, `PAYMENT_WEBHOOK_SECRET`, `PAYMENT_CHECKOUT_BASE_URL` | Only when D-03 is approved. Unset = checkout stays unconfigured and honest |
| `MANUAL_RECONCILIATION_ENABLED` | Default `false`. Turns on admin manual payment reconciliation for testing only; it stays off in production whatever the value |
| `NOTIFICATION_PROVIDER`, `NOTIFICATION_FROM_EMAIL` | Only when D-11 is approved |
| `DEMO_DATA_ENABLED=false` | Must be false for real users. When unset it is off in production and on elsewhere |
| `DEV_PAYMENT_SIMULATION=false` | The simulator is refused entirely in production |

`SEED_*` variables are development-only; never set them in production.

## 3. Build and run

```bash
npm ci
npm run typecheck
npm run build
npm run db:migrate        # applies db/migrations/*.sql in order, idempotent
npm start                 # serves on :3000 behind your proxy
```

`npm run db:seed` refuses to run when `NODE_ENV=production`.

## 4. Health and scheduled jobs

- Liveness: `GET /` returns 200 with the storefront.
- Housekeeping: `POST /api/v1/internal/jobs/expire-reservations` with `x-jobs-secret`.
  Schedule **every minute**. It expires unpaid orders (releasing stock), expires certificates past
  `expires_at`, and purges old rate-limit rows.
- Payment hold: `POST /api/v1/internal/jobs/release-holds` with `x-jobs-secret`. Schedule
  **every five minutes**. It refunds orders a Winger did not accept within the acceptance time,
  releases held money whose checking time has ended (never while a buyer report is open), and
  sends queued payouts and refunds. Running it twice never pays twice: each transfer keeps one
  provider reference derived from its row id.
- Payouts and refunds need the payment provider's transfer API and its signed `payout.*` /
  `refund.*` webhooks. Until a provider is configured they go to the admin "Held money" page as
  failed transfers; in development with `DEV_PAYMENT_SIMULATION=true` they are marked as
  simulated and no money moves.
- Even if the job never runs, payment settlement refuses expired reservations and checkout
  opportunistically expires stale ones.

## 5. Payment provider activation checklist (when D-03 is approved)

1. Set `PAYMENT_PROVIDER`, `PAYMENT_API_KEY`, `PAYMENT_WEBHOOK_SECRET`, `PAYMENT_CHECKOUT_BASE_URL`.
2. Implement vendor-specific payload mapping inside `src/lib/providers/payment.ts`
   (`createIntent`, `verifyWebhook`) — business modules must keep receiving `NormalizedWebhookEvent`.
3. Register `POST {SITE_URL}/api/v1/webhooks/payments/{provider}` with the vendor.
4. Verify in sandbox: signature rejection, successful payment, replay (expect `duplicate: true`),
   amount mismatch rejection, expiry-before-payment, refund reconciliation.
5. Update `OPEN_DECISIONS.md` D-03/D-04 and `TEST_REPORT.md` before enabling production traffic.

## 6. Backups and recovery

Targets from the specification: RPO ≤ 24 h, RTO ≤ 8 h.

```bash
# SQLite online backup (safe while running with WAL)
sqlite3 /srv/winger/data/winger-connect.db ".backup '/backups/winger-$(date +%F).db'"
tar czf /backups/uploads-$(date +%F).tar.gz -C /srv/winger/data uploads
```

Restore drill (do this before launch, not during an incident):

1. Stop the app.
2. Replace `DATABASE_PATH` with the backup file and restore `uploads/`.
3. `npm run db:migrate` (safe, no-ops on already-applied migrations).
4. Start the app; verify `/`, one product page, an admin login and one order lookup.

Uploads and the database must be backed up together — order item images reference object keys.

## 7. Rollback

1. Keep the previous release directory (or container image tag).
2. Migrations are additive; if a release is rolled back, do not delete migrated tables.
3. Re-point the process to the previous build, restart, and confirm `/` plus one authenticated
   page. Restore the database only if the release corrupted data.

## 8. PostgreSQL port (recommended before scale-up)

The schema and queries were written for portability. To move:

1. Provision PostgreSQL 15+ (PostGIS if radius search is required).
2. Translate `db/migrations/*.sql`:
   - `TEXT` → `text`/`uuid`; keep money as `bigint` minor units.
   - `INTEGER` booleans → `boolean` (seed/insert sites must pass booleans).
   - Partial unique indexes (`WHERE email IS NOT NULL`) work as-is in Postgres.
   - Replace SQLite `MAX(a, b)` scalar usage in release queries with `GREATEST(a, b)`.
   - `GROUP_CONCAT` → `string_agg`.
   - `NULLS LAST` is supported; `lower(email)` indexes need `CREATE UNIQUE INDEX ... (lower(email))`.
3. Replace the driver in `src/lib/db.ts` with a pooled client (`pg` / `drizzle` / Prisma) while
   preserving the transaction boundaries in `checkout`, `settleOrderAsPaid` and `decision` flows.
4. Add `SELECT ... FOR UPDATE` on product rows (or keep the conditional update, which is already
   race-safe) and re-run `npm run test:integration` against Postgres.
5. Run a load test to the p95 targets (API < 800 ms, search < 2 s) before launch.

## 9. Object storage port

`src/lib/providers/storage.ts` exposes `saveObject`, `readObject`, `signObject`, `verifyObjectToken`,
`publicUrl`, `privateUrl`. An S3-compatible adapter must keep: separate public/private buckets,
magic-byte validation before upload, short-lived signed URLs for private objects, and no public
listing of the private bucket.

## 10. Operations runbook

| Symptom | First checks |
|---|---|
| Checkout returns 409 | Cart line sold out or reservation expired — verify product stock and reservation rows |
| Order stuck in `PENDING_PAYMENT` | Provider webhook not received or signature invalid; inspect `payment_events`, then use audited manual reconciliation |
| Seller cannot publish | Verification not approved, no image, or zero stock — API returns the specific reason |
| Admin endpoints return 403 | Admin has not enrolled TOTP (`/admin/security`) |
| Documents won't open | Signed link expired (5 minutes) — reopen from the admin page |
| Notification not delivered | `NOTIFICATION_PROVIDER=UNCONFIGURED`; messages are queued in the outbox by design |

## 11. Security checks before go-live

- [ ] `SESSION_SECRET` and `JOBS_SECRET` generated from a CSPRNG and stored in the secret manager.
- [ ] Database and uploads volume not publicly readable; no `.env*` in the build output.
- [ ] HTTPS only, HSTS at the proxy, cookies confirmed `Secure` in production.
- [ ] Admin accounts have TOTP enrolled; seeded demo accounts removed.
- [ ] `DEMO_DATA_ENABLED=false`, `DEV_PAYMENT_SIMULATION=false`.
- [ ] Payment webhook verified end to end in sandbox (signature, replay, amount mismatch).
- [ ] Restore drill completed; backups monitored.
- [ ] Error logging and uptime monitoring attached to `/` and the job endpoint.
- [ ] Privacy notice, retention and refund policy approved (D-08, D-10).

## Installing on phones

Winger Connect is an installable web app. On Android, Chrome offers "Install app"
(or "Add to Home screen") once the site is served over HTTPS; the footer also shows an
Install app button when the browser allows it. The app then opens full screen from its
own home-screen icon.

- The manifest is generated from `src/app/manifest.ts`; icons live in `public/icons`.
- `public/sw.js` is the service worker. It is registered in production builds only,
  never caches `/api/` responses or uploaded files, and shows `public/offline.html`
  when a page cannot load or the network gives no answer within 10 seconds.
- `public/offline.html` is a plain page with its styles inline, so it shows correctly
  with no network even on the first visit. It may use only `/icons/icon-192.png`,
  which the service worker caches at install.
- Bump `VERSION` in `sw.js` whenever you change `sw.js`, `public/offline.html` or any
  file in `public/icons`. Icons are not fingerprinted, so the new version is what makes
  installed phones fetch the new copies.
- `/sw.js` is served with `Cache-Control: no-cache, no-store, must-revalidate`
  (see `next.config.ts`) so updates reach installed phones on the next visit.
- The app opens in portrait (`orientation` in `src/app/manifest.ts`) because the
  screens are designed for phones. Change it to `"any"` if tablets need to rotate.
- If the app will not install, open the browser console on the phone: a failed
  service worker registration is logged there.
- iPhone users can add it from Safari's Share menu; Safari does not show an install prompt.
