import { getDb, type Db } from "@/lib/db";
import { errors } from "@/lib/errors";

/**
 * Fixed-window limiter persisted in the database so limits survive restarts and
 * apply across instances. Used for login, OTP, registration, checkout, reviews
 * and uploads.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  db: Db = getDb(),
): { remaining: number; resetAt: string } {
  const windowStart = Math.floor(Date.now() / 1000 / windowSeconds) * windowSeconds;
  const row = db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN rate_limits.window_start = excluded.window_start
                      THEN rate_limits.count + 1 ELSE 1 END,
         window_start = excluded.window_start
       RETURNING count, window_start`,
    )
    .get(key, windowStart) as { count: number; window_start: number };

  const resetAt = new Date((row.window_start + windowSeconds) * 1000).toISOString();
  if (row.count > limit) {
    throw errors.rateLimited(
      `Too many attempts. Try again after ${new Date(resetAt).toISOString()}.`,
    );
  }
  return { remaining: Math.max(0, limit - row.count), resetAt };
}

export function rateLimitKey(scope: string, identifier: string): string {
  return `${scope}:${identifier}`;
}

/** Housekeeping for the support tools page. */
export function purgeRateLimits(olderThanSeconds = 86_400, db: Db = getDb()): number {
  const cutoff = Math.floor(Date.now() / 1000) - olderThanSeconds;
  return db.prepare("DELETE FROM rate_limits WHERE window_start < ?").run(cutoff).changes;
}
