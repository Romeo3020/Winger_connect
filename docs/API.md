# API guide — Winger Connect V01

Machine-readable contract: [`docs/openapi.json`](openapi.json) (OpenAPI 3.1, 45 paths, 56
operations, validated with `@redocly/cli lint`). Regenerate with `npm run openapi:generate`.

Interactive rendering (optional):

```bash
npx --yes @redocly/cli preview-docs docs/openapi.json
```

## Base

- Prefix: `/api/v1`, JSON only, HTTPS in production.
- Authentication: HttpOnly session cookie `wc_session` (issued by `/auth/login` and
  `/auth/2fa`). There is no bearer-token flow in V01.
- Mutations are Origin-checked (`SameSite=Lax` cookie + explicit Origin comparison); cross-site
  requests are rejected with `403`.

## Errors

Every failure uses one envelope:

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Only 1 of \"Tanzanite faceted stone\" remain.",
    "fields": { "quantity": "Reduce the quantity" }
  }
}
```

| Status | Codes |
|---|---|
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN` (role, ownership, origin, 2FA not enrolled) |
| 404 | `NOT_FOUND` |
| 409 | `CONFLICT`, `INSUFFICIENT_STOCK`, `INVALID_STATE` |
| 422 | `VALIDATION_FAILED`, `FILE_REJECTED` |
| 429 | `RATE_LIMITED` |
| 503 | `PROVIDER_UNCONFIGURED` |
| 500 | `INTERNAL` (no stack traces returned) |

## Money and dates

- Money fields are integer **minor units** of TZS (`amountMinor`, `priceMinor`, `grandTotalMinor`).
  `12500000` = TZS 125,000.00.
- Timestamps are UTC ISO-8601; render in `Africa/Dar_es_Salaam`.
- Paginated endpoints return `{ items|rows, total, page, pages }` and cap page size.

## Idempotency

- `POST /checkout` requires `idempotencyKey` (≥ 8 characters). Replaying the same key returns the
  original order instead of creating a second one.
- `POST /payments/{orderId}/initiate` reuses an existing INITIATED/PENDING payment for the order.
- Webhooks are idempotent by `provider_event_id`.

## Webhook contract

```
POST /api/v1/webhooks/payments/{provider}
x-winger-signature: <hex hmac-sha256 of the raw body using PAYMENT_WEBHOOK_SECRET>
Content-Type: application/json

{ "id": "evt_123", "type": "payment.succeeded",
  "reference": "provider-reference", "amount": 14500000, "currency": "TZS" }
```

Rules enforced: signature verified before parsing state changes, unknown reference rejected,
amount/currency must match the recorded payment, duplicate event ids acknowledged with
`{ "duplicate": true }` and no second state change.

## Rate limits (defaults)

| Scope | Limit |
|---|---|
| Login | 10 / 15 min per IP, 20 / 15 min per account |
| Registration | 10 / hour per IP |
| OTP resend | 5 / hour per user |
| Password reset | 5 / hour per IP |
| TOTP attempts | 10 / 15 min per user |
| Reviews | 10 / hour per user |
| Uploads | 40 / hour per user |
| Payment initiate | 20 / 15 min per user |
| Webhooks | 120 / min per IP |

Limits are database-backed and return `429` with `RATE_LIMITED`.

## Access rules worth knowing

- Orders are readable by the customer, staff, and only those sellers who have items in them.
  A seller with no items receives `403`, never a partial view.
- Listing creation requires an **approved, non-demo** seller; publishing additionally requires an
  image and available stock.
- Certificate decisions need moderator permission; admin decisions additionally require enrolled
  TOTP.
- Manual payment reconciliation is admin-only, requires a note of ≥ 15 characters, writes an
  audit entry, and is refused unless `MANUAL_RECONCILIATION_ENABLED=true` outside production.
- Admin handover confirmation (`POST /admin/seller-orders/{id}/handover`) and any delivery or
  seller-order override past a pending handover need enrolled TOTP and a written reason.
- A buyer confirming before handover must send `early: true`; the UI asks twice first.
- Only the seller, an admin, or the courier assigned on the delivery may enter a handover code.

## Local integration example

```bash
# login (cookie jar)
curl -s -c jar.txt -X POST http://localhost:3000/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"identifier":"customer@wingerconnect.demo","password":"DevCustomer!2026"}'

# search
curl -s 'http://localhost:3000/api/v1/products?q=basket&category=baskets&sort=price_asc'

# add to cart
curl -s -b jar.txt -X POST http://localhost:3000/api/v1/cart \
  -H 'content-type: application/json' -d '{"productId":"<uuid>","quantity":1}'

# checkout (server calculates totals; no client total accepted)
curl -s -b jar.txt -X POST http://localhost:3000/api/v1/checkout \
  -H 'content-type: application/json' \
  -d '{"deliveryMethod":"PICKUP","idempotencyKey":"demo-key-123456"}'
```
