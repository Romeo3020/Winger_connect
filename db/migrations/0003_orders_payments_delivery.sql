-- 0003_orders_payments_delivery.sql
-- Cart-to-order transaction records, payment state, delivery workflow and reviews.

CREATE TABLE orders (
  id                 TEXT PRIMARY KEY,
  order_number       TEXT NOT NULL UNIQUE,
  customer_id        TEXT NOT NULL REFERENCES users(id),
  status             TEXT NOT NULL DEFAULT 'PENDING_PAYMENT'
                     CHECK (status IN ('PENDING_PAYMENT','PAID','PROCESSING','SHIPPED','DELIVERED','COMPLETED','CANCELLED','EXPIRED','REFUNDED')),
  payment_status     TEXT NOT NULL DEFAULT 'PENDING'
                     CHECK (payment_status IN ('PENDING','PENDING_PROVIDER','PAID','FAILED','CANCELLED','REFUND_PENDING','REFUNDED','PARTIALLY_REFUNDED')),
  currency           TEXT NOT NULL DEFAULT 'TZS',
  subtotal_minor     INTEGER NOT NULL CHECK (subtotal_minor >= 0),
  delivery_total_minor INTEGER NOT NULL CHECK (delivery_total_minor >= 0),
  discount_total_minor INTEGER NOT NULL DEFAULT 0 CHECK (discount_total_minor >= 0),
  grand_total_minor  INTEGER NOT NULL CHECK (grand_total_minor >= 0),
  delivery_method    TEXT NOT NULL CHECK (delivery_method IN ('DELIVERY','PICKUP')),
  address_snapshot   TEXT,
  customer_note      TEXT,
  idempotency_key    TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  paid_at            TEXT,
  cancelled_at       TEXT,
  cancellation_reason TEXT
);
CREATE INDEX orders_customer_idx ON orders (customer_id, created_at);
CREATE INDEX orders_status_idx ON orders (status);

CREATE TABLE seller_orders (
  id             TEXT PRIMARY KEY,
  order_id       TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  winger_id      TEXT NOT NULL REFERENCES winger_profiles(id),
  status         TEXT NOT NULL DEFAULT 'AWAITING_SELLER_ACCEPTANCE'
                 CHECK (status IN ('AWAITING_SELLER_ACCEPTANCE','ACCEPTED','READY','FULFILLED','REJECTED','CANCELLED')),
  subtotal_minor INTEGER NOT NULL CHECK (subtotal_minor >= 0),
  delivery_fee_minor INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_minor >= 0),
  commission_minor INTEGER NOT NULL DEFAULT 0 CHECK (commission_minor >= 0),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  accepted_at    TEXT
);
CREATE INDEX seller_orders_order_idx ON seller_orders (order_id);
CREATE INDEX seller_orders_winger_idx ON seller_orders (winger_id, created_at);

CREATE TABLE order_items (
  id               TEXT PRIMARY KEY,
  seller_order_id  TEXT NOT NULL REFERENCES seller_orders(id) ON DELETE CASCADE,
  product_id       TEXT NOT NULL REFERENCES products(id),
  winger_id        TEXT NOT NULL REFERENCES winger_profiles(id),
  product_title    TEXT NOT NULL,
  product_slug     TEXT NOT NULL,
  sku              TEXT NOT NULL,
  unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0),
  quantity         INTEGER NOT NULL CHECK (quantity > 0),
  line_total_minor INTEGER NOT NULL CHECK (line_total_minor >= 0),
  currency         TEXT NOT NULL,
  image_object_key TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX order_items_seller_order_idx ON order_items (seller_order_id);
CREATE INDEX order_items_product_idx ON order_items (product_id);

CREATE TABLE stock_reservations (
  id          TEXT PRIMARY KEY,
  order_id    TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id  TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  status      TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CONSUMED','RELEASED')),
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  settled_at  TEXT
);
CREATE INDEX reservations_order_idx ON stock_reservations (order_id);
CREATE INDEX reservations_expiry_idx ON stock_reservations (status, expires_at);

CREATE TABLE payments (
  id                 TEXT PRIMARY KEY,
  order_id           TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL,
  provider_reference TEXT UNIQUE,
  amount_minor       INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency           TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'INITIATED'
                     CHECK (status IN ('INITIATED','PENDING','SUCCEEDED','FAILED','CANCELLED','REFUND_PENDING','REFUNDED','PARTIALLY_REFUNDED')),
  method             TEXT,
  checkout_url       TEXT,
  idempotency_key    TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  paid_at            TEXT,
  failure_reason     TEXT
);
CREATE INDEX payments_order_idx ON payments (order_id);
CREATE INDEX payments_status_idx ON payments (status);

CREATE TABLE payment_events (
  id               TEXT PRIMARY KEY,
  payment_id       TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL,
  provider_event_id TEXT NOT NULL UNIQUE,
  event_type       TEXT NOT NULL,
  signature_valid  INTEGER NOT NULL DEFAULT 0,
  source           TEXT NOT NULL
                   CHECK (source IN ('WEBHOOK','MANUAL_RECONCILIATION','DEV_SIMULATOR')),
  payload_summary  TEXT,
  processed_at     TEXT NOT NULL,
  created_at       TEXT NOT NULL
);

CREATE TABLE deliveries (
  id               TEXT PRIMARY KEY,
  seller_order_id  TEXT NOT NULL UNIQUE REFERENCES seller_orders(id) ON DELETE CASCADE,
  method           TEXT NOT NULL CHECK (method IN ('PICKUP','DELIVERY')),
  status           TEXT NOT NULL DEFAULT 'AWAITING_ASSIGNMENT'
                   CHECK (status IN ('NOT_REQUIRED','AWAITING_ASSIGNMENT','BOOKED','PICKED_UP','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED','FAILED_ATTEMPT','CANCELLED','RETURN_TO_SELLER','LOST','DAMAGED')),
  address_snapshot TEXT,
  courier_name     TEXT,
  tracking_ref     TEXT,
  fee_minor        INTEGER NOT NULL DEFAULT 0,
  assigned_at      TEXT,
  delivered_at     TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX deliveries_status_idx ON deliveries (status);

CREATE TABLE delivery_events (
  id          TEXT PRIMARY KEY,
  delivery_id TEXT NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
  status      TEXT NOT NULL,
  actor_id    TEXT,
  source      TEXT NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL','PROVIDER_WEBHOOK','ADMIN')),
  note        TEXT,
  occurred_at TEXT NOT NULL
);
CREATE INDEX delivery_events_delivery_idx ON delivery_events (delivery_id, occurred_at);

CREATE TABLE reviews (
  id                TEXT PRIMARY KEY,
  order_item_id     TEXT NOT NULL UNIQUE REFERENCES order_items(id) ON DELETE CASCADE,
  product_id        TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  customer_id       TEXT NOT NULL REFERENCES users(id),
  rating            INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title             TEXT,
  comment           TEXT,
  moderation_status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (moderation_status IN ('PUBLISHED','HIDDEN')),
  created_at        TEXT NOT NULL
);
CREATE INDEX reviews_product_idx ON reviews (product_id, moderation_status);
