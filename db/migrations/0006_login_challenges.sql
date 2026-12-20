-- Two-step sign-in now needs proof that the password step just succeeded.
-- After a correct password, an account with an authenticator app gets a
-- short-lived, single-use challenge. The code step must present it, so a
-- 6-digit code alone can no longer open an account.

CREATE TABLE login_challenges (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT
);

CREATE INDEX idx_login_challenges_user ON login_challenges(user_id);
