import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { base32Decode, base32Encode, generateTotpSecret, totpCode, verifyTotp } from "@/lib/auth/totp";
import { hmacSha256, safeEqual } from "@/lib/crypto";

describe("password hashing", () => {
  it("verifies the correct password and rejects a wrong one", () => {
    const hash = hashPassword("CorrectHorse!2026");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash).not.toContain("CorrectHorse!2026");
    expect(verifyPassword("CorrectHorse!2026", hash)).toBe(true);
    expect(verifyPassword("WrongHorse!2026", hash)).toBe(false);
  });

  it("produces a unique salt each time", () => {
    const a = hashPassword("SamePassword!1");
    const b = hashPassword("SamePassword!1");
    expect(a).not.toBe(b);
    expect(verifyPassword("SamePassword!1", a)).toBe(true);
    expect(verifyPassword("SamePassword!1", b)).toBe(true);
  });

  it("refuses short passwords and malformed hashes", () => {
    expect(() => hashPassword("short")).toThrow();
    expect(verifyPassword("whatever", "not-a-hash")).toBe(false);
  });
});

describe("TOTP (RFC 6238)", () => {
  // RFC test secret "12345678901234567890" in base32.
  const secret = base32Encode(Buffer.from("12345678901234567890"));

  it("matches the RFC 6238 SHA-1 vector for 59 seconds", () => {
    // RFC vector is 94287082 for 8 digits; our implementation returns 6 digits.
    expect(totpCode(secret, 59_000)).toBe("287082");
  });

  it("verifies the current step and tolerates one step of drift", () => {
    const now = 1_234_567_890_000;
    const code = totpCode(secret, now);
    expect(verifyTotp(secret, code, { timestampMs: now })).toBe(true);
    expect(verifyTotp(secret, code, { timestampMs: now + 30_000 })).toBe(true);
    expect(verifyTotp(secret, code, { timestampMs: now - 30_000 })).toBe(true);
    expect(verifyTotp(secret, code, { timestampMs: now + 120_000 })).toBe(false);
  });

  it("rejects malformed codes and empty secrets", () => {
    expect(verifyTotp(secret, "12345")).toBe(false);
    expect(verifyTotp(secret, "abcdef")).toBe(false);
    expect(base32Decode("!!!!")).toHaveLength(0);
  });

  it("generates 20-byte secrets", () => {
    expect(base32Decode(generateTotpSecret())).toHaveLength(20);
  });
});

describe("crypto helpers", () => {
  it("compares equal strings safely and rejects mismatched lengths", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });

  it("produces stable HMAC signatures", () => {
    const a = hmacSha256("secret", "payload");
    const b = hmacSha256("secret", "payload");
    expect(a).toBe(b);
    expect(hmacSha256("other", "payload")).not.toBe(a);
  });
});
