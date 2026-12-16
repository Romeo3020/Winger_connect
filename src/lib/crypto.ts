import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export function sha256(value: string): string {
  return createHmac("sha256", "winger-static").update(value).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Cryptographically random numeric OTP of the requested length. */
export function numericCode(length = 6): string {
  let code = "";
  for (let i = 0; i < length; i += 1) code += randomInt(0, 10).toString();
  return code;
}

export function hmacSha256(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Hash sensitive lookups (OTP codes, session tokens) before storing. */
export function hashSecret(secret: string, pepper: string): string {
  return hmacSha256(pepper, secret);
}

export function base64urlDecode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf8");
}
