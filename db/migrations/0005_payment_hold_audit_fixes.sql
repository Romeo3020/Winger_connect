-- Fixes from the independent engineering audit of the payment hold.
--
-- 1. A refund can now also return a payment that arrived after its order had
--    closed (kind LATE_PAYMENT, no hold to point at), so that money is queued
--    and shown to support instead of only being flagged.
-- 2. Each refund and each payment keeps the number the buyer paid from, so a
--    future gateway can send the refund back to that number.
-- 3. A delivery can name the courier account assigned to it; only that courier
--    may update it or enter the handover code.

ALTER TABLE payments ADD COLUMN payer_msisdn TEXT;
ALTER TABLE deliveries ADD COLUMN courier_user_id TEXT REFERENCES users(id);

CREATE TABLE refunds_new (
  id                 TEXT PRIMARY KEY,
  kind               TEXT NOT NULL DEFAULT 'HOLD' CHECK (kind IN ('HOLD','LATE_PAYMENT')),
  hold_id            TEXT UNIQUE REFERENCES escrow_holds(id) ON DELETE CASCADE,
  order_id           TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  payment_id         TEXT REFERENCES payments(id),
  msisdn             TEXT,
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
  completed_at       TEXT,
  CHECK (
    (kind = 'HOLD' AND hold_id IS NOT NULL)
    OR (kind = 'LATE_PAYMENT' AND hold_id IS NULL AND payment_id IS NOT NULL)
  )
);

INSERT INTO refunds_new
  (id, kind, hold_id, order_id, payment_id, msisdn, amount_minor, currency, reason, status, provider,
   provider_reference, attempts, failure_reason, created_at, updated_at, sent_at, completed_at)
SELECT id, 'HOLD', hold_id, order_id, payment_id, NULL, amount_minor, currency, reason, status, provider,
       provider_reference, attempts, failure_reason, created_at, updated_at, sent_at, completed_at
  FROM refunds;

DROP TABLE refunds;
ALTER TABLE refunds_new RENAME TO refunds;

CREATE INDEX refunds_status_idx ON refunds (status);
CREATE INDEX refunds_order_idx ON refunds (order_id);
-- A late payment can be queued for refund only once, however often its
-- confirmation arrives.
CREATE UNIQUE INDEX refunds_one_per_late_payment ON refunds (payment_id) WHERE kind = 'LATE_PAYMENT';
