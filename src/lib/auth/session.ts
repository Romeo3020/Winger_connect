import { addHours, getDb, newId, nowIso, type Db } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { hashSecret, randomToken, sha256 } from "@/lib/crypto";

export type Role = "CUSTOMER" | "WINGER" | "ADMIN" | "SUPPORT" | "COURIER";

export interface Actor {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  roles: Role[];
  status: "ACTIVE" | "SUSPENDED" | "CLOSED";
  phoneVerified: boolean;
  totpEnabled: boolean;
  sessionId: string;
}

export const SESSION_COOKIE = "wc_session";

const PEPPER = () => `${getConfig().SESSION_SECRET}:session`;

export function createSession(
  userId: string,
  meta: { ip?: string | null; userAgent?: string | null } = {},
  db: Db = getDb(),
): { token: string; expiresAt: string } {
  const token = randomToken(32);
  const expiresAt = addHours(getConfig().SESSION_TTL_HOURS);
  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId(),
    userId,
    hashSecret(token, PEPPER()),
    nowIso(),
    expiresAt,
    nowIso(),
    meta.ip ?? null,
    meta.userAgent ?? null,
  );
  return { token, expiresAt };
}

export function resolveSession(token: string | undefined, db: Db = getDb()): Actor | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, s.revoked_at,
              u.id, u.full_name, u.email, u.phone, u.status,
              u.phone_verified_at, u.totp_enabled_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`,
    )
    .get(hashSecret(token, PEPPER())) as
    | {
        session_id: string;
        expires_at: string;
        revoked_at: string | null;
        id: string;
        full_name: string;
        email: string | null;
        phone: string | null;
        status: Actor["status"];
        phone_verified_at: string | null;
        totp_enabled_at: string | null;
      }
    | undefined;
  if (!row) return null;
  if (row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  if (row.status !== "ACTIVE") return null;

  const roles = (
    db.prepare("SELECT role FROM user_roles WHERE user_id = ?").all(row.id) as {
      role: Role;
    }[]
  ).map((r) => r.role);

  // Touch at most once a minute to avoid write amplification on every request.
  db.prepare(
    `UPDATE sessions SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?`,
  ).run(nowIso(), row.session_id, new Date(Date.now() - 60_000).toISOString());

  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    roles,
    status: row.status,
    phoneVerified: Boolean(row.phone_verified_at),
    totpEnabled: Boolean(row.totp_enabled_at),
    sessionId: row.session_id,
  };
}

export function revokeSession(sessionId: string, db: Db = getDb()): void {
  db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").run(nowIso(), sessionId);
}

export function revokeOtherSessions(userId: string, keepSessionId: string, db: Db = getDb()): void {
  db.prepare(
    "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL",
  ).run(nowIso(), userId, keepSessionId);
}

export function sessionTokenHash(token: string): string {
  return sha256(token);
}
