---
title: "Winger Connect"
subtitle: "Software Architecture and Development Specification"
author: "Prepared from the supplied Winger Connect V01 specification and HTML preview"
date: "28 October 2026"
lang: en
---

- **Document status:** Proposed baseline for implementation planning
- **Version:** 1.0
- **Prepared on:** 28 October 2026
- **Primary launch context:** Tanzania; prices and examples use Tanzanian shillings (TZS)
- **Audience:** Product owner, software engineers, UI/UX designer, QA, DevOps, and development platforms

# 1. Executive summary

Winger Connect is intended to be a multi-vendor marketplace for independent sellers (“Wingers”) and customers. The supplied specification focuses on art, gemstones, and cultural crafts. It proposes seller verification, product and stock management, customer discovery, price breakdowns, ordering, delivery coordination, certificates, marketing tools, collaborative logistics, loyalty, bundles, and a microfinance gateway.

The supplied HTML is a **visual concept prototype**, not a complete application. It contains sample product cards and client-side behaviour for product search/filtering, a cart counter, and save/unsave hearts. It does not demonstrate persistent accounts, a database, real stock, checkout, payments, order processing, courier integration, seller verification, certificates, or finance integrations.

The recommended implementation is a **responsive web application / installable-PWA-ready frontend backed by a modular monolith API**, relational database, secure file storage, and provider adapters. This avoids premature microservices while preserving clear module boundaries for future growth.

## 1.1 Product outcomes

1. Customers can discover products from approved local sellers and understand availability and price.
2. Sellers can apply for approval, manage their products and stock, and process orders.
3. Administrators can verify sellers, moderate listings and certificates, manage orders, and review operational activity.
4. The platform can support a complete order lifecycle with a selected payment method and a defined delivery workflow.
5. The system is designed so Version 02 can add logistics hubs, shared rides, bundles, advanced marketing, loyalty, analytics, and partner-led finance without rebuilding the core.

## 1.2 Architecture principles

- **MVP first:** Make the core marketplace transaction work end to end before adding advanced features.
- **Trust is a workflow:** Verification and certificates must have status, reviewer, timestamps, and evidence; uploading a document alone is not verification.
- **Server is authoritative:** Prices, stock, permissions, order state, and payment status must be enforced by the backend, never trusted from browser state.
- **Secure by default:** Private seller documents, role and ownership checks, least privilege, audit logs, and protected payment handling.
- **Provider-neutral integrations:** Payment, SMS, maps, storage, and courier providers sit behind adapters so they can be replaced.
- **Traceable decisions:** Distinguish source requirements from recommendations and unresolved business decisions.

## 1.3 Implementation instruction

> Use this document as the source of truth for the initial build. Build only Version 01 scope first. Do not silently implement Version 02 functions, invent third-party credentials, claim a seller or certificate is verified without an approved review record, or represent mock data as live data. Where this document marks a decision as **OPEN**, record the assumption and request approval before production use.

# 2. Source review and interpretation

## 2.1 Requirements found in the PDF

The PDF identifies four personas: Winger/Seller, Customer, Administrator/Moderator, and Courier Partner. Its proposed functional areas are:

1. Regional hubs and collaborative ride-sharing.
2. Seller onboarding and verification badge/QR.
3. Real-time inventory and authenticity certificate upload.
4. Shared marketplace, seller badges, and loyalty tiers.
5. Courier booking and shipment tracking.
6. Transparent price calculation.
7. Micro-loan gateway.
8. Bundles and upselling.
9. Marketing toolkit, Product of the Day, and referrals.

It also proposes user/role access control, two-factor authentication for administrators and sellers, TLS, secure file storage, a pilot with around ten Wingers in one region, iterative improvement, and later rollout to more regions.

## 2.2 Behaviour visible in the HTML preview

The HTML provides the visual direction for:

- Winger Connect branding, hero section, and navigation.
- Search field and marketplace product cards.
- Category filters for gemstones, handmade crafts, art/decor, and bundles.
- Sample seller names, verification indicators, ratings, product prices, and price breakdowns.
- “Add to bag” actions and a bag count.
- Save/unsave heart controls.
- Promotional panels for hubs and bundles and a “how it works” section.
- Responsive layout for smaller screens.

The visible JavaScript filters static cards, increments an in-memory counter, and toggles the saved heart in the current page session. The sample products, seller verification indicators, ratings, availability, and prices are demonstration content; they must not be treated as verified real-world records.

## 2.3 Important source ambiguity to resolve

The PDF says wholesale cost is hidden from customers in one part, but its example price breakdown includes supplier/wholesale cost; the HTML also displays maker/supplier cost in a public cost breakdown. **Do not expose a seller’s confidential wholesale cost by default.** Version 01 must use an approved pricing policy that defines which price components are public. A safe default is to display final price and customer-payable charges, and show supplier/transport/service components only when the business owner explicitly approves them and the seller has consented.

# 3. Scope and release plan

## 3.1 Version 01 - Core marketplace (build first)

**Customer:**
- Browse products as a guest.
- Search by keyword and filter by category, price, location/nearby where supported, and verified-seller status.
- View product details, seller profile and public verification status.
- View public price details permitted by the approved pricing policy.
- Add products to a cart, manage quantities, and place an order.
- Select delivery or pickup where offered; enter/select delivery address.
- View order history and order status.
- Save favourite products with a registered account.
- Submit a rating/review after an eligible order has been delivered (recommended in V1 because trust is central to the source concept).

**Winger / Seller:**
- Register/login using an agreed phone/email flow; verify phone via OTP.
- Submit seller profile, location/address, required shop photos, government/business documents, and contact details.
- View application status and admin decision.
- Manage seller profile and shop information after approval.
- Create/edit/deactivate product listings, categories, descriptions, SKU, images, prices, quantity, and stock status.
- Upload product authenticity documents; see whether each document is pending review, approved, or rejected.
- View and process orders belonging to that seller only.
- Update allowed order fulfilment statuses and view basic sales/order summaries.

**Administrator / Moderator:**
- Secure admin login with second factor.
- Review seller applications and documents; approve, reject, or request changes with a reason.
- Review certificates and set status separately from “file uploaded”.
- Manage users, categories, listings, order exceptions, complaints, and basic operational settings.
- View order/payment/delivery status for support purposes, subject to permissions.
- See audit events for sensitive operations.

**Platform / operations:**
- Role-based access control and seller/customer data isolation.
- Database-backed products, inventory, carts, orders, reviews, and verification records.
- One selected payment provider (or another explicitly approved payment workflow); payment webhooks must be verified and idempotent.
- Basic delivery workflow that can be operated manually by an authorized admin/seller if no courier API is selected.
- Transactional notifications through one selected SMS/email provider, or a clearly documented manual fallback during pilot.
- Secure product images and private verification documents.
- Basic logs, error monitoring, backups, and staging/production environments.

## 3.2 Version 01 exclusions unless explicitly approved

- In-app stored-value wallet or holding customer funds.
- Automated multi-provider courier rate shopping and label generation.
- Regional micro-warehouses and hub inventory.
- Collaborative ride offers / ride payments.
- Automated lender scoring, loan approvals, or loan disbursement.
- Automatic WhatsApp/Facebook posting.
- Complex loyalty points, paid featured placement, and configurable tier benefits.
- Large-scale data warehouse or microservices.

These exclusions are recommended to control launch scope; the PDF describes many of them as part of the longer-term product vision.

## 3.3 Version 02 - Growth and ecosystem features

1. Hub locator, hub inventory, and check-in/check-out of stock at hubs.
2. Collaborative “Ride Available / Need Ride” feed with origin, destination, time, seats, and agreed cost-sharing workflow.
3. Courier integrations for service quotes, tracking events, and shipping-label generation where partners provide APIs.
4. Bundle builder for 2-5 products, adjustable discounts, component stock checks, and “add all to cart”.
5. Loyalty tiers and evidence-based seller/customer badges; keep threshold values configurable rather than hard-coded.
6. Marketing toolkit templates, share links, referrals, conversion tracking, and assisted Product of the Day posts.
7. Advanced seller analytics for sales, margins, inventory and best sellers.
8. Microfinance gateway integrated with confirmed, suitable lending partners. The lender, not Winger Connect, must own lending decisions unless a reviewed legal/business model explicitly states otherwise.
9. More payment/courier providers, more regions, and additional languages/localisation as validated.

# 4. Recommended technology architecture

The stack below is a recommendation, not a fact specified by the source files. It can be adapted to the development platform’s supported technologies as long as the security, data, and workflow requirements are retained.

| Layer | Recommended baseline | Purpose |
|---|---|---|
| Web frontend | Next.js + TypeScript; responsive UI; PWA-ready | Customer storefront, seller portal, admin portal |
| Backend | NestJS + TypeScript REST API | Business rules, validation, permissions, integrations |
| API contract | OpenAPI/Swagger | Contract for frontend, integration and testing |
| Database | PostgreSQL | Durable relational records and transactions |
| Geospatial search | PostgreSQL/PostGIS | Nearby seller search, radius filters, future hub locations |
| Data access | Prisma ORM or equivalent migrations-first ORM | Typed data access and controlled schema changes |
| File storage | S3-compatible object storage | Product images, verification documents and certificates |
| Background jobs | Managed queue or Redis + BullMQ when needed | Notifications, retries, reports and scheduled tasks |
| Authentication | Secure server sessions or short-lived tokens with secure refresh strategy | Login, session security, OTP and role checks |
| Testing | Unit + integration + end-to-end browser tests | Validate business rules and user flows |
| Delivery | Containerised build and CI/CD pipeline | Repeatable staging and production deployments |

**Architecture style:** modular monolith. One backend deployment with strict internal module boundaries is recommended for V1. Do not split into microservices at launch unless clear scale, organisational, or integration needs justify the added operational cost.

![System context architecture](winger_architecture_assets/system_context.png)

![Version 01 component architecture](winger_architecture_assets/component_architecture.png)

## 4.1 Main runtime components

1. **Web application:** Responsive customer marketplace, seller workspace, and admin workspace. Every protected page must also be protected by server-side authorization.
2. **REST API:** The single authoritative entry point for client operations. Validate payloads, enforce role and ownership checks, apply rate limits, and return consistent error responses.
3. **Application modules:** Identity, sellers/verification, catalogue/inventory, discovery, cart/orders, payments, delivery, trust/reviews, notifications, and administration/audit.
4. **PostgreSQL:** Stores transactional data and relational constraints. Use database transactions for stock reservation, order creation, and payment state updates.
5. **Object storage:** Stores product images and documents. Verification documents and certificates awaiting approval must not be public. Issue short-lived signed links only when authorized.
6. **Background jobs:** Use for non-blocking SMS/email, retries, report generation and scheduled actions. Business-critical order/payment state must not depend solely on a background job completing.
7. **External provider adapters:** Isolate payment, SMS/email, maps/geocoding, and courier integrations behind interfaces. All credentials must be stored in server-side secrets, never frontend code.

## 4.2 System context diagram

```mermaid
flowchart LR
  C[Customer] --> WEB[Responsive Web App]
  S[Winger / Seller] --> WEB
  A[Administrator] --> WEB
  WEB --> API[REST API - Modular Monolith]
  API --> DB[(PostgreSQL + PostGIS)]
  API --> OBJ[Private Object Storage]
  API --> JOB[Background Job Queue]
  JOB --> MSG[SMS / Email Provider]
  API <--> PAY[Payment Provider - TBD]
  API <--> MAP[Maps / Geocoding - TBD]
  API <--> SHIP[Courier Provider - optional in V1]
```

# 5. Application modules and responsibilities

| Module | Responsibilities | V1 status |
|---|---|---|
| Identity & access | Registration, login, OTP, sessions, roles, account state, password reset | Required |
| Winger profile & verification | Seller application, evidence, review, decision, public badge | Required |
| Catalogue | Categories, product data, images, seller ownership, listing status | Required |
| Inventory | Available quantity, reservation/decrement, stock history, sold-out state | Required |
| Search & discovery | Keyword, category, price, verified seller, location filters, pagination | Required |
| Pricing | Final price, approved public breakdown, price snapshot at order time | Required |
| Cart & checkout | Cart lines, quantity validation, totals, address and delivery option | Required |
| Orders | Order creation, seller grouping, status transitions, cancellation/refund records | Required |
| Payments | Payment intent, provider reference, webhook verification, reconciliation | Required with selected method |
| Delivery | Pickup/delivery details, service choice, manual status updates, tracking reference | Basic V1; automation later |
| Trust & reviews | Ratings and reviews limited to eligible completed orders; certificate review | Required/basic |
| Notifications | OTP, application decisions, order/payment/delivery updates | Required for key events |
| Administration | Seller moderation, catalogue/order support, settings, operational views | Required |
| Audit & reporting | Sensitive-action log and basic activity summaries | Required |
| Bundles, loyalty, referrals | Bundle rules, points/tiers, campaign attribution | Version 02 |
| Hubs and shared rides | Hub stock, ride offers and participants | Version 02 |
| Finance gateway | Partner applications/status updates | Version 02, partner-dependent |

## 5.1 Proposed screen and route map

The routes below are a recommended navigation structure for implementation. Exact route syntax may change to match the selected frontend framework, but the user journeys and permission boundaries should remain.

**Customer storefront**
- `/` - Landing page matching the supplied HTML concept: search, featured products, categories, seller trust cues, bundles promotion, and “how it works”.
- `/marketplace` - Search results with category, price, location (when available), and verified-seller filters; sorting and pagination.
- `/products/{slug}` - Product images, description, seller profile link, availability, approved public price details, certificate status, and add-to-cart action.
- `/sellers/{slug}` - Public seller profile, approved verification badge, shop details, active products, and eligible reviews.
- `/cart` and `/checkout` - Cart review, current price/stock validation, address/delivery choice, final total, and payment handoff.
- `/account/orders`, `/account/orders/{id}` - Customer order history and allowed status details.
- `/account/saved` and `/account/profile` - Saved products, contact details, addresses, and account settings.

**Winger / seller workspace**
- `/seller/onboarding` - Seller profile, location, required photos/documents, and submission.
- `/seller/verification` - Current application status, requested changes, and review outcome.
- `/seller/dashboard` - Order summary, low-stock indicators, and quick actions.
- `/seller/products` and `/seller/products/new` - Catalogue management, stock quantity/status, pricing, images, and certificate upload.
- `/seller/orders` and `/seller/orders/{id}` - Seller-scoped orders and fulfilment actions.
- `/seller/profile` - Public shop details and contact/location settings.
- `/seller/reports` - Basic order and sales summaries in V1; expanded analytics in Version 02.

**Admin / moderation workspace**
- `/admin/dashboard` - Operational overview and pending work queues.
- `/admin/seller-applications` - Review, approve, reject, or request changes to verification cases.
- `/admin/certificates` - Review uploaded certificates and set explicit status.
- `/admin/products`, `/admin/orders`, `/admin/users` - Moderation and support tools with permission checks.
- `/admin/settings` and `/admin/audit-logs` - Approved configurable settings and privileged-action history.

These routes are not present as functioning pages in the supplied HTML; they are proposed as the build structure needed to support the PDF workflows.

# 6. Core workflows

## 6.1 Seller registration and verification

1. Seller creates an account and verifies their phone number.
2. Seller completes the profile and uploads required evidence.
3. The backend creates a verification case with status `PENDING`.
4. The seller can browse the marketplace but cannot publish products until approved (recommended policy).
5. An authorized administrator reviews each document and the application.
6. The administrator records `APPROVED`, `REJECTED`, or `CHANGES_REQUESTED`, with reviewer, timestamp, and reason.
7. Only an approved seller receives the public verified badge and permission to publish listings.
8. Rejected or expired verification can be revoked; badge visibility and seller selling permissions must update immediately.

**Acceptance rule:** `is_verified` must not be a client-editable field. Public verified status must be computed from a valid, approved verification record.

## 6.2 Product listing and stock management

1. Approved seller creates a product with category, title, description, SKU, images, price, and quantity.
2. Backend validates required fields, price values, image/file types, and seller ownership.
3. Stock is persisted as an integer quantity; status is derived or maintained consistently (`IN_STOCK`, `RESERVED`, `SOLD_OUT`, `INACTIVE`).
4. When stock reaches zero, the product must not be purchasable and should display sold out.
5. Stock changes should create inventory movement records (who changed it, from/to quantity, reason, timestamp) to support investigations.
6. Product edits and stock updates must not affect existing order price/quantity snapshots.

## 6.3 Browse, cart, checkout and order creation

1. Customer browses public, active listings. Search results are paginated and show live availability where possible.
2. Cart contents are stored server-side for authenticated users. Guest carts may be held in the browser and reconciled after login, but checkout must be server-validated.
3. On checkout, backend re-fetches product prices and stock, validates delivery coverage and selected address, then calculates totals. Never trust client-submitted totals.
4. Recommended model: one customer `Order` may contain one or more seller fulfilment groups (`SellerOrder`). Each seller group has its own fulfilment status and seller visibility. This supports multi-seller cart use without giving a seller access to another seller’s items.
5. Reserve stock transactionally for a defined short period while payment is pending. Expire reservations automatically if payment is not completed; avoid indefinite stock locks.
6. Create a durable order price snapshot: product name, unit price, quantity, fees, discount, delivery cost, currency, and final total at order time.
7. Initiate the chosen payment flow and record provider reference. Set `PAID` only after a verified provider response/webhook or approved manual reconciliation.
8. Notify customer and relevant seller(s); seller accepts or rejects within an agreed policy.

## 6.4 Payment lifecycle

Recommended states: `INITIATED`, `PENDING`, `SUCCEEDED`, `FAILED`, `CANCELLED`, `REFUND_PENDING`, `REFUNDED`, `PARTIALLY_REFUNDED`.

- Use a provider adapter; the specific provider and payment methods remain **OPEN**.
- Verify webhook signatures using the provider’s official method.
- Make webhook processing idempotent using provider event IDs and/or transaction reference uniqueness.
- Never mark an order paid based only on a browser redirect or client callback.
- Do not store full card numbers or CVV. Prefer provider-hosted/tokenised payment collection.
- V1 must not create an in-app stored-value wallet unless it is separately designed and approved.
- Define seller payout/settlement, refunds, chargebacks, reconciliation and fees before production. The source documents do not specify these policies.

## 6.5 Delivery lifecycle

V1 should support a usable manual workflow if a courier API is not yet selected:

`NOT_REQUIRED / PICKUP` -> `AWAITING_ASSIGNMENT` -> `BOOKED` -> `PICKED_UP` -> `IN_TRANSIT` -> `OUT_FOR_DELIVERY` -> `DELIVERED`

Exceptional states: `FAILED_ATTEMPT`, `CANCELLED`, `RETURN_TO_SELLER`, `LOST`, `DAMAGED`.

Each transition records actor, timestamp, optional note, and optional tracking reference. Only authorized roles may change the state. A manual status update must be clearly represented as manually entered, not as a live courier API event.

## 6.6 Certificate and authenticity workflow

1. Seller uploads certificate PDF/JPG, certificate number, issuer/lab or artisan, issue date, and related product.
2. Files remain private until they pass validation and the business decides whether the public can view them.
3. Admin marks the record `PENDING_REVIEW`, `APPROVED`, `REJECTED`, or `EXPIRED`.
4. The UI must distinguish “certificate uploaded” from “certificate reviewed/verified”.
5. Public viewing should use a controlled file route or expiring link. Any public assertion of authenticity must describe the scope of the check and not imply more than was verified.

# 7. Data architecture

## 7.1 Data model principles

- Use UUIDs or another stable, non-sequential public identifier for records exposed in APIs.
- Store money as integer minor units or fixed-precision decimal values, never floating point; store currency (`TZS`) explicitly.
- Use UTC timestamps in the database and render local time for `Africa/Dar_es_Salaam` in the UI.
- Use foreign keys, unique constraints, check constraints, and database transactions for integrity.
- Soft-delete or deactivate sellable records where audit/order history must remain intact.
- Keep sensitive verification documents separate from public product imagery.
- Snapshot prices and product descriptions into order items so history does not change if a listing is later edited.

## 7.2 Version 01 entities

| Entity | Key fields (indicative) | Notes |
|---|---|---|
| `users` | `id`, `full_name`, `email`, `phone`, `password_hash` or auth-provider ID, `status`, timestamps | User identity; no plain-text passwords |
| `user_roles` | `user_id`, `role` | Roles: customer, winger, admin, support; allow a user to have more than one role only if approved |
| `customer_profiles` | `user_id`, profile fields | Optional customer-specific data |
| `addresses` | `id`, `user_id`, label, address text, latitude, longitude, delivery instructions | Private to owner and permitted order staff |
| `winger_profiles` | `id`, `user_id`, shop_name, description, location, public_contact, status | Business profile distinct from login identity |
| `verification_cases` | `id`, `winger_id`, `status`, `submitted_at`, `reviewed_by`, `reviewed_at`, `decision_reason` | Do not rely on a single mutable `verified` boolean alone |
| `verification_documents` | `id`, `case_id`, `document_type`, `object_key`, status, reviewer, timestamps | Private file references only |
| `categories` | `id`, `name`, `slug`, `parent_id`, `is_active` | Use configurable category records |
| `products` | `id`, `winger_id`, `category_id`, `sku`, `slug`, title, description, status, price, currency | Seller-owned listing |
| `product_images` | `id`, `product_id`, `object_key`, sort_order, alt_text | Publicly accessible through controlled/CDN URLs after approval |
| `inventory_movements` | `id`, `product_id`, quantity_delta, reason, actor_id, created_at | Audit stock changes; current quantity may be cached on product/inventory row |
| `authenticity_certificates` | `id`, `product_id`, object_key, issuer, certificate_no, issued_at, status, reviewed_by | Upload is not equivalent to verification |
| `wishlists` / `wishlist_items` | owner, product, created_at | Requires authenticated owner check |
| `carts` / `cart_items` | customer/session, product, quantity | Cart is not authoritative for prices or stock |
| `orders` | `id`, `customer_id`, status, currency, subtotal, fees, delivery_total, discount_total, grand_total, timestamps | Customer-level checkout record |
| `seller_orders` | `id`, `order_id`, `winger_id`, status, fulfilment totals | Isolates order fulfilment for each seller |
| `order_items` | `id`, `seller_order_id`, `product_id`, product/title snapshot, unit-price snapshot, quantity, totals | Snapshot is immutable after order confirmation except documented adjustments |
| `payments` | `id`, `order_id`, provider, provider_reference, amount, currency, status, timestamps | Provider refs must be unique where appropriate |
| `payment_events` | `id`, provider, provider_event_id, signature_valid, payload_ref, processed_at | Store minimal necessary metadata; idempotent processing |
| `deliveries` | `id`, `seller_order_id`, method, address snapshot, courier, tracking_ref, status | May be manual in Version 01 |
| `delivery_events` | `id`, `delivery_id`, status, actor, source, note, occurred_at | Source = manual / provider webhook / admin |
| `reviews` | `id`, `order_item_id`, `customer_id`, `rating`, comment, moderation_status | Permit only eligible verified-purchase reviews |
| `notifications` | `id`, `user_id`, channel, template_key, status, sent_at, provider_ref | Avoid storing unnecessary sensitive content |
| `audit_logs` | `id`, `actor_id`, action, entity_type, entity_id, metadata, timestamp | Log privileged changes without logging passwords/secrets |
| `app_settings` | key, value, updated_by, updated_at | Admin-controlled settings; secrets do not belong here |

## 7.3 Version 02 entities

- `hubs`, `hub_inventory`, `hub_inventory_movements`.
- `ride_offers`, `ride_participants`, `ride_events`.
- `bundles`, `bundle_items`, `bundle_price_rules`.
- `loyalty_accounts`, `loyalty_transactions`, `loyalty_tier_rules`.
- `referrals`, `referral_attributions`, `referral_rewards`.
- `marketing_campaigns`, `marketing_assets`, `scheduled_posts`.
- `finance_partners`, `loan_applications`, `loan_status_events` (only required partner-approved fields; lender remains system of record for the loan).
- `courier_partners`, `courier_rate_cards`, `courier_webhook_events` if automated integrations are added.

## 7.4 Logical relationship diagram

![Core data relationships overview](winger_architecture_assets/erd_overview.png)

```mermaid
erDiagram
  USERS ||--o| WINGER_PROFILES : owns
  USERS ||--o{ ADDRESSES : saves
  WINGER_PROFILES ||--o{ VERIFICATION_CASES : submits
  VERIFICATION_CASES ||--o{ VERIFICATION_DOCUMENTS : includes
  WINGER_PROFILES ||--o{ PRODUCTS : lists
  CATEGORIES ||--o{ PRODUCTS : categorises
  PRODUCTS ||--o{ PRODUCT_IMAGES : has
  PRODUCTS ||--o{ AUTHENTICITY_CERTIFICATES : supports
  PRODUCTS ||--o{ INVENTORY_MOVEMENTS : records
  USERS ||--o{ ORDERS : places
  ORDERS ||--o{ SELLER_ORDERS : groups
  WINGER_PROFILES ||--o{ SELLER_ORDERS : fulfils
  SELLER_ORDERS ||--o{ ORDER_ITEMS : contains
  PRODUCTS ||--o{ ORDER_ITEMS : snapshots
  ORDERS ||--o{ PAYMENTS : has
  SELLER_ORDERS ||--o{ DELIVERIES : ships
  DELIVERIES ||--o{ DELIVERY_EVENTS : records
  USERS ||--o{ REVIEWS : writes
```

## 7.5 Inventory and concurrency requirements

Prevent overselling when two customers attempt to purchase the last item at the same time. Use a transaction and row-level locking or conditional stock update. If payment is pending, use expiring reservations. On payment success, convert reservation to sale; on failure/timeout, release it. The backend must reject checkout if available quantity is below requested quantity.

# 8. API design

## 8.1 API standards

- Prefix all endpoints with `/api/v1`.
- Use JSON for ordinary API requests/responses and HTTPS only.
- Publish an OpenAPI specification.
- Use server-side validation; return consistent errors with `code`, `message`, and optional field errors.
- Paginate list endpoints and cap page size.
- Apply rate limits to login, OTP, search abuse, reviews, uploads, and checkout.
- Use idempotency keys for payment initiation and other retry-sensitive actions.
- Use role and resource-ownership checks on every protected endpoint.
- Never expose internal storage keys, provider secrets, raw exception traces, or private identity documents.

## 8.2 Suggested Version 01 routes

| Method and route | Purpose | Access |
|---|---|---|
| `POST /api/v1/auth/register` | Create account | Public |
| `POST /api/v1/auth/login` | Start session | Public / rate-limited |
| `POST /api/v1/auth/otp/verify` | Verify phone | Public / rate-limited |
| `POST /api/v1/auth/password/reset` | Start/reset account recovery | Public / rate-limited |
| `GET /api/v1/products` | Search and filter public listings | Public |
| `GET /api/v1/products/{slug}` | Product detail | Public |
| `GET /api/v1/sellers/{slug}` | Public seller profile and verification status | Public |
| `POST /api/v1/seller/applications` | Submit seller application | Authenticated user |
| `GET /api/v1/seller/me` | Seller workspace/profile | Seller only |
| `POST /api/v1/seller/products` | Create product | Approved seller |
| `PATCH /api/v1/seller/products/{id}` | Edit owned product | Owning seller |
| `PATCH /api/v1/seller/products/{id}/inventory` | Update stock | Owning seller |
| `POST /api/v1/files/upload-url` | Get permitted signed upload URL | Authenticated; file type/size policy enforced |
| `GET /api/v1/cart` | Get current cart | Authenticated customer |
| `POST /api/v1/cart/items` | Add/update cart item | Authenticated customer |
| `POST /api/v1/checkout` | Revalidate stock/prices and create pending order | Authenticated customer |
| `GET /api/v1/orders` | List own orders | Customer / seller-scoped views |
| `GET /api/v1/orders/{id}` | View authorized order | Owner/fulfilment seller/admin by permission |
| `POST /api/v1/orders/{id}/cancel` | Request cancellation under policy | Authorized order owner/admin |
| `POST /api/v1/payments/{orderId}/initiate` | Start payment | Order customer / authorized system action |
| `POST /api/v1/webhooks/payments/{provider}` | Payment provider callback | Provider signature validation required |
| `PATCH /api/v1/seller-orders/{id}/status` | Update fulfilment stage | Owning seller / authorized staff |
| `PATCH /api/v1/deliveries/{id}/status` | Manual delivery status update | Seller/admin/courier role as configured |
| `POST /api/v1/products/{id}/reviews` | Add review for eligible purchase | Verified buyer |
| `GET /api/v1/admin/seller-applications` | Queue of applications | Admin/moderator |
| `POST /api/v1/admin/seller-applications/{id}/decision` | Approve/reject/request changes | Authorized admin |
| `POST /api/v1/admin/certificates/{id}/decision` | Review certificate | Authorized admin |
| `GET /api/v1/admin/audit-logs` | Audit trail view | Specifically permissioned admin |

These are proposed route names, not routes already implemented in the HTML.

## 8.3 Example checkout contract

Request:

```json
{
  "addressId": "uuid",
  "deliveryMethod": "DELIVERY",
  "customerNote": "Call on arrival",
  "idempotencyKey": "client-generated-unique-value"
}
```

The backend must load cart items, prices and inventory from the database, validate delivery options, calculate the amount, reserve stock transactionally, and create an order in `PENDING_PAYMENT`. It must not accept a client-provided `grandTotal` as authoritative.

Response (illustrative):

```json
{
  "orderId": "uuid",
  "status": "PENDING_PAYMENT",
  "currency": "TZS",
  "amountDue": 126000,
  "paymentNextStep": "INITIATE_PROVIDER_CHECKOUT"
}
```

The amount is an example derived from the PDF's pricing example, not an agreed live product price or a confirmed pricing policy.

# 9. Permissions and security

## 9.1 Role matrix

| Capability | Guest | Customer | Winger | Admin / Moderator | Courier role |
|---|---:|---:|---:|---:|---:|
| Browse active public products | Yes | Yes | Yes | Yes | Limited |
| Add to cart / place order | No | Yes | Only as customer if enabled | No by default | No |
| Manage own profile/address | No | Yes | Yes | Support-only if authorised | Own profile if used |
| Submit seller application | No | Optional | Yes | No | No |
| Manage own products/inventory | No | No | Approved seller only | Moderation-only | No |
| View own customer orders | No | Yes | Only seller fulfilment data for own seller orders | Support scope | Assigned shipments only |
| Decide seller verification | No | No | No | Explicit verification permission | No |
| Review certificate | No | No | No | Explicit moderation permission | No |
| Update assigned delivery events | No | No | Limited/manual where permitted | Yes, if permitted | Assigned shipments only |
| View all audit/financial data | No | No | No | Separate permission, not all admins by default | No |

## 9.2 Security controls

- Use TLS/HTTPS for all traffic.
- Store passwords using a modern password hashing algorithm (Argon2id or bcrypt with reviewed parameters); never store plain-text passwords.
- Use secure, HttpOnly, SameSite cookies for browser sessions where applicable; do not keep long-lived authentication tokens in localStorage.
- Require second-factor verification for admins and sellers, matching the PDF requirement. Confirm whether SMS OTP is the chosen method and consider rate limits and account recovery controls.
- Apply server-side authorization, including object-level ownership checks. Never rely only on hiding buttons in the frontend.
- Validate file type, size, extension, and content where possible. Scan uploads where supported. Keep ID documents private and use signed, time-limited access links.
- Keep API keys and payment credentials in a managed secret store or server-side environment secrets.
- Verify payment/courier webhook signatures and implement replay protection/idempotency.
- Use audit logs for seller approval, certificate decisions, role changes, order cancellation, refunds, and changes to fees.
- Minimise sensitive data collection and define retention/deletion rules with legal review appropriate to Tanzania.
- Do not calculate or display a credit score or loan eligibility until a reviewed partner, data basis, and lawful operating model are agreed.

# 10. Integrations

| Integration | V1 requirement | Provider status | Rules |
|---|---|---|---|
| Payment / mobile money / card | One approved method for checkout | **OPEN** | Provider adapter, signed webhooks, idempotency, reconciliation, refunds/payout process |
| SMS/email | OTP and key transaction notices | **OPEN** | Use templates, delivery status, retries, safe OTP expiry/rate limits |
| Maps/geocoding | Basic seller/customer location capture; nearby search if included | **OPEN** | Keep maps provider replaceable; allow typed address fallback |
| Object storage | Product images and private seller/certificate files | Select provider | Private buckets for sensitive files, signed URLs, size limits |
| Courier API | Not required if V1 uses manual fulfilment | **OPEN** | Manual status must be explicit; add provider adapter later |
| Microfinance | Not in V1 | Partner not selected | Version 02 only, with partner and legal review |
| WhatsApp/social sharing | Manual share-link capability may be used | **OPEN** | Do not promise automated posting until platform/API requirements are confirmed |

## 10.1 Provider adapter rule

Business modules should call internal interfaces such as `PaymentProvider`, `NotificationProvider`, `GeocodingProvider`, and `CourierProvider`. Provider-specific request/response details must remain inside adapters. This allows the company to change vendors without rewriting order or seller business logic.

# 11. Non-functional requirements

These are proposed acceptance targets for the first release and should be checked against budget and hosting choice before contract sign-off.

| Area | Proposed requirement |
|---|---|
| Responsive usability | Key customer/seller/admin workflows usable on current desktop and mobile browsers; layouts adapt to small screens |
| Performance | Typical API requests under 800 ms at p95 under agreed pilot load, excluding delays from external providers; product search results under 2 seconds at p95 |
| Availability | Initial target 99.5% monthly service availability after public launch, excluding announced maintenance and provider outages defined in SLA |
| Integrity | Checkout, inventory reservation, payment update, and refund records use database transactions/idempotent processing where appropriate |
| Security | No known critical/high vulnerabilities at release; dependencies scanned; secrets excluded from repository and browser bundle |
| Backup/recovery | Automated database backups; verify restore procedure before launch; proposed initial RPO <= 24 hours and RTO <= 8 hours |
| Observability | Centralised error logs, API error rates, checkout failures, payment webhook failures, and delivery exceptions monitored |
| Accessibility | Semantic HTML, keyboard navigation, visible focus, form labels, adequate contrast, useful validation messages |
| Localisation | Store currency and timezone rules centrally; prepare UI strings for English and Kiswahili if confirmed for pilot |
| Maintainability | Type checking, linting, database migrations, automated tests, OpenAPI contract and basic developer setup documentation |
| Data protection | Least-privilege access, private sensitive uploads, audit trail and approved data-retention policy |

# 12. Environments, deployment and operations

## 12.1 Environments

- **Local development:** Synthetic/test data only; no production credentials.
- **Staging:** Mirrors production configuration as far as practical; separate database, storage bucket and payment sandbox credentials.
- **Production:** Restricted access, managed secrets, backups, monitored releases, and no use of demo accounts or sample products unless explicitly labelled.

## 12.2 CI/CD baseline

1. Pull request triggers formatter/linter, type checks, unit tests, dependency/security scan, and build.
2. Integration tests run against a test database and stubbed providers.
3. Approved change deploys to staging, applies reviewed database migrations, and runs smoke tests.
4. Production deployment requires explicit approval, migration plan, backup check, and rollback procedure.
5. Production secrets are injected by the hosting environment and never committed to source control.

## 12.3 Monitoring and support

Track errors and latency by endpoint; failed login/OTP rates; seller application backlog; low/invalid stock incidents; checkout conversion/failure; payment webhook retries; delivery exceptions; notification failures; and refund/cancellation counts. Exclude passwords, OTPs, full ID values, and payment secrets from logs.

# 13. Testing strategy and release acceptance

## 13.1 Required testing layers

- **Unit tests:** price calculation, inventory availability, order state transitions, verification permissions, role/ownership guards.
- **Integration tests:** database constraints, checkout transaction, payment webhook signature/idempotency, notification job, signed upload/download behaviour.
- **End-to-end tests:** seller applies and is approved; seller adds a product; customer searches, adds to cart, pays in sandbox and receives order status; seller updates fulfilment; admin reviews certificate; unauthorized seller cannot access another seller's data.
- **Security tests:** access-control matrix, upload validation, rate limiting, session handling, webhook forgery/replay, dependency audit.
- **Operational tests:** backup restore, deployment rollback, failure/retry of external provider, and staging smoke test.

## 13.2 Definition of Done for V1

- All V1 scope features are implemented or explicitly marked not in scope by the product owner.
- Every protected API endpoint has server-side authentication/authorization and automated access tests.
- Demo/static sample data is removed or clearly marked as sample; no sample verification badge appears as a real reviewed seller.
- Order totals are calculated on the server and stored as immutable snapshots.
- Stock cannot go negative under concurrent checkout tests.
- Payment status changes only through verified provider events or an audited, authorized manual reconciliation flow.
- Seller/customer data is isolated correctly in UI and API responses.
- Key order/application notifications work through the selected provider or the agreed pilot fallback.
- Privacy, cancellation, delivery, dispute, refund, seller payout, and certificate-review policies are documented and approved.
- Staging acceptance test is signed off, production backup/restore tested, and known issues recorded.

# 14. Pilot plan

The PDF recommends an initial pilot with around ten Wingers in one region, using training and feedback to improve workflows before expansion. Use the first pilot to test the complete transaction—not merely app registrations.

Recommended pilot sequence:

1. Agree the initial product category, geographic coverage, seller eligibility and fulfilment policy.
2. Recruit approximately ten committed Wingers and onboard their real listings with permission.
3. Train sellers on stock updates, order handling, and certificate rules.
4. Run end-to-end test orders and then controlled real orders after payment, privacy, refund and fulfilment policies are approved.
5. Measure completed orders, stock accuracy, payment success, delivery time/cost, cancellations, repeat customers, seller retention, support load, and contribution margin per order.
6. Fix the largest operational issues before expanding to additional regions or launching Version 02.

Do not use the proposed incentive amounts or example credit thresholds in the PDF as final values without business approval and unit-economics analysis.

# 15. Decisions required before production

The current files do not resolve the following. Record answers in a product decision log before enabling relevant production functions.

| ID | Decision | Recommended default pending approval |
|---|---|---|
| D-01 | Is the initial release responsive web/PWA, native mobile app, or both? | Responsive web first, because the supplied prototype is HTML; confirm requirement |
| D-02 | Which product category and launch geography are in the pilot? | Narrow scope with a small set of committed Wingers in one region |
| D-03 | Which payment provider/method is used? | Select one provider and complete sandbox testing before launch |
| D-04 | How are sellers paid, and who bears payment fees/refunds/chargebacks? | Document a reconciliation and settlement process; no wallet in V1 |
| D-05 | Can customers check out items from multiple sellers in one order? | Data model supports seller-level fulfilment groups; decide UX and settlement policy |
| D-06 | What price components are public? | Display final payable price; hide wholesale cost unless specifically approved |
| D-07 | What is the delivery model at launch? | Manually coordinated delivery/pickup with documented responsibility and status updates |
| D-08 | What cancellation, return, refund, dispute and lost/damaged-goods policies apply? | Written policies required before public transactions |
| D-09 | What makes a seller/certificate “verified”? Who checks it? | Document evidence, review checklist, scope, expiry, and revocation process |
| D-10 | Which identity documents must be collected and how long are they retained? | Collect minimum necessary information; obtain local legal/privacy review |
| D-11 | Which notifications and languages are required? | Confirm SMS/email provider and English/Kiswahili rollout approach |
| D-12 | What is the platform commission and who funds discounts/referral rewards? | Set configurable rates; model order contribution margin before launch |
| D-13 | Are ratings/reviews required in initial release? | Allow only reviews linked to completed orders; moderate abuse |
| D-14 | Which courier and finance partners have signed agreements? | Treat all unconfirmed providers as absent; use manual delivery in V1 |
| D-15 | What is the budget, delivery date, hosting owner, domain owner, and source-code owner? | Confirm ownership and access before development begins |

# 16. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Scope creep from attempting every PDF feature at once | Late launch, cost overruns | Lock V1 scope; create separate V2 backlog |
| Mock data mistaken for real verification or stock | Loss of customer trust | Remove or mark demo data; server-backed status and audit trail |
| Exposing wholesale cost unintentionally | Seller complaints and commercial harm | Pricing policy and role-based field visibility |
| Stock overselling | Cancellations and poor trust | Transactional reservation and concurrency tests |
| Payment callback spoofing or duplication | Incorrect order/payment state | Verified signatures, idempotency and reconciliation |
| Sensitive ID document exposure | Privacy and security incident | Private bucket, signed URLs, least privilege, retention controls |
| Delivery process unreliable | Poor customer experience | Start in a bounded service area and document manual workflow |
| Unlicensed or unclear lending model | Legal and financial exposure | Version 02 only; use a reviewed partner-led integration |
| Incentives exceed platform margin | Growth with negative contribution margin | Measure costs and contribution by completed order |
| Provider dependency or outage | Checkout/notification interruptions | Adapters, timeouts, retries, clear pending states and manual fallback where safe |

# 17. Instructions for a development platform / implementation agent

Use this as a build brief:

1. Inspect this entire specification before creating code. Treat the supplied HTML as a visual reference, not as the backend implementation.
2. Build the Version 01 scope only. Create a working database-backed application with customer, winger and admin roles.
3. Use the recommended modular architecture unless the platform cannot support it; if a technology is unsupported, record the replacement and preserve the same domain boundaries and security controls.
4. Implement database migrations and seed only clearly labelled demo data. Never seed demo sellers as truly verified.
5. Implement authentication, phone verification and server-side role/ownership checks before protected workflows.
6. Implement product catalogue, inventory, price calculation, cart, checkout, orders, payment adapter, basic delivery, certificate review, notifications and administration.
7. Write unit, integration and end-to-end tests for the workflows and access-control rules in this specification.
8. Do not hard-code provider credentials or create fake integrations. Use environment variables and provider sandbox modes; mark a provider as unconfigured until the owner supplies credentials and business approval.
9. Before release, provide: source code, README, architecture diagram, ERD, OpenAPI spec, environment variable sample with placeholder values, migrations, test report, deployment guide, and a list of decisions still marked OPEN.
10. Do not claim production-ready payments, SMS, courier, maps, QR verification, automated social posting, or loans unless the corresponding provider integration has been configured and tested end to end.

# Appendix A. Environment variable examples

Use placeholders only; do not put real secrets into documentation or source control.

```dotenv
NODE_ENV=development
WEB_BASE_URL=http://localhost:3000
API_BASE_URL=http://localhost:4000
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/winger_connect
SESSION_SECRET=REPLACE_WITH_SECRET_FROM_SECRET_MANAGER
OBJECT_STORAGE_ENDPOINT=REPLACE_WITH_PROVIDER_ENDPOINT
OBJECT_STORAGE_BUCKET_PUBLIC=winger-public-assets
OBJECT_STORAGE_BUCKET_PRIVATE=winger-private-documents
OBJECT_STORAGE_ACCESS_KEY=REPLACE_WITH_SECRET
OBJECT_STORAGE_SECRET_KEY=REPLACE_WITH_SECRET
SMS_PROVIDER=UNCONFIGURED
SMS_API_KEY=REPLACE_WITH_SECRET
PAYMENT_PROVIDER=UNCONFIGURED
PAYMENT_API_KEY=REPLACE_WITH_SECRET
PAYMENT_WEBHOOK_SECRET=REPLACE_WITH_SECRET
MAPS_PROVIDER=UNCONFIGURED
MAPS_API_KEY=REPLACE_WITH_SECRET
```

The exact variables depend on selected vendors and hosting. The private file bucket must not be publicly readable. Do not put server secrets into frontend-exposed variables.

# Appendix B. Glossary

- **Winger:** A seller/merchant using Winger Connect, following the supplied PDF terminology.
- **MVP / Version 01:** The smallest release that can complete the essential customer-to-seller transaction.
- **Modular monolith:** One backend application with clear internal modules and boundaries.
- **RBAC:** Role-based access control.
- **OTP / 2FA:** One-time password / two-factor authentication.
- **SKU:** Seller/product stock-keeping identifier.
- **Webhook:** An event sent from an external service to the backend, such as a payment result.
- **Idempotency:** Processing the same request/event more than once does not repeat the business effect.
- **PWA:** Web application built to work well on mobile and optionally be installed like an app.
- **PostGIS:** PostgreSQL extension for location/geospatial queries.
- **RPO / RTO:** Recovery point objective / recovery time objective.

---

**End of specification.** Items marked OPEN are not confirmed in the supplied files and must be decided before the relevant production feature is enabled.
