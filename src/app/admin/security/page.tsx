import type { Metadata } from "next";
import { requirePageStaff } from "@/lib/page-auth";
import { getUserById } from "@/lib/modules/identity";
import { TotpSetup } from "@/components/admin/AdminTools";
import { Badge, formatDateTime } from "@/components/ui";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Admin security" };

export default async function AdminSecurityPage() {
  const actor = await requirePageStaff();
  const user = getUserById(actor.id);
  const sessions = getDb()
    .prepare(
      "SELECT created_at, last_seen_at, expires_at, ip FROM sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_seen_at DESC LIMIT 8",
    )
    .all(actor.id) as { created_at: string; last_seen_at: string; expires_at: string; ip: string | null }[];

  return (
    <div className="grid grid-2" style={{ alignItems: "start", gap: "1.25rem" }}>
      <div className="card stack">
        <div className="row-between">
          <h3 style={{ fontSize: "1.15rem" }}>Two-factor authentication</h3>
          <Badge tone={user?.totpEnabled ? "success" : "gold"}>
            {user?.totpEnabled ? "enabled" : "required"}
          </Badge>
        </div>
        <TotpSetup enabled={Boolean(user?.totpEnabled)} />
        <p className="note" style={{ margin: 0 }}>
          Without an enrolled second factor you can sign in but every privileged endpoint
          returns 403. Rate limits apply to code attempts.
        </p>
      </div>

      <div className="card stack">
        <h3 style={{ fontSize: "1.15rem" }}>Active sessions</h3>
        <div className="table-wrap" style={{ border: 0 }}>
          <table className="data" style={{ minWidth: 0 }}>
            <thead>
              <tr>
                <th>Created</th>
                <th>Last seen</th>
                <th>Expires</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session, index) => (
                <tr key={`${session.created_at}-${index}`}>
                  <td>{formatDateTime(session.created_at)}</td>
                  <td>{formatDateTime(session.last_seen_at)}</td>
                  <td>{formatDateTime(session.expires_at)}</td>
                  <td className="mono tiny">{session.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note" style={{ margin: 0 }}>
          Session tokens are stored hashed. Signing out revokes only the current session;
          password resets revoke all of them.
        </p>
      </div>
    </div>
  );
}
