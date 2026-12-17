import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { ZodError } from "zod";
import { AppError, errors, isAppError } from "@/lib/errors";
import { SESSION_COOKIE, resolveSession, type Actor } from "@/lib/auth/session";
import { getConfig } from "@/lib/config";

export interface ApiContext<P = Record<string, string>> {
  req: NextRequest;
  params: P;
  ip: string;
  actor: Actor | null;
}

export interface ApiResult {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  empty?: boolean;
}

type Handler<P> = (ctx: ApiContext<P>) => Promise<ApiResult> | ApiResult;

/**
 * The client's IP, used for rate limits and the audit log. The first
 * X-Forwarded-For entry is written by the client and can be forged, so it is
 * never trusted. Prefer the header named in CLIENT_IP_HEADER, then the last
 * X-Forwarded-For entry (added by the nearest proxy), then x-real-ip.
 */
export function clientIp(req: Pick<NextRequest, "headers">): string {
  const configured = getConfig().CLIENT_IP_HEADER;
  if (configured) {
    const value = req.headers.get(configured)?.split(",").pop()?.trim();
    if (value) return value;
  }
  const forwarded = req.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (forwarded && forwarded.length > 0) return forwarded[forwarded.length - 1]!;
  return req.headers.get("x-real-ip")?.trim() || "local";
}

export async function getActor(): Promise<Actor | null> {
  const store = await cookies();
  return resolveSession(store.get(SESSION_COOKIE)?.value);
}

export async function setSessionCookie(token: string, expiresAt: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: getConfig().NODE_ENV === "production",
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: getConfig().NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

/**
 * CSRF defence for cookie-authenticated mutations: reject cross-site Origins.
 * SameSite=Lax already blocks cross-site form posts; this closes the gap for
 * same-site subdomain tricks and non-browser clients that send Origin.
 */
export function assertSameOrigin(req: NextRequest): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("host");
  try {
    if (new URL(origin).host !== host) throw errors.forbidden("Cross-origin request blocked.");
  } catch (error) {
    if (isAppError(error)) throw error;
    throw errors.forbidden("Cross-origin request blocked.");
  }
}

export async function readJson<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw errors.validation("Send the request as application/json.");
  }
  try {
    return (await req.json()) as T;
  } catch {
    throw errors.validation("The request body is not valid JSON.");
  }
}

function errorResponse(error: unknown): NextResponse {
  if (error instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of error.issues) {
      fields[issue.path.join(".") || "form"] = issue.message;
    }
    return NextResponse.json(
      { error: { code: "VALIDATION_FAILED", message: "Please check the highlighted fields.", fields } },
      { status: 422 },
    );
  }
  if (isAppError(error)) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields ? { fields: error.fields } : {}),
        },
      },
      { status: error.status },
    );
  }
  console.error("api_unhandled_error", error instanceof Error ? error.stack ?? error.message : error);
  return NextResponse.json(
    { error: { code: "INTERNAL", message: "Something went wrong. Please try again." } },
    { status: 500 },
  );
}

export function withApi<P extends Record<string, string> = Record<string, string>>(
  handler: Handler<P>,
): (req: NextRequest, ctx: { params: Promise<P> }) => Promise<NextResponse> {
  return async (req, ctx) => {
    try {
      const params = ctx?.params ? await ctx.params : ({} as P);
      const actor = await getActor();
      const result =
        (await handler({ req, params, ip: clientIp(req), actor })) ?? {};
      if (result.empty) return new NextResponse(null, { status: result.status ?? 204 });
      const response = NextResponse.json(result.body ?? { ok: true }, {
        status: result.status ?? 200,
      });
      if (result.headers) {
        for (const [key, value] of Object.entries(result.headers)) response.headers.set(key, value);
      }
      return response;
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export function badRequest(message: string): never {
  throw new AppError("VALIDATION_FAILED", message, 422);
}
