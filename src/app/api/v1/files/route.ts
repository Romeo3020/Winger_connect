import { NextResponse } from "next/server";
import { withApi, assertSameOrigin } from "@/lib/http";
import { requireActor } from "@/lib/auth/guards";
import { errors, isAppError } from "@/lib/errors";
import { saveObject, readObject, verifyObjectToken, publicUrl } from "@/lib/providers/storage";
import { getSellerByUserId, isSellerApproved } from "@/lib/modules/sellers";
import { checkRateLimit, rateLimitKey } from "@/lib/rate-limit";
import { resolveSession } from "@/lib/auth/session";

export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  checkRateLimit(rateLimitKey("upload", resolved.id), 40, 3600);

  const form = await req.formData();
  const file = form.get("file");
  const scope = String(form.get("scope") ?? "PUBLIC") === "PRIVATE" ? "PRIVATE" : "PUBLIC";
  if (!(file instanceof File)) throw errors.validation("Attach a file.");

  if (scope === "PUBLIC") {
    const seller = getSellerByUserId(resolved.id);
    if (!seller || !isSellerApproved(seller)) {
      throw errors.forbidden("Only approved Wingers can upload public product images.");
    }
  }
  // PRIVATE uploads are open to any signed-in account: a new Winger has to upload
  // their ID and shop photo before the application (and its profile) exists.
  // Private files are readable only by their uploader and staff, and a key can
  // only be attached by the account that uploaded it (assertOwnedObjectKey).

  const buffer = Buffer.from(await file.arrayBuffer());
  const stored = await saveObject({
    scope,
    originalName: file.name,
    declaredMime: file.type,
    data: buffer,
    ownerSegment: resolved.id,
  });

  return {
    status: 201,
    body: {
      objectKey: stored.objectKey,
      scope,
      mimeType: stored.mimeType,
      size: stored.size,
      url: publicUrl(stored.objectKey),
    },
  };
});

export const runtime = "nodejs";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const url = new URL(req.url);
    const key = url.searchParams.get("key");
    if (!key) throw errors.validation("A file key is required.");
    const isPublic = key.startsWith("public/");

    if (!isPublic) {
      const signed = verifyObjectToken(key, url.searchParams.get("token"));
      if (!signed) {
        const token = req.headers.get("cookie")?.match(/wc_session=([^;]+)/)?.[1];
        const actor = resolveSession(token);
        const ownerSegment = key.split("/")[1] ?? "";
        const allowed =
          actor && (actor.id === ownerSegment || actor.roles.includes("ADMIN") || actor.roles.includes("SUPPORT"));
        if (!allowed) throw errors.forbidden("This document is private.");
      }
    }

    const data = await readObject(key);
    const ext = key.split(".").pop()?.toLowerCase();
    const contentType =
      ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "content-type": contentType,
        "content-length": String(data.length),
        "content-disposition": `inline; filename="winger-file.${ext ?? "bin"}"`,
        "cache-control": isPublic ? "public, max-age=300" : "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    if (isAppError(error)) {
      return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: error.status });
    }
    console.error("file_serve_error", error);
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "The file could not be read." } },
      { status: 500 },
    );
  }
}

export const dynamic = "force-dynamic";
