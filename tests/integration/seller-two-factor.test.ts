import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { authenticate, completeTotpLogin, confirmTotpEnrollment, startTotpEnrollment } from "@/lib/modules/identity";
import { totpCode } from "@/lib/auth/totp";
import { actorFor, createSeller, createUser, freshDb } from "../helpers/db";

let db: Db;

beforeEach(() => {
  db = freshDb();
});

describe("two-step sign-in for Wingers", () => {
  it("asks an enrolled Winger for a code at every sign-in", () => {
    const adminId = createUser(db, { roles: ["ADMIN"], name: "Admin" }).id;
    const seller = createSeller(db, { approved: true, adminId });
    const user = db.prepare("SELECT email FROM users WHERE id = ?").get(seller.userId) as { email: string };

    const before = authenticate({ identifier: user.email, password: "TestPassword!1" }, db);
    expect(before.status).toBe("SESSION_CREATED");

    const { secret } = startTotpEnrollment(actorFor(db, seller.userId), db);
    confirmTotpEnrollment(actorFor(db, seller.userId), totpCode(secret), db);

    const after = authenticate({ identifier: user.email, password: "TestPassword!1" }, db);
    expect(after.status).toBe("TOTP_REQUIRED");
    expect(after.token).toBeUndefined();
    expect(after.challenge).toBeTruthy();
    const challenge = after.challenge!;

    expect(() => completeTotpLogin({ userId: seller.userId, code: "000000", challenge }, db)).toThrow();
    const session = completeTotpLogin({ userId: seller.userId, code: totpCode(secret), challenge }, db);
    expect(session.token).toBeTruthy();
    // The challenge works once only.
    expect(() => completeTotpLogin({ userId: seller.userId, code: totpCode(secret), challenge }, db)).toThrow(/timed out/);
  });

  it("does not accept a code without a fresh password step", () => {
    const customer = createUser(db, { name: "Buyer" });
    const { secret } = startTotpEnrollment(actorFor(db, customer.id), db);
    confirmTotpEnrollment(actorFor(db, customer.id), totpCode(secret), db);
    expect(() =>
      completeTotpLogin({ userId: customer.id, code: totpCode(secret), challenge: "made-up-challenge-value" }, db),
    ).toThrow(/timed out/);
    // A challenge for one account cannot open another.
    const other = createUser(db, { name: "Other" });
    const otherSecret = startTotpEnrollment(actorFor(db, other.id), db).secret;
    confirmTotpEnrollment(actorFor(db, other.id), totpCode(otherSecret), db);
    const otherLogin = authenticate({ identifier: (db.prepare("SELECT email FROM users WHERE id = ?").get(other.id) as { email: string }).email, password: "TestPassword!1" }, db);
    expect(() =>
      completeTotpLogin({ userId: customer.id, code: totpCode(secret), challenge: otherLogin.challenge! }, db),
    ).toThrow(/timed out/);
  });

  it("refuses to restart enrolment once two-step sign-in is on", () => {
    const customer = createUser(db, { name: "Buyer" });
    const { secret } = startTotpEnrollment(actorFor(db, customer.id), db);
    confirmTotpEnrollment(actorFor(db, customer.id), totpCode(secret), db);
    expect(() => startTotpEnrollment(actorFor(db, customer.id), db)).toThrow(/already enabled/);
    const row = db.prepare("SELECT totp_enabled_at FROM users WHERE id = ?").get(customer.id) as {
      totp_enabled_at: string | null;
    };
    expect(row.totp_enabled_at).not.toBeNull();
  });
});
