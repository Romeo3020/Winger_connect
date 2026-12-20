import { addDays, addMinutes, getDb, newId, nowIso, type Db } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { hashSecret, numericCode, randomToken, safeEqual } from "@/lib/crypto";
import { errors } from "@/lib/errors";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { generateTotpSecret, verifyTotp } from "@/lib/auth/totp";
import { createSession, type Actor, type Role } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { notifySafely } from "@/lib/providers/notifications";
import { checkRateLimit, rateLimitKey } from "@/lib/rate-limit";

const OTP_TTL_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;

function otpPepper() {
  return `${getConfig().SESSION_SECRET}:otp`;
}

export function normalizePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, "");
  if (digits.startsWith("+255")) return digits;
  if (digits.startsWith("255")) return `+${digits}`;
  if (digits.startsWith("0")) return `+255${digits.slice(1)}`;
  if (/^\+?\d{9,15}$/.test(digits)) return digits.startsWith("+") ? digits : `+${digits}`;
  throw errors.validation("Enter a valid phone number.", { phone: "Use the format +2557XXXXXXXX." });
}

export function normalizeEmail(input: string): string {
  const email = input.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw errors.validation("Enter a valid email address.", { email: "That email is not valid." });
  }
  return email;
}

export interface PublicUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: string;
  phoneVerified: boolean;
  totpEnabled: boolean;
  roles: Role[];
  createdAt: string;
}

function toPublicUser(row: Record<string, unknown>, roles: Role[]): PublicUser {
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    email: (row.email as string | null) ?? null,
    phone: (row.phone as string | null) ?? null,
    status: String(row.status),
    phoneVerified: Boolean(row.phone_verified_at),
    totpEnabled: Boolean(row.totp_enabled_at),
    roles,
    createdAt: String(row.created_at),
  };
}

export function getUserById(userId: string, db: Db = getDb()): PublicUser | null {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  const roles = (db.prepare("SELECT role FROM user_roles WHERE user_id = ?").all(userId) as {
    role: Role;
  }[]).map((r) => r.role);
  return toPublicUser(row, roles);
}

function issueOtp(userId: string, purpose: "PHONE_VERIFY" | "PASSWORD_RESET", db: Db): string {
  const code = numericCode(6);
  db.prepare(
    `INSERT INTO otp_codes (id, user_id, purpose, code_hash, expires_at, attempts, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
  ).run(
    newId(),
    userId,
    purpose,
    hashSecret(code, otpPepper()),
    addMinutes(OTP_TTL_MINUTES),
    nowIso(),
  );
  return code;
}

export function isDevOtpExposed(): boolean {
  const config = getConfig();
  return config.NODE_ENV !== "production" && config.DEMO_DATA_ENABLED;
}

export async function registerUser(
  input: { fullName: string; email: string; phone: string; password: string },
  meta: { ip?: string | null; db?: Db } = {},
): Promise<{ user: PublicUser; devOtp?: string }> {
  const db = meta.db ?? getDb();
  if (meta.ip) checkRateLimit(rateLimitKey("register", meta.ip), 10, 3600, db);

  const fullName = input.fullName.trim();
  if (fullName.length < 2 || fullName.length > 120) {
    throw errors.validation("Enter your full name.", { fullName: "Enter your full name." });
  }
  if (input.password.length < 10) {
    throw errors.validation("Choose a stronger password.", {
      password: "Use at least 10 characters.",
    });
  }
  if (!/[A-Za-z]/.test(input.password) || !/[0-9]/.test(input.password)) {
    throw errors.validation("Choose a stronger password.", {
      password: "Include at least one letter and one number.",
    });
  }
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);

  const existing = db
    .prepare("SELECT id, email, phone FROM users WHERE lower(email) = ? OR phone = ?")
    .get(email, phone) as { id: string; email: string | null; phone: string | null } | undefined;
  if (existing) {
    if (existing.email && existing.email.toLowerCase() === email) {
      throw errors.conflict("An account already exists with that email address.");
    }
    throw errors.conflict("An account already exists with that phone number.");
  }

  const id = newId();
  const timestamp = nowIso();
  const create = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, full_name, email, phone, password_hash, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
    ).run(id, fullName, email, phone, hashPassword(input.password), timestamp, timestamp);
    db.prepare("INSERT INTO user_roles (user_id, role, granted_at) VALUES (?, 'CUSTOMER', ?)").run(
      id,
      timestamp,
    );
  });
  create();

  const code = issueOtp(id, "PHONE_VERIFY", db);
  logAudit(
    { actorId: id, actorRole: "CUSTOMER", action: "user.registered", entityType: "user", entityId: id, ip: meta.ip },
    db,
  );
  await notifySafely(
    {
      userId: id,
      channel: "SMS",
      templateKey: "auth.verify_phone",
      subject: "Verify your Winger Connect phone number",
      body: `Your Winger Connect verification code expires in ${OTP_TTL_MINUTES} minutes.`,
    },
    db,
  );

  const user = getUserById(id, db)!;
  return isDevOtpExposed() ? { user, devOtp: code } : { user };
}

export interface LoginResult {
  status: "SESSION_CREATED" | "TOTP_REQUIRED" | "TOTP_ENROLLMENT_REQUIRED" | "PHONE_VERIFICATION_REQUIRED";
  token?: string;
  expiresAt?: string;
  userId: string;
  roles: Role[];
  totpEnrollmentRequired?: boolean;
  /** Single-use proof that the password step passed; only with TOTP_REQUIRED. */
  challenge?: string;
}

const CHALLENGE_PEPPER = () => `${getConfig().SESSION_SECRET}:login-challenge`;
const CHALLENGE_MINUTES = 5;

/**
 * Password step of login. A session is only issued when no second factor is
 * outstanding: administrators must enrol and then present TOTP on every login.
 */
export function authenticate(
  input: { identifier: string; password: string; ip?: string | null },
  db: Db = getDb(),
): LoginResult {
  checkRateLimit(rateLimitKey("login", input.ip ?? "unknown"), 10, 900, db);
  const identifier = input.identifier.trim();
  const row = db
    .prepare("SELECT * FROM users WHERE lower(email) = lower(?) OR phone = ?")
    .get(identifier, normalizePhoneSafe(identifier)) as Record<string, unknown> | undefined;

  const invalid = errors.unauthenticated("Email, phone or password is incorrect.");
  if (!row) {
    // Constant-ish work factor to reduce account enumeration via timing.
    verifyPassword(input.password, "scrypt$16384$8$1$00$00");
    throw invalid;
  }
  if (!verifyPassword(input.password, String(row.password_hash))) throw invalid;
  if (row.status !== "ACTIVE") throw errors.forbidden("This account is suspended. Contact support.");

  const roles = (db.prepare("SELECT role FROM user_roles WHERE user_id = ?").all(row.id) as {
    role: Role;
  }[]).map((r) => r.role);
  const userId = String(row.id);
  const privileged = roles.includes("ADMIN");

  checkRateLimit(rateLimitKey("login-user", userId), 20, 900, db);

  if (privileged && !row.totp_enabled_at) {
    // A limited session is issued so the administrator can reach the enrolment
    // screen, but every privileged mutation additionally requires an enrolled
    // second factor (see requireAdminTwoFactor).
    const session = createSession(userId, { ip: input.ip, userAgent: null }, db);
    logAudit(
      { actorId: userId, actorRole: roles.join(","), action: "auth.login.2fa_pending", entityType: "user", entityId: userId, ip: input.ip },
      db,
    );
    return {
      status: "TOTP_ENROLLMENT_REQUIRED",
      token: session.token,
      expiresAt: session.expiresAt,
      userId,
      roles,
      totpEnrollmentRequired: true,
    };
  }
  if (row.totp_enabled_at) {
    const challenge = randomToken(32);
    db.prepare(
      "INSERT INTO login_challenges (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    ).run(hashSecret(challenge, CHALLENGE_PEPPER()), userId, nowIso(), addMinutes(CHALLENGE_MINUTES));
    return { status: "TOTP_REQUIRED", userId, roles, challenge };
  }
  if (!row.phone_verified_at && roles.includes("WINGER")) {
    return { status: "PHONE_VERIFICATION_REQUIRED", userId, roles };
  }

  const session = createSession(userId, { ip: input.ip, userAgent: null }, db);
  logAudit(
    { actorId: userId, actorRole: roles.join(","), action: "auth.login", entityType: "user", entityId: userId, ip: input.ip },
    db,
  );
  return {
    status: "SESSION_CREATED",
    token: session.token,
    expiresAt: session.expiresAt,
    userId,
    roles,
  };
}

function normalizePhoneSafe(value: string): string {
  try {
    return normalizePhone(value);
  } catch {
    return "invalid";
  }
}

export function completeTotpLogin(
  input: { userId: string; code: string; challenge: string; ip?: string | null },
  db: Db = getDb(),
): { token: string; expiresAt: string } {
  checkRateLimit(rateLimitKey("totp", input.userId), 10, 900, db);
  const expired = errors.unauthenticated("Your sign-in has timed out. Enter your password again.");
  const challengeHash = hashSecret(input.challenge, CHALLENGE_PEPPER());
  const challenge = db
    .prepare("SELECT user_id, expires_at, used_at FROM login_challenges WHERE token_hash = ?")
    .get(challengeHash) as { user_id: string; expires_at: string; used_at: string | null } | undefined;
  if (!challenge || challenge.user_id !== input.userId || challenge.used_at || challenge.expires_at <= nowIso()) {
    throw expired;
  }
  const row = db
    .prepare("SELECT totp_secret, totp_enabled_at, status FROM users WHERE id = ?")
    .get(input.userId) as { totp_secret: string | null; totp_enabled_at: string | null; status: string } | undefined;
  if (!row || !row.totp_secret || !row.totp_enabled_at) throw errors.forbidden("Two-factor authentication is not set up.");
  if (row.status !== "ACTIVE") throw errors.forbidden("This account is suspended. Contact support.");
  if (!verifyTotp(row.totp_secret, input.code)) {
    throw errors.unauthenticated("That authentication code is not valid.");
  }
  db.prepare("UPDATE login_challenges SET used_at = ? WHERE token_hash = ?").run(nowIso(), challengeHash);
  const session = createSession(input.userId, { ip: input.ip }, db);
  logAudit(
    { actorId: input.userId, action: "auth.login.2fa", entityType: "user", entityId: input.userId, ip: input.ip },
    db,
  );
  return session;
}

export function startTotpEnrollment(
  actor: Actor,
  db: Db = getDb(),
): { secret: string; otpauthUrl: string } {
  // Starting again would wipe an enrolled second factor, so a stolen session
  // could use it to switch two-factor sign-in off. Refuse once enrolled.
  const current = db.prepare("SELECT totp_enabled_at FROM users WHERE id = ?").get(actor.id) as
    | { totp_enabled_at: string | null }
    | undefined;
  if (current?.totp_enabled_at) throw errors.conflict("Two-factor authentication is already enabled.");
  const secret = generateTotpSecret();
  db.prepare("UPDATE users SET totp_secret = ?, totp_enabled_at = NULL, updated_at = ? WHERE id = ?").run(
    secret,
    nowIso(),
    actor.id,
  );
  const account = actor.email ?? actor.phone ?? actor.id;
  return {
    secret,
    otpauthUrl: `otpauth://totp/${encodeURIComponent(`Winger Connect:${account}`)}?secret=${secret}&issuer=${encodeURIComponent("Winger Connect")}&algorithm=SHA1&digits=6&period=30`,
  };
}

export function confirmTotpEnrollment(actor: Actor, code: string, db: Db = getDb()): void {
  const row = db.prepare("SELECT totp_secret FROM users WHERE id = ?").get(actor.id) as
    | { totp_secret: string | null }
    | undefined;
  if (!row?.totp_secret) throw errors.conflict("Start enrolment first.");
  if (!verifyTotp(row.totp_secret, code)) throw errors.unauthenticated("That code is not valid.");
  db.prepare("UPDATE users SET totp_enabled_at = ?, updated_at = ? WHERE id = ?").run(
    nowIso(),
    nowIso(),
    actor.id,
  );
  logAudit(
    { actorId: actor.id, actorRole: actor.roles.join(","), action: "auth.2fa.enabled", entityType: "user", entityId: actor.id },
    db,
  );
}

export function verifyPhoneWithOtp(
  input: { userId: string; code: string },
  db: Db = getDb(),
): void {
  consumeOtp(input.userId, "PHONE_VERIFY", input.code, db);
  db.prepare("UPDATE users SET phone_verified_at = ?, updated_at = ? WHERE id = ?").run(
    nowIso(),
    nowIso(),
    input.userId,
  );
  logAudit(
    { actorId: input.userId, action: "auth.phone.verified", entityType: "user", entityId: input.userId },
    db,
  );
}

export async function resendPhoneOtp(userId: string, db: Db = getDb()): Promise<{ devOtp?: string }> {
  checkRateLimit(rateLimitKey("otp-send", userId), 5, 3600, db);
  const user = getUserById(userId, db);
  if (!user) throw errors.notFound();
  const code = issueOtp(userId, "PHONE_VERIFY", db);
  await notifySafely(
    {
      userId,
      channel: "SMS",
      templateKey: "auth.verify_phone",
      subject: "Your Winger Connect verification code",
      body: `Your new verification code expires in ${OTP_TTL_MINUTES} minutes.`,
    },
    db,
  );
  return isDevOtpExposed() ? { devOtp: code } : {};
}

function consumeOtp(
  userId: string,
  purpose: "PHONE_VERIFY" | "PASSWORD_RESET",
  code: string,
  db: Db,
): void {
  const row = db
    .prepare(
      `SELECT id, code_hash, expires_at, consumed_at, attempts
         FROM otp_codes WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL
        ORDER BY created_at DESC LIMIT 1`,
    )
    .get(userId, purpose) as
    | { id: string; code_hash: string; expires_at: string; consumed_at: string | null; attempts: number }
    | undefined;
  if (!row) throw errors.validation("Request a new verification code.");
  if (new Date(row.expires_at).getTime() < Date.now()) {
    throw errors.validation("That verification code has expired. Request a new one.");
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    throw errors.rateLimited("Too many incorrect codes. Request a new code.");
  }
  const matches = safeEqual(row.code_hash, hashSecret(code.replace(/\s/g, ""), otpPepper()));
  if (!matches) {
    db.prepare("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?").run(row.id);
    throw errors.unauthenticated("That verification code is not correct.");
  }
  db.prepare("UPDATE otp_codes SET consumed_at = ? WHERE id = ?").run(nowIso(), row.id);
}

export async function requestPasswordReset(
  input: { identifier: string; ip?: string | null },
  db: Db = getDb(),
): Promise<{ devOtp?: string }> {
  checkRateLimit(rateLimitKey("password-reset", input.ip ?? "unknown"), 5, 3600, db);
  const row = db
    .prepare("SELECT id FROM users WHERE lower(email) = lower(?) OR phone = ?")
    .get(input.identifier.trim(), normalizePhoneSafe(input.identifier)) as { id: string } | undefined;
  // Do not reveal whether the account exists.
  if (!row) return {};
  const code = issueOtp(row.id, "PASSWORD_RESET", db);
  await notifySafely(
    {
      userId: row.id,
      channel: "EMAIL",
      templateKey: "auth.password_reset",
      subject: "Reset your Winger Connect password",
      body: `A password reset was requested. The code expires in ${OTP_TTL_MINUTES} minutes.`,
    },
    db,
  );
  return isDevOtpExposed() ? { devOtp: code } : {};
}

export function resetPasswordWithOtp(
  input: { identifier: string; code: string; newPassword: string },
  db: Db = getDb(),
): void {
  const row = db
    .prepare("SELECT id FROM users WHERE lower(email) = lower(?) OR phone = ?")
    .get(input.identifier.trim(), normalizePhoneSafe(input.identifier)) as { id: string } | undefined;
  if (!row) throw errors.validation("That reset request could not be completed.");
  if (input.newPassword.length < 10) {
    throw errors.validation("Choose a stronger password.", { password: "Use at least 10 characters." });
  }
  consumeOtp(row.id, "PASSWORD_RESET", input.code, db);
  db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(
    hashPassword(input.newPassword),
    nowIso(),
    row.id,
  );
  db.prepare(
    "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL",
  ).run(nowIso(), row.id);
  logAudit(
    { actorId: row.id, action: "auth.password.reset", entityType: "user", entityId: row.id },
    db,
  );
}

export function updateProfile(
  actor: Actor,
  input: { fullName?: string; email?: string; phone?: string },
  db: Db = getDb(),
): PublicUser {
  const current = getUserById(actor.id, db);
  if (!current) throw errors.notFound();
  const fullName = input.fullName?.trim() ?? current.fullName;
  const email = input.email ? normalizeEmail(input.email) : current.email;
  const phone = input.phone ? normalizePhone(input.phone) : current.phone;
  if (fullName.length < 2) throw errors.validation("Enter your full name.", { fullName: "Required" });

  const clash = db
    .prepare("SELECT id, email, phone FROM users WHERE id <> ? AND (lower(email) = lower(?) OR phone = ?)")
    .get(actor.id, email ?? "", phone ?? "") as { id: string } | undefined;
  if (clash) throw errors.conflict("Another account already uses those contact details.");

  const phoneChanged = phone !== current.phone;
  db.prepare(
    `UPDATE users SET full_name = ?, email = ?, phone = ?, phone_verified_at = ?, updated_at = ? WHERE id = ?`,
  ).run(
    fullName,
    email,
    phone,
    phoneChanged ? null : current.phoneVerified ? nowIso() : null,
    nowIso(),
    actor.id,
  );
  logAudit(
    { actorId: actor.id, action: "user.profile.updated", entityType: "user", entityId: actor.id },
    db,
  );
  return getUserById(actor.id, db)!;
}

export interface Address {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  region: string;
  district: string;
  street: string;
  deliveryNotes: string | null;
  isDefault: boolean;
}

function mapAddress(row: Record<string, unknown>): Address {
  return {
    id: String(row.id),
    label: String(row.label),
    recipientName: String(row.recipient_name),
    phone: String(row.phone),
    region: String(row.region),
    district: String(row.district),
    street: String(row.street),
    deliveryNotes: (row.delivery_notes as string | null) ?? null,
    isDefault: Boolean(row.is_default),
  };
}

export function listAddresses(userId: string, db: Db = getDb()): Address[] {
  return (db
    .prepare("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC")
    .all(userId) as Record<string, unknown>[]).map(mapAddress);
}

export function createAddress(
  actor: Actor,
  input: Omit<Address, "id" | "isDefault" | "deliveryNotes"> & {
    deliveryNotes?: string | null;
    isDefault?: boolean;
  },
  db: Db = getDb(),
): Address {
  const count = (db.prepare("SELECT COUNT(*) AS c FROM addresses WHERE user_id = ?").get(actor.id) as { c: number }).c;
  if (count >= 10) throw errors.conflict("You can save up to 10 delivery addresses.");
  if (!input.recipientName.trim() || !input.region.trim() || !input.district.trim() || !input.street.trim()) {
    throw errors.validation("Complete the address fields.");
  }
  const id = newId();
  const isDefault = input.isDefault || count === 0;
  const insert = db.transaction(() => {
    if (isDefault) db.prepare("UPDATE addresses SET is_default = 0 WHERE user_id = ?").run(actor.id);
    db.prepare(
      `INSERT INTO addresses (id, user_id, label, recipient_name, phone, region, district, street, delivery_notes, is_default, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      actor.id,
      input.label || "Home",
      input.recipientName.trim(),
      normalizePhone(input.phone),
      input.region.trim(),
      input.district.trim(),
      input.street.trim(),
      input.deliveryNotes?.trim() || null,
      isDefault ? 1 : 0,
      nowIso(),
      nowIso(),
    );
  });
  insert();
  return mapAddress(db.prepare("SELECT * FROM addresses WHERE id = ?").get(id) as Record<string, unknown>);
}

export function deleteAddress(actor: Actor, addressId: string, db: Db = getDb()): void {
  const result = db.prepare("DELETE FROM addresses WHERE id = ? AND user_id = ?").run(addressId, actor.id);
  if (result.changes === 0) throw errors.notFound("That address was not found.");
}

export function getAddressForUser(userId: string, addressId: string, db: Db = getDb()): Address | null {
  const row = db
    .prepare("SELECT * FROM addresses WHERE id = ? AND user_id = ?")
    .get(addressId, userId) as Record<string, unknown> | undefined;
  return row ? mapAddress(row) : null;
}

export function sessionExpiryIso(days = 1): string {
  return addDays(days);
}
