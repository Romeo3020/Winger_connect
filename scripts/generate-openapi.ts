import fs from "node:fs";
import path from "node:path";

type Op = {
  summary: string;
  access: string;
  tag: string;
  request?: unknown;
  response?: unknown;
  params?: { name: string; in: "path" | "query"; required?: boolean; description?: string }[];
  rawBody?: boolean;
};

const errorSchema = {
  type: "object",
  required: ["error"],
  properties: {
    error: {
      type: "object",
      required: ["code", "message"],
      properties: {
        code: {
          type: "string",
          enum: [
            "VALIDATION_FAILED",
            "UNAUTHENTICATED",
            "FORBIDDEN",
            "NOT_FOUND",
            "CONFLICT",
            "RATE_LIMITED",
            "INSUFFICIENT_STOCK",
            "INVALID_STATE",
            "PROVIDER_UNCONFIGURED",
            "FILE_REJECTED",
            "INTERNAL",
          ],
        },
        message: { type: "string" },
        fields: { type: "object", additionalProperties: { type: "string" } },
      },
    },
  },
};

const productCard = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    slug: { type: "string" },
    title: { type: "string" },
    priceMinor: { type: "integer", description: "Integer minor units (1/100 TZS)" },
    currency: { type: "string", example: "TZS" },
    region: { type: "string" },
    district: { type: "string" },
    available: { type: "integer" },
    status: { type: "string" },
    imageUrl: { type: ["string", "null"] },
    isDemo: { type: "boolean" },
    sellerName: { type: "string" },
    sellerSlug: { type: "string" },
    sellerVerified: { type: "boolean" },
    ratingAverage: { type: ["number", "null"] },
    ratingCount: { type: "integer" },
    certificateState: { type: "string", enum: ["APPROVED", "PENDING_REVIEW", "NONE"] },
  },
};

const orderSchema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    orderNumber: { type: "string", example: "WC-261101-ABC12" },
    status: {
      type: "string",
      enum: ["PENDING_PAYMENT", "PAID", "PROCESSING", "SHIPPED", "DELIVERED", "COMPLETED", "CANCELLED", "EXPIRED", "REFUNDED"],
    },
    paymentStatus: { type: "string" },
    currency: { type: "string" },
    subtotalMinor: { type: "integer" },
    deliveryTotalMinor: { type: "integer" },
    grandTotalMinor: { type: "integer" },
    deliveryMethod: { type: "string", enum: ["DELIVERY", "PICKUP"] },
    createdAt: { type: "string", format: "date-time" },
    sellerOrders: { type: "array", items: { type: "object" } },
  },
};

const paths: Record<string, Record<string, Op>> = {
  "/api/v1/auth/register": {
    post: {
      tag: "Auth",
      access: "Public (rate limited)",
      summary: "Create a customer account and start a session",
      request: {
        type: "object",
        required: ["fullName", "email", "phone", "password"],
        properties: {
          fullName: { type: "string" },
          email: { type: "string", format: "email" },
          phone: { type: "string", example: "+255712345678" },
          password: { type: "string", minLength: 10 },
        },
      },
      response: {
        type: "object",
        properties: {
          user: { type: "object" },
          requiresPhoneVerification: { type: "boolean" },
          devOtp: { type: "string", description: "Only returned when DEMO_DATA_ENABLED and not production." },
        },
      },
    },
  },
  "/api/v1/auth/login": {
    post: {
      tag: "Auth",
      access: "Public (rate limited)",
      summary: "Password step of login. May return TOTP_REQUIRED or TOTP_ENROLLMENT_REQUIRED.",
      request: {
        type: "object",
        required: ["identifier", "password"],
        properties: { identifier: { type: "string" }, password: { type: "string" } },
      },
      response: {
        type: "object",
        properties: {
          status: {
            type: "string",
            enum: ["SESSION_CREATED", "TOTP_REQUIRED", "TOTP_ENROLLMENT_REQUIRED", "PHONE_VERIFICATION_REQUIRED"],
          },
          userId: { type: "string" },
          roles: { type: "array", items: { type: "string" } },
          challenge: { type: "string", description: "Single-use, 5-minute proof of the password step; only with TOTP_REQUIRED" },
        },
      },
    },
  },
  "/api/v1/auth/2fa": {
    post: {
      tag: "Auth",
      access: "Public (login) / Authenticated (enrolment)",
      summary: "Complete a TOTP login challenge, start enrolment, or confirm enrolment",
      request: {
        oneOf: [
          { type: "object", required: ["action", "userId", "code", "challenge"], properties: { action: { const: "login" }, userId: { type: "string" }, code: { type: "string" }, challenge: { type: "string" } } },
          { type: "object", required: ["action"], properties: { action: { const: "start" } }, additionalProperties: false },
          { type: "object", required: ["action", "code"], properties: { action: { const: "confirm" }, code: { type: "string" } }, additionalProperties: false },
        ],
      },
      response: { type: "object" },
    },
  },
  "/api/v1/auth/otp": {
    post: {
      tag: "Auth",
      access: "Authenticated owner",
      summary: "Verify or resend the phone verification code",
      request: {
        oneOf: [
          { type: "object", properties: { action: { const: "verify" }, userId: { type: "string" }, code: { type: "string" } } },
          { type: "object", properties: { action: { const: "resend" }, userId: { type: "string" } } },
        ],
      },
      response: { type: "object" },
    },
  },
  "/api/v1/auth/password/reset": {
    post: {
      tag: "Auth",
      access: "Public (rate limited)",
      summary: "Request or confirm a password reset with a one-time code",
      request: {
        oneOf: [
          { type: "object", properties: { action: { const: "request" }, identifier: { type: "string" } } },
          {
            type: "object",
            properties: {
              action: { const: "confirm" },
              identifier: { type: "string" },
              code: { type: "string" },
              newPassword: { type: "string", minLength: 10 },
            },
          },
        ],
      },
      response: { type: "object" },
    },
  },
  "/api/v1/auth/session": {
    get: { tag: "Auth", access: "Public", summary: "Read the current session", response: { type: "object" } },
    delete: { tag: "Auth", access: "Authenticated", summary: "Sign out and revoke the current session", response: { type: "object" } },
  },
  "/api/v1/products": {
    get: {
      tag: "Catalogue",
      access: "Public",
      summary: "Search active listings",
      params: [
        { name: "q", in: "query" },
        { name: "category", in: "query" },
        { name: "region", in: "query" },
        { name: "minPrice", in: "query", description: "Major TZS units" },
        { name: "maxPrice", in: "query", description: "Major TZS units" },
        { name: "verified", in: "query", description: "true to include only human-approved non-demo sellers" },
        { name: "sort", in: "query" },
        { name: "page", in: "query" },
        { name: "pageSize", in: "query" },
      ],
      response: {
        type: "object",
        properties: {
          items: { type: "array", items: productCard },
          total: { type: "integer" },
          page: { type: "integer" },
          pages: { type: "integer" },
        },
      },
    },
  },
  "/api/v1/products/{slug}": {
    get: {
      tag: "Catalogue",
      access: "Public",
      summary: "Product detail with seller, certificates and reviews",
      params: [{ name: "slug", in: "path", required: true }],
      response: { type: "object" },
    },
  },
  "/api/v1/categories": {
    get: { tag: "Catalogue", access: "Public", summary: "List categories and available regions", response: { type: "object" } },
  },
  "/api/v1/sellers/{slug}": {
    get: {
      tag: "Catalogue",
      access: "Public",
      summary: "Public seller profile with derived verification state",
      params: [{ name: "slug", in: "path", required: true }],
      response: { type: "object" },
    },
  },
  "/api/v1/cart": {
    get: { tag: "Cart", access: "Customer", summary: "Read the server-side cart with live stock checks", response: { type: "object" } },
    post: {
      tag: "Cart",
      access: "Customer",
      summary: "Add an item (validates live availability)",
      request: { type: "object", required: ["productId"], properties: { productId: { type: "string" }, quantity: { type: "integer", minimum: 1, maximum: 20 } } },
      response: { type: "object" },
    },
  },
  "/api/v1/cart/items/{id}": {
    patch: {
      tag: "Cart",
      access: "Customer (owner)",
      summary: "Update quantity (0 removes the line)",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", required: ["quantity"], properties: { quantity: { type: "integer", minimum: 0, maximum: 20 } } },
      response: { type: "object" },
    },
    delete: {
      tag: "Cart",
      access: "Customer (owner)",
      summary: "Remove a cart line",
      params: [{ name: "id", in: "path", required: true }],
      response: { type: "object" },
    },
  },
  "/api/v1/wishlist": {
    get: { tag: "Customer", access: "Authenticated", summary: "List saved products", response: { type: "object" } },
    post: {
      tag: "Customer",
      access: "Authenticated",
      summary: "Toggle a saved product",
      request: { type: "object", required: ["productId"], properties: { productId: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/checkout": {
    post: {
      tag: "Orders",
      access: "Customer",
      summary: "Revalidate prices and stock, reserve inventory, create a pending order",
      request: {
        type: "object",
        required: ["deliveryMethod", "idempotencyKey"],
        properties: {
          deliveryMethod: { type: "string", enum: ["DELIVERY", "PICKUP"] },
          addressId: { type: ["string", "null"] },
          customerNote: { type: "string" },
          idempotencyKey: { type: "string", minLength: 8 },
        },
      },
      response: {
        type: "object",
        properties: {
          orderId: { type: "string" },
          orderNumber: { type: "string" },
          status: { type: "string" },
          amountDue: { type: "integer" },
          currency: { type: "string" },
          reservationExpiresAt: { type: "string" },
          paymentNextStep: { type: "string" },
        },
      },
    },
  },
  "/api/v1/orders": {
    get: { tag: "Orders", access: "Authenticated", summary: "List your orders", response: { type: "object" } },
  },
  "/api/v1/orders/{id}": {
    get: {
      tag: "Orders",
      access: "Owner / fulfilling seller / staff",
      summary: "Order detail scoped by actor",
      params: [{ name: "id", in: "path", required: true }],
      response: orderSchema,
    },
    post: {
      tag: "Orders",
      access: "Owner",
      summary: "Cancel an order or confirm receipt",
      params: [{ name: "id", in: "path", required: true }],
      request: {
        oneOf: [
          { type: "object", properties: { action: { const: "cancel" }, reason: { type: "string" } } },
          { type: "object", properties: { action: { const: "confirm-receipt" } } },
        ],
      },
      response: orderSchema,
    },
  },
  "/api/v1/payments/{orderId}/initiate": {
    post: {
      tag: "Payments",
      access: "Order customer",
      summary: "Start payment through the configured provider adapter",
      params: [{ name: "orderId", in: "path", required: true }],
      response: { type: "object" },
    },
  },
  "/api/v1/webhooks/payments/{provider}": {
    post: {
      tag: "Payments",
      access: "Provider only (HMAC signature header x-winger-signature)",
      summary: "Signed payment callback. Idempotent on provider event id; amount must match.",
      params: [{ name: "provider", in: "path", required: true }],
      rawBody: true,
      request: { type: "string", description: "Raw JSON body used for signature verification" },
      response: { type: "object", properties: { received: { type: "boolean" }, duplicate: { type: "boolean" } } },
    },
  },
  "/api/v1/dev/payments/{orderId}/simulate": {
    post: {
      tag: "Payments",
      access: "Development only (DEV_PAYMENT_SIMULATION=true, non-production)",
      summary: "Record a sandbox payment for the journey test. No money moves.",
      params: [{ name: "orderId", in: "path", required: true }],
      response: { type: "object" },
    },
  },
  "/api/v1/reviews": {
    post: {
      tag: "Trust",
      access: "Customer with a delivered item",
      summary: "Create a verified-purchase review",
      request: { type: "object", properties: { orderItemId: { type: "string" }, rating: { type: "integer", minimum: 1, maximum: 5 }, title: { type: "string" }, comment: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/files": {
    post: {
      tag: "Files",
      access: "Authenticated (approved sellers for public images)",
      summary: "Upload a validated image or PDF (multipart/form-data with scope=PUBLIC|PRIVATE)",
      request: { type: "object", properties: { file: { type: "string", format: "binary" }, scope: { type: "string", enum: ["PUBLIC", "PRIVATE"] } } },
      response: { type: "object" },
    },
    get: {
      tag: "Files",
      access: "Public keys open; private keys need a signed token or staff session",
      summary: "Read a stored object",
      params: [
        { name: "key", in: "query", required: true },
        { name: "token", in: "query" },
      ],
      response: { type: "string", description: "Binary body" },
    },
  },
  "/api/v1/seller/applications": {
    post: {
      tag: "Seller",
      access: "Authenticated user",
      summary: "Submit or re-submit a seller application with private documents",
      request: { type: "object" },
      response: { type: "object" },
    },
  },
  "/api/v1/seller/me": {
    get: { tag: "Seller", access: "Winger", summary: "Seller profile, verification case and report summary", response: { type: "object" } },
  },
  "/api/v1/seller/products": {
    post: {
      tag: "Seller",
      access: "Approved Winger",
      summary: "Create a draft listing",
      request: { type: "object" },
      response: { type: "object" },
    },
  },
  "/api/v1/seller/products/{id}": {
    get: {
      tag: "Seller",
      access: "Owning Winger",
      summary: "Read own listing including certificates and stock history",
      params: [{ name: "id", in: "path", required: true }],
      response: { type: "object" },
    },
    patch: {
      tag: "Seller",
      access: "Owning Winger",
      summary: "Update own listing",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object" },
      response: { type: "object" },
    },
  },
  "/api/v1/seller/products/{id}/status": {
    post: {
      tag: "Seller",
      access: "Owning Winger",
      summary: "Publish, pause, archive or return to draft",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { status: { type: "string", enum: ["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"] } } },
      response: { type: "object" },
    },
  },
  "/api/v1/seller/products/{id}/inventory": {
    patch: {
      tag: "Seller",
      access: "Owning Winger",
      summary: "Adjust stock with an immutable movement record",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { mode: { type: "string", enum: ["SET", "DELTA"] }, value: { type: "integer" }, note: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/seller/products/{id}/certificates": {
    post: {
      tag: "Trust",
      access: "Owning Winger",
      summary: "Attach an authenticity certificate for review (does not verify it)",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object" },
      response: { type: "object" },
    },
  },
  "/api/v1/seller/orders": {
    get: { tag: "Seller", access: "Winger", summary: "List seller-scoped orders", response: { type: "object" } },
  },
  "/api/v1/seller/orders/{id}": {
    get: {
      tag: "Seller",
      access: "Owning Winger",
      summary: "Seller-scoped order detail",
      params: [{ name: "id", in: "path", required: true }],
      response: { type: "object" },
    },
  },
  "/api/v1/seller-orders/{id}/status": {
    patch: {
      tag: "Seller",
      access: "Owning Winger / admin",
      summary: "Advance fulfilment status with allowed transitions",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { status: { type: "string", enum: ["ACCEPTED", "READY", "FULFILLED", "REJECTED", "CANCELLED"] }, note: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/seller-orders/{id}/handover": {
    post: {
      tag: "Payment hold",
      access: "Owning Winger / courier / admin",
      summary: "Confirm handover with the buyer's 4-digit code; starts the buyer's checking time",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { code: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/seller-orders/{id}/buyer": {
    post: {
      tag: "Payment hold",
      access: "Buyer",
      summary: "Buyer confirms the items (release) or reports a problem (pauses the held money). Before a handover is recorded, confirm needs early: true",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { action: { type: "string", enum: ["confirm", "dispute"] }, early: { type: "boolean" }, reason: { type: "string" }, description: { type: "string" }, evidenceKeys: { type: "array" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/seller/payout-accounts": {
    get: { tag: "Payment hold", access: "Winger", summary: "Held, released and paid money, payout numbers and payouts", response: { type: "object" } },
    post: {
      tag: "Payment hold",
      access: "Approved Winger",
      summary: "Add a mobile money payout number (needs admin approval, then a 48-hour wait)",
      request: { type: "object", properties: { msisdn: { type: "string" }, accountName: { type: "string" }, network: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/admin/money": {
    get: { tag: "Payment hold", access: "Admin / support", summary: "Held totals, open buyer reports, failed transfers and payout numbers to check", response: { type: "object" } },
  },
  "/api/v1/admin/disputes/{id}/decision": {
    post: {
      tag: "Payment hold",
      access: "Admin with two-step sign-in",
      summary: "Decide a buyer report: refund, release or split",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { outcome: { type: "string", enum: ["REFUND", "RELEASE", "SPLIT"] }, refundMinor: { type: "integer" }, note: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/admin/payouts/{id}/retry": {
    post: { tag: "Payment hold", access: "Admin with two-step sign-in", summary: "Retry a failed payout with the same reference", params: [{ name: "id", in: "path", required: true }], request: { type: "object", properties: { note: { type: "string" } } }, response: { type: "object" } },
  },
  "/api/v1/admin/refunds/{id}/retry": {
    post: { tag: "Payment hold", access: "Admin with two-step sign-in", summary: "Retry a failed refund with the same reference", params: [{ name: "id", in: "path", required: true }], request: { type: "object", properties: { note: { type: "string" } } }, response: { type: "object" } },
  },
  "/api/v1/admin/refunds/{id}/manual": {
    post: { tag: "Payment hold", access: "Admin with two-step sign-in", summary: "Record a refund returned by hand", params: [{ name: "id", in: "path", required: true }], request: { type: "object", properties: { reference: { type: "string" }, note: { type: "string" } } }, response: { type: "object" } },
  },
  "/api/v1/admin/seller-orders/{id}/handover": {
    post: { tag: "Payment hold", access: "Admin with two-step sign-in", summary: "Record a handover the buyer's code could not confirm (for example a locked code); starts the checking window", params: [{ name: "id", in: "path", required: true }], request: { type: "object", properties: { reason: { type: "string", minLength: 10 } } }, response: { type: "object" } },
  },
  "/api/v1/admin/payout-accounts/{id}/decision": {
    post: { tag: "Payment hold", access: "Admin with two-step sign-in", summary: "Approve or reject a payout number (not by the person who added it)", params: [{ name: "id", in: "path", required: true }], request: { type: "object", properties: { approve: { type: "boolean" }, note: { type: "string" } } }, response: { type: "object" } },
  },
  "/api/v1/internal/jobs/release-holds": {
    post: {
      tag: "Operations",
      access: "x-jobs-secret header",
      summary: "Refund orders not accepted in time, release held money after checking time, send queued payouts and refunds",
      response: { type: "object" },
    },
  },
  "/api/v1/deliveries/{id}/status": {
    patch: {
      tag: "Delivery",
      access: "Owning Winger / admin / the courier assigned to the delivery",
      summary: "Record a manual delivery event. Marking it delivered without the buyer's code needs an admin with two-step sign-in and a note",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { status: { type: "string" }, note: { type: "string" }, courierName: { type: "string" }, trackingRef: { type: "string" }, courierUserId: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/admin/seller-applications": {
    get: { tag: "Admin", access: "Admin / support", summary: "Application queue", response: { type: "object" } },
  },
  "/api/v1/admin/seller-applications/{id}": {
    get: {
      tag: "Admin",
      access: "Admin / support",
      summary: "Application detail with short-lived document links",
      params: [{ name: "id", in: "path", required: true }],
      response: { type: "object" },
    },
    post: {
      tag: "Admin",
      access: "Admin with 2FA enrolled",
      summary: "Record approve / reject / request-changes with reason",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { decision: { type: "string", enum: ["APPROVED", "REJECTED", "CHANGES_REQUESTED"] }, reason: { type: "string", minLength: 10 }, validityMonths: { type: "integer" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/admin/sellers/{id}/revoke": {
    post: {
      tag: "Admin",
      access: "Admin with 2FA enrolled",
      summary: "Revoke verification, suspend selling and pause listings",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { reason: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/admin/certificates": {
    get: { tag: "Admin", access: "Admin / support", summary: "Certificate review queue", response: { type: "object" } },
  },
  "/api/v1/admin/certificates/{id}/decision": {
    post: {
      tag: "Admin",
      access: "Admin / support (admin requires 2FA)",
      summary: "Approve, reject or expire a certificate",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { decision: { type: "string", enum: ["APPROVED", "REJECTED", "EXPIRED"] }, reason: { type: "string", minLength: 10 } } },
      response: { type: "object" },
    },
  },
  "/api/v1/admin/orders/{id}/reconcile": {
    post: {
      tag: "Admin",
      access: "Admin with 2FA enrolled",
      summary: "Audited manual payment reconciliation (bank transfer confirmation) (test and demo databases only: refused unless MANUAL_RECONCILIATION_ENABLED is on, and always refused in production)",
      params: [{ name: "id", in: "path", required: true }],
      request: { type: "object", properties: { providerReference: { type: "string" }, note: { type: "string", minLength: 15 } } },
      response: { type: "object" },
    },
  },
  "/api/v1/admin/users": {
    get: { tag: "Admin", access: "Admin / support", summary: "Search users", response: { type: "object" } },
    patch: {
      tag: "Admin",
      access: "Admin with 2FA enrolled",
      summary: "Suspend, close or reactivate an account",
      request: { type: "object", properties: { userId: { type: "string" }, status: { type: "string", enum: ["ACTIVE", "SUSPENDED", "CLOSED"] }, reason: { type: "string", minLength: 10 } } },
      response: { type: "object" },
    },
  },
  "/api/v1/admin/audit-logs": {
    get: { tag: "Admin", access: "Admin / support", summary: "Paginated audit trail", response: { type: "object" } },
  },
  "/api/v1/admin/settings": {
    get: { tag: "Admin", access: "Admin / support", summary: "List approved settings", response: { type: "object" } },
    put: {
      tag: "Admin",
      access: "Admin with 2FA enrolled",
      summary: "Update one allow-listed setting",
      request: { type: "object", properties: { key: { type: "string" }, value: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/account/profile": {
    patch: {
      tag: "Customer",
      access: "Authenticated",
      summary: "Update own profile",
      request: { type: "object", properties: { fullName: { type: "string" }, email: { type: "string" }, phone: { type: "string" } } },
      response: { type: "object" },
    },
  },
  "/api/v1/account/addresses": {
    get: { tag: "Customer", access: "Authenticated", summary: "List own addresses", response: { type: "object" } },
    post: {
      tag: "Customer",
      access: "Authenticated",
      summary: "Create an address",
      request: { type: "object" },
      response: { type: "object" },
    },
  },
  "/api/v1/account/addresses/{id}": {
    delete: {
      tag: "Customer",
      access: "Owner",
      summary: "Delete an address",
      params: [{ name: "id", in: "path", required: true }],
      response: { type: "object" },
    },
  },
  "/api/v1/internal/jobs/expire-reservations": {
    post: {
      tag: "Operations",
      access: "x-jobs-secret header",
      summary: "Expire stock reservations and certificates, purge old rate-limit rows",
      response: { type: "object", properties: { expiredOrders: { type: "integer" }, expiredCertificates: { type: "integer" } } },
    },
  },
};

function isPublic(access: string): boolean {
  return access.startsWith("Public") || access.includes("Provider only") || access.includes("x-jobs-secret");
}

const spec = {
  openapi: "3.1.0",
  info: {
    title: "Winger Connect API",
    version: "1.0.0",
    description:
      "Version 01 modular-monolith REST API for the Winger Connect marketplace. Session cookies (HttpOnly, SameSite=Lax) authenticate browser clients; all mutations are origin-checked. Money is integer minor units of TZS. Payments, SMS/email, maps, courier and lending providers are UNCONFIGURED until approved credentials exist (see OPEN_DECISIONS.md).",
    contact: { name: "Winger Connect platform team" },
  },
  servers: [{ url: "http://localhost:3000", description: "Local development" }],
  security: [{ sessionCookie: [] }],
  tags: [
    { name: "Auth" },
    { name: "Catalogue" },
    { name: "Cart" },
    { name: "Orders" },
    { name: "Payments" },
    { name: "Seller" },
    { name: "Delivery" },
    { name: "Trust" },
    { name: "Files" },
    { name: "Customer" },
    { name: "Admin" },
    { name: "Operations" },
  ],
  components: {
    securitySchemes: {
      sessionCookie: { type: "apiKey", in: "cookie", name: "wc_session" },
    },
    schemas: {
      Error: errorSchema,
      ProductCard: productCard,
      Order: orderSchema,
    },
  },
  paths: Object.fromEntries(
    Object.entries(paths).map(([route, operations]) => [
      route,
      Object.fromEntries(
        Object.entries(operations).map(([method, op]) => [
          method,
          {
            operationId: `${method}_${route.replace(/^\/api\/v1\//, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/_$/, "")}`,
            tags: [op.tag],
            summary: op.summary,
            security: isPublic(op.access) ? [] : [{ sessionCookie: [] }],
            description: [
              `Access: ${op.access}.`,
              op.request ? "Body is validated server-side; unknown fields are rejected." : "",
              "Errors use the shared Error schema.",
            ]
              .filter(Boolean)
              .join(" "),
            ...(op.params ? { parameters: op.params.map((p) => ({ name: p.name, in: p.in, required: p.required ?? false, description: p.description, schema: { type: "string" } })) } : {}),
            ...(op.request
              ? {
                  requestBody: {
                    required: true,
                    content: {
                      [op.rawBody ? "application/json" : "application/json"]: { schema: op.request },
                    },
                  },
                }
              : {}),
            responses: {
              ...(method === "post" && route.includes("applications") ? { "201": { description: "Created" } } : {}),
              "200": {
                description: "Success",
                content: {
                  "application/json": {
                    schema: op.response ?? { type: "object" },
                  },
                },
              },
              "401": { description: "Unauthenticated", content: { "application/json": { schema: errorSchema } } },
              "403": { description: "Forbidden (role, ownership, origin or 2FA requirement)", content: { "application/json": { schema: errorSchema } } },
              "409": { description: "Conflict (stock, state transition, duplicate)", content: { "application/json": { schema: errorSchema } } },
              "422": { description: "Validation failed", content: { "application/json": { schema: errorSchema } } },
              "429": { description: "Rate limited", content: { "application/json": { schema: errorSchema } } },
              "503": { description: "Provider unconfigured", content: { "application/json": { schema: errorSchema } } },
            },
          },
        ]),
      ),
    ]),
  ),
};

const outFile = path.resolve(process.cwd(), "docs/openapi.json");
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(spec, null, 2)}\n`);
const operationCount = Object.values(paths).reduce((sum, methods) => sum + Object.keys(methods).length, 0);
console.log(`Wrote ${outFile} with ${Object.keys(paths).length} paths and ${operationCount} operations.`);
