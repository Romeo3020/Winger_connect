import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { requirePageStaff } from "@/lib/page-auth";
import { UserStatusControl } from "@/components/admin/AdminTools";
import { Badge, StatusPill, formatDate } from "@/components/ui";

export const metadata: Metadata = { title: "Users" };

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const staff = await requirePageStaff();
  const { q } = await searchParams;
  const term = (q ?? "").trim().toLowerCase();
  const users = getDb()
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone, u.status, u.created_at, u.phone_verified_at, u.totp_enabled_at,
              (SELECT GROUP_CONCAT(role) FROM user_roles r WHERE r.user_id = u.id) AS roles,
              (SELECT shop_name FROM winger_profiles w WHERE w.user_id = u.id) AS shop_name,
              (SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id) AS order_count
         FROM users u
        WHERE (? = '' OR lower(u.full_name) LIKE ? OR lower(u.email) LIKE ? OR u.phone LIKE ?)
        ORDER BY u.created_at DESC LIMIT 60`,
    )
    .all(term, `%${term}%`, `%${term}%`, `%${term}%`) as Record<string, unknown>[];
  const canManage = staff.roles.includes("ADMIN");

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <form className="row" action="/admin/users" method="get" style={{ gap: "0.5rem" }}>
        <input className="input" name="q" defaultValue={q ?? ""} placeholder="Search name, email or phone" style={{ maxWidth: "320px" }} />
        <button className="btn btn-sm" type="submit">
          Search
        </button>
      </form>

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>User</th>
              <th>Roles</th>
              <th>Shop</th>
              <th>Security</th>
              <th>Orders</th>
              <th>Joined</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={String(user.id)}>
                <td>
                  <strong>{String(user.full_name)}</strong>
                  <div className="tiny muted">{String(user.email ?? "—")}</div>
                  <div className="tiny muted mono">{String(user.phone ?? "")}</div>
                </td>
                <td>
                  <div className="chip-list">
                    {String(user.roles ?? "")
                      .split(",")
                      .filter(Boolean)
                      .map((role) => (
                        <Badge key={role} tone="muted">
                          {role.toLowerCase()}
                        </Badge>
                      ))}
                  </div>
                </td>
                <td className="muted">{user.shop_name ? String(user.shop_name) : "—"}</td>
                <td>
                  <div className="stack" style={{ gap: "0.2rem" }}>
                    <Badge tone={user.phone_verified_at ? "success" : "gold"}>
                      {user.phone_verified_at ? "phone ✓" : "phone unverified"}
                    </Badge>
                    {user.totp_enabled_at ? <Badge tone="success">2FA</Badge> : null}
                  </div>
                </td>
                <td>{Number(user.order_count)}</td>
                <td>{formatDate(String(user.created_at))}</td>
                <td>
                  <StatusPill status={String(user.status)} />
                </td>
                <td style={{ textAlign: "right" }}>
                  {canManage && String(user.id) !== staff.id ? (
                    <UserStatusControl userId={String(user.id)} status={String(user.status)} />
                  ) : (
                    <span className="tiny muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note" style={{ margin: 0 }}>
        Suspending an account revokes its sessions immediately. Role changes are not exposed
        in the UI on purpose; they require a reviewed migration or a dedicated admin flow.
      </p>
    </div>
  );
}
