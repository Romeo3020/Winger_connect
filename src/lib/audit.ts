import { getDb, newId, nowIso, type Db } from "@/lib/db";

export interface AuditInput {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

/**
 * Append-only audit trail for privileged or financially meaningful actions.
 * Never pass secrets, OTPs, password hashes or raw identity documents here.
 */
export function logAudit(input: AuditInput, db: Db = getDb()): void {
  db.prepare(
    `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, metadata, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId(),
    input.actorId ?? null,
    input.actorRole ?? null,
    input.action,
    input.entityType,
    input.entityId ?? null,
    input.metadata ? JSON.stringify(input.metadata) : null,
    input.ip ?? null,
    nowIso(),
  );
}

export interface AuditRow {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: string | null;
  ip: string | null;
  created_at: string;
}

export function listAuditLogs(
  options: { limit?: number; offset?: number; action?: string; entityType?: string } = {},
  db: Db = getDb(),
): { rows: AuditRow[]; total: number } {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (options.action) {
    clauses.push("a.action = ?");
    params.push(options.action);
  }
  if (options.entityType) {
    clauses.push("a.entity_type = ?");
    params.push(options.entityType);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT a.*, u.full_name AS actor_name
         FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
         ${where}
        ORDER BY a.created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as AuditRow[];
  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM audit_logs a ${where}`).get(...params) as {
      c: number;
    }
  ).c;
  return { rows, total };
}
