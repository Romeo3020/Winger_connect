import { NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import { safeEqual } from "@/lib/crypto";
import { expireStaleReservations } from "@/lib/modules/orders";
import { purgeRateLimits } from "@/lib/rate-limit";
import { getDb } from "@/lib/db";
import { isAppError } from "@/lib/errors";

function authorize(req: Request): boolean {
  const secret = req.headers.get("x-jobs-secret") ?? "";
  const expected = getConfig().JOBS_SECRET;
  if (!expected || !secret) return false;
  return safeEqual(secret, expected);
}

/**
 * Call from the platform scheduler (cron) every minute. Expired reservations
 * release stock so abandoned checkouts cannot lock inventory indefinitely.
 * Also expires APPROVED certificates that passed their expiry date.
 */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    if (!authorize(req)) {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "Invalid job secret." } }, { status: 403 });
    }
    const expiredOrders = expireStaleReservations();
    const expiredCertificates = getDb()
      .prepare(
        `UPDATE authenticity_certificates SET status = 'EXPIRED'
          WHERE status = 'APPROVED' AND expires_at IS NOT NULL AND expires_at < ?`,
      )
      .run(new Date().toISOString()).changes;
    const purgedLimits = purgeRateLimits();
    return NextResponse.json({ expiredOrders, expiredCertificates, purgedLimits });
  } catch (error) {
    if (isAppError(error)) {
      return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: error.status });
    }
    console.error("job_error", error);
    return NextResponse.json({ error: { code: "INTERNAL", message: "Job failed." } }, { status: 500 });
  }
}

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ error: { code: "VALIDATION_FAILED", message: "Use POST." } }, { status: 405 });
}
