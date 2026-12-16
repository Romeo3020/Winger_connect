-- 0002_sellers_catalogue.sql
-- Winger (seller) profiles, verification workflow and catalogue/inventory.

CREATE TABLE winger_profiles (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  shop_name         TEXT NOT NULL,
  slug              TEXT NOT NULL UNIQUE,
  description       TEXT NOT NULL DEFAULT '',
  region            TEXT NOT NULL,
  district          TEXT NOT NULL,
  public_phone      TEXT,
  public_email      TEXT,
  craft_focus       TEXT,
  status            TEXT NOT NULL DEFAULT 'DRAFT'
                    CHECK (status IN ('DRAFT','PENDING','APPROVED','REJECTED','CHANGES_REQUESTED','SUSPENDED')),
  is_demo           INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE TABLE verification_cases (
  id              TEXT PRIMARY KEY,
  winger_id       TEXT NOT NULL REFERENCES winger_profiles(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING','APPROVED','REJECTED','CHANGES_REQUESTED','REVOKED')),
  submitted_at    TEXT NOT NULL,
  reviewed_by     TEXT REFERENCES users(id),
  reviewed_at     TEXT,
  decision_reason TEXT,
  expires_at      TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX verification_cases_status_idx ON verification_cases (status);
CREATE INDEX verification_cases_winger_idx ON verification_cases (winger_id);

CREATE TABLE verification_documents (
  id            TEXT PRIMARY KEY,
  case_id       TEXT NOT NULL REFERENCES verification_cases(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL
                CHECK (document_type IN ('NATIONAL_ID','BUSINESS_LICENCE','TIN_CERTIFICATE','SHOP_PHOTO','UTILITY_BILL')),
  object_key    TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type     TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'PENDING'
                CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  reviewer_id   TEXT REFERENCES users(id),
  reviewed_at   TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX verification_documents_case_idx ON verification_documents (case_id);

CREATE TABLE categories (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  parent_id   TEXT REFERENCES categories(id),
  description TEXT NOT NULL DEFAULT '',
  is_active   INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE products (
  id               TEXT PRIMARY KEY,
  winger_id        TEXT NOT NULL REFERENCES winger_profiles(id) ON DELETE RESTRICT,
  category_id      TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  sku              TEXT NOT NULL,
  slug             TEXT NOT NULL UNIQUE,
  title            TEXT NOT NULL,
  description      TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'DRAFT'
                   CHECK (status IN ('DRAFT','ACTIVE','PAUSED','ARCHIVED')),
  price_minor      INTEGER NOT NULL CHECK (price_minor >= 0),
  currency         TEXT NOT NULL DEFAULT 'TZS',
  quantity         INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  region           TEXT NOT NULL,
  district         TEXT NOT NULL,
  is_demo          INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  published_at     TEXT,
  UNIQUE (winger_id, sku),
  CHECK (reserved_quantity <= quantity)
);
CREATE INDEX products_status_idx ON products (status, published_at);
CREATE INDEX products_category_idx ON products (category_id);
CREATE INDEX products_winger_idx ON products (winger_id);
CREATE INDEX products_price_idx ON products (price_minor);

CREATE TABLE product_images (
  id         TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,
  alt_text   TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_primary INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX product_images_product_idx ON product_images (product_id);

CREATE TABLE inventory_movements (
  id            TEXT PRIMARY KEY,
  product_id    TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  delta         INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason        TEXT NOT NULL
                CHECK (reason IN ('INITIAL_STOCK','SELLER_RESTOCK','SELLER_CORRECTION','SALE','ORDER_CANCELLED','ADMIN_ADJUSTMENT')),
  actor_id      TEXT,
  note          TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX inventory_movements_product_idx ON inventory_movements (product_id, created_at);

CREATE TABLE authenticity_certificates (
  id              TEXT PRIMARY KEY,
  product_id      TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  object_key      TEXT NOT NULL,
  certificate_no  TEXT NOT NULL,
  issuer          TEXT NOT NULL,
  issued_at       TEXT,
  expires_at      TEXT,
  status          TEXT NOT NULL DEFAULT 'PENDING_REVIEW'
                  CHECK (status IN ('PENDING_REVIEW','APPROVED','REJECTED','EXPIRED')),
  reviewed_by     TEXT REFERENCES users(id),
  reviewed_at     TEXT,
  decision_reason TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX certificates_status_idx ON authenticity_certificates (status);
CREATE INDEX certificates_product_idx ON authenticity_certificates (product_id);

CREATE TABLE wishlist_items (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE carts (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE cart_items (
  id         TEXT PRIMARY KEY,
  cart_id    TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity   INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 20),
  added_at   TEXT NOT NULL,
  UNIQUE (cart_id, product_id)
);
