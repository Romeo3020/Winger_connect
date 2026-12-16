import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { requireAdminTwoFactor, requireStaff } from "@/lib/auth/guards";
import { getDb, nowIso } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { errors } from "@/lib/errors";

export const GET = withApi(async ({ req, actor }) => {
  requireStaff(actor);
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().toLowerCase();
  const rows = getDb()
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone, u.status, u.created_at, u.phone_verified_at, u.totp_enabled_at,
              (SELECT GROUP_CONCAT(role) FROM user_roles r WHERE r.user_id = u.id) AS roles,
              (SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id) AS order_count,
              (SELECT shop_name FROM winger_profiles w WHERE w.user_id = u.id) AS shop_name
         FROM users u
        WHERE (? = '' OR lower(u.full_name) LIKE ? OR lower(u.email) LIKE ? OR u.phone LIKE ?)
        ORDER BY u.created_at DESC LIMIT 50`,
    )
    .all(q, `%${q}%`, `%${q}%`, `%${q}%`) as Record<string, unknown>[];
  return {
    body: {
      users: rows.map((row) => ({
        id: String(row.id),
        fullName: String(row.full_name),
        email: (row.email as string | null) ?? null,
        phone: (row.phone as string | null) ?? null,
        status: String(row.status),
        roles: String(row.roles ?? "").split(",").filter(Boolean),
        phoneVerified: Boolean(row.phone_verified_at),
        totpEnabled: Boolean(row.totp_enabled_at),
        shopName: (row.shop_name as string | null) ?? null,
        orderCount: Number(row.order_count),
        createdAt: String(row.created_at),
      })),
    },
  };
});

const schema = z.object({
  userId: z.string().uuid(),
  status: z.enum(["ACTIVE", "SUSPENDED", "CLOSED"]),
  reason: z.string().min(10).max(400),
});

export const PATCH = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const admin = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  const target = getDb().prepare("SELECT id, full_name, status FROM users WHERE id = ?").get(body.userId) as
    | { id: string; full_name: string; status: string }
    | undefined;
  if (!target) throw errors.notFound("That user was not found.");
  if (target.id === admin.id) throw errors.invalidState("You cannot change your own account status.");
  getDb()
    .prepare("UPDATE users SET status = ?, updated_at = ? WHERE id = ?")
    .run(body.status, nowIso(), body.userId);
  if (body.status !== "ACTIVE") {
    getDb().prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(nowIso(), body.userId);
  }
  logAudit(
    {
      actorId: admin.id,
      actorRole: "ADMIN",
      action: "user.status_changed",
      entityType: "user",
      entityId: body.userId,
      metadata: { from: target.status, to: body.status, reason: body.reason },
    },
  );
  return { body: { status: body.status } };
});
