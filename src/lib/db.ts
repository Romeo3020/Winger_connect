import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

/**
 * Database access. SQLite backs the V01 pilot deployment; the SQL is written to
 * stay portable to PostgreSQL (see docs/DEPLOYMENT.md). Every module goes
 * through this factory so the driver can be swapped without touching business
 * logic.
 */
export type Db = Database.Database;

let instance: Db | null = null;

export function databasePath(): string {
  return process.env.DATABASE_PATH || "./data/winger-connect.db";
}

export function getDb(): Db {
  if (instance) return instance;
  const file = databasePath();
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(/* turbopackIgnore: true */ file)), { recursive: true });
  }
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.pragma("synchronous = NORMAL");
  instance = db;
  return db;
}

export function closeDb(): void {
  if (instance) {
    instance.close();
    instance = null;
  }
}

/** Test-only helper: run against an isolated, migrated in-memory database. */
export function useTestDatabase(db: Db): void {
  instance = db;
}

export function migrationsDir(): string {
  // Works both from the repo root (tsx scripts) and from the Next.js server.
  const candidates = [
    path.resolve(process.cwd(), "db/migrations"),
    path.resolve(process.cwd(), "../db/migrations"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(/* turbopackIgnore: true */ candidate)) return candidate;
  }
  throw new Error("Could not locate db/migrations directory");
}

export function migrate(db: Db = getDb(), dir: string = migrationsDir()): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`);
  const applied = new Set(
    db.prepare("SELECT name FROM schema_migrations").all().map((r) => (r as { name: string }).name),
  );
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(/* turbopackIgnore: true */ path.join(dir, file), "utf8");
    const run = db.transaction(() => {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
        file,
        new Date().toISOString(),
      );
    });
    run();
    ran.push(file);
  }
  return ran;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function addMinutes(minutes: number, from: Date = new Date()): string {
  return new Date(from.getTime() + minutes * 60_000).toISOString();
}

export function addHours(hours: number, from: Date = new Date()): string {
  return new Date(from.getTime() + hours * 3_600_000).toISOString();
}

export function addDays(days: number, from: Date = new Date()): string {
  return new Date(from.getTime() + days * 86_400_000).toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}
