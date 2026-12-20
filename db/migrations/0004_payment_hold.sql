-- Payment hold (phase 1). The buyer's money is held per Winger (one hold per
-- seller order) until the buyer has the item and the checking window ends, a
-- dispute is decided, or the order is refunded. Payouts and refunds are queued
-- rows that a sender job hands to the provider; the provider confirms each one
-- by signed webhook. All amounts are integer minor units.

CREATE TABLE escrow_holds (
  id                TEXT PRIMARY KEY,
  seller_order_id   TEXT NOT NULL UNIQUE REFERENCES seller_orders(id) ON DELETE CASCADE,
  order_id          TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  winger_id         TEXT NOT NULL REFERENCES winger_profiles(id),
  gross_minor       INTEGER NOT NULL CHECK (gross_minor >= 0),
  fee_minor         INTEGER NOT NULL DEFAULT 0 CHECK (fee_minor >= 0),
  currency          TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'HELD'
                    CHECK (status IN ('HELD','DISPUTED','RELEASED','REFUNDED','SPLIT')),
  handover_code     TEXT NOT NULL,
  handover_attempts INTEGER NOT NULL DEFAULT 0,
  handed_over_at    TEXT,
  handover_method   TEXT CHECK (handover_method IN ('CODE','BUYER_CONFIRMED','ADMIN')),
  release_after     TEXT,
  payout_minor      INTEGER NOT NULL DEFAULT 0 CHECK (payout_minor >= 0),
  refund_minor      INTEGER NOT NULL DEFAULT 0 CHECK (refund_minor >= 0),
  settled_at        TEXT,
  settled_reason    TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  CHECK (fee_minor <= gross_minor),
  CHECK (payout_minor + refund_minor <= gross_minor)
);
CREATE INDEX escrow_holds_order_idx ON escrow_holds (order_id);
CREATE INDEX escrow_holds_winger_idx ON escrow_holds (winger_id, status);
CREATE INDEX escrow_holds_release_idx ON escrow_holds (status, release_after);

-- Mobile money numbers that payouts may go to. A number is usable only after
-- an admin approves it and the waiting period has passed.
CREATE TABLE payout_accounts (
  id            TEXT PRIMARY KEY,
  winger_id     TEXT NOT NULL REFERENCES winger_profiles(id) ON DELETE CASCADE,
  msisdn        TEXT NOT NULL,
  account_name  TEXT NOT NULL,
  network       TEXT,
  status        TEXT NOT NULL DEFAULT 'PENDING_APPROVAL'
                CHECK (status IN ('PENDING_APPROVAL','APPROVED','REJECTED','WITHDRAWN')),
  requested_by  TEXT NOT NULL REFERENCES users(id),
  decided_by    TEXT REFERENCES users(id),
  decided_at    TEXT,
  decision_note TEXT,
  usable_after  TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX payout_accounts_winger_idx ON payout_accounts (winger_id, status);

CREATE TABLE payouts (
  id                 TEXT PRIMARY KEY,
  hold_id            TEXT NOT NULL UNIQUE REFERENCES escrow_holds(id) ON DELETE CASCADE,
  winger_id          TEXT NOT NULL REFERENCES winger_profiles(id),
  payout_account_id  TEXT REFERENCES payout_accounts(id),
  msisdn             TEXT,
  amount_minor       INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency           TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'QUEUED'
                     CHECK (status IN ('AWAITING_ACCOUNT','QUEUED','SENT','SUCCEEDED','FAILED')),
  provider           TEXT,
  provider_reference TEXT UNIQUE,
  attempts           INTEGER NOT NULL DEFAULT 0,
  failure_reason     TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  sent_at            TEXT,
  completed_at       TEXT
);
CREATE INDEX payouts_status_idx ON payouts (status);
CREATE INDEX payouts_winger_idx ON payouts (winger_id, status);

CREATE TABLE refunds (
  id                 TEXT PRIMARY KEY,
  hold_id            TEXT NOT NULL UNIQUE REFERENCES escrow_holds(id) ON DELETE CASCADE,
  order_id           TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  payment_id         TEXT REFERENCES payments(id),
  amount_minor       INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency           TEXT NOT NULL,
  reason             TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'QUEUED'
                     CHECK (status IN ('QUEUED','SENT','SUCCEEDED','FAILED')),
  provider           TEXT,
  provider_reference TEXT UNIQUE,
  attempts           INTEGER NOT NULL DEFAULT 0,
  failure_reason     TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  sent_at            TEXT,
  completed_at       TEXT
);
CREATE INDEX refunds_status_idx ON refunds (status);
CREATE INDEX refunds_order_idx ON refunds (order_id);

CREATE TABLE disputes (
  id             TEXT PRIMARY KEY,
  hold_id        TEXT NOT NULL REFERENCES escrow_holds(id) ON DELETE CASCADE,
  order_id       TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  opened_by      TEXT NOT NULL REFERENCES users(id),
  reason         TEXT NOT NULL
                 CHECK (reason IN ('NOT_RECEIVED','NOT_AS_DESCRIBED','FAKE_OR_WRONG','DAMAGED','OTHER')),
  description    TEXT NOT NULL,
  evidence_keys  TEXT NOT NULL DEFAULT '[]',
  status         TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
  decide_by      TEXT NOT NULL,
  outcome        TEXT CHECK (outcome IN ('REFUND','RELEASE','SPLIT')),
  refund_minor   INTEGER,
  decided_by     TEXT REFERENCES users(id),
  decision_note  TEXT,
  decided_at     TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX disputes_status_idx ON disputes (status, decide_by);
CREATE UNIQUE INDEX disputes_one_open_per_hold ON disputes (hold_id) WHERE status = 'OPEN';

-- Provider confirmations for payouts and refunds. Kept apart from
-- payment_events, whose rows always point at a customer payment.
CREATE TABLE money_events (
  id                TEXT PRIMARY KEY,
  provider          TEXT NOT NULL,
  provider_event_id TEXT NOT NULL UNIQUE,
  event_type        TEXT NOT NULL,
  entity_type       TEXT NOT NULL CHECK (entity_type IN ('PAYOUT','REFUND')),
  entity_id         TEXT,
  payload_summary   TEXT,
  created_at        TEXT NOT NULL
);
