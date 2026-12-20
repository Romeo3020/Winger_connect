import { NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import { safeEqual } from "@/lib/crypto";
import { isAppError } from "@/lib/errors";
import { runHoldJobs } from "@/lib/modules/escrow";

function authorize(req: Request): boolean {
  const secret = req.headers.get("x-jobs-secret") ?? "";
  const expected = getConfig().JOBS_SECRET;
  if (!expected || !secret) return false;
  return safeEqual(secret, expected);
}

/**
 * Call from the platform scheduler every few minutes. It cancels and refunds
 * orders a Winger did not accept in time, releases holds whose checking window
 * ended, gives waiting payouts an approved number once it is usable, and sends
 * queued payouts and refunds to the provider. Safe to run more than once.
 */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    if (!authorize(req)) {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "Invalid job secret." } }, { status: 403 });
    }
    return NextResponse.json(await runHoldJobs());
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
