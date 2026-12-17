import fs from "node:fs/promises";
import path from "node:path";
import { getConfig } from "@/lib/config";
import { hmacSha256, safeEqual } from "@/lib/crypto";
import { errors } from "@/lib/errors";
import { newId } from "@/lib/db";

export type StorageScope = "PUBLIC" | "PRIVATE";

export interface StoredObject {
  objectKey: string;
  scope: StorageScope;
  mimeType: string;
  size: number;
  originalName: string;
}

const PUBLIC_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const PRIVATE_TYPES = new Set([...PUBLIC_IMAGE_TYPES, "application/pdf"]);

function root(): string {
  return path.resolve(getConfig().OBJECT_STORAGE_LOCAL_ROOT);
}

function absoluteKey(objectKey: string): string {
  const resolved = path.resolve(root(), objectKey);
  if (!resolved.startsWith(root() + path.sep)) {
    throw errors.forbidden("Invalid storage key.");
  }
  return resolved;
}

function sniff(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP")
    return "image/webp";
  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

/**
 * Files are validated by declared type, extension AND magic bytes, then written
 * outside the web root. PRIVATE objects are only reachable through an
 * authorized route or a short-lived signed link.
 */
export async function saveObject(input: {
  scope: StorageScope;
  originalName: string;
  declaredMime: string;
  data: Buffer;
  ownerSegment: string;
}): Promise<StoredObject> {
  const config = getConfig();
  if (input.data.length === 0) throw errors.fileRejected("The file is empty.");
  if (input.data.length > config.UPLOAD_MAX_BYTES) {
    throw errors.fileRejected(
      `The file is larger than ${(config.UPLOAD_MAX_BYTES / 1024 / 1024).toFixed(1)} MB.`,
    );
  }
  const allowed = input.scope === "PUBLIC" ? PUBLIC_IMAGE_TYPES : PRIVATE_TYPES;
  if (!allowed.has(input.declaredMime)) {
    throw errors.fileRejected(`File type ${input.declaredMime || "unknown"} is not accepted.`);
  }
  const sniffed = sniff(input.data);
  if (!sniffed || !allowed.has(sniffed)) {
    throw errors.fileRejected("The file content does not match an accepted file type.");
  }
  const ext =
    sniffed === "image/jpeg" ? "jpg" : sniffed === "image/png" ? "png" : sniffed === "image/webp" ? "webp" : "pdf";
  const folder = input.scope === "PUBLIC" ? "public" : "private";
  const objectKey = `${folder}/${input.ownerSegment}/${newId()}.${ext}`;
  const target = absoluteKey(objectKey);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, input.data, { mode: 0o600 });
  return {
    objectKey,
    scope: input.scope,
    mimeType: sniffed,
    size: input.data.length,
    originalName: input.originalName.slice(0, 200),
  };
}

const OBJECT_KEY_PATTERN =
  /^(public|private)\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;

/**
 * An object key may only be attached to a record by the account that uploaded
 * it. Keys are built as `<scope>/<owner user id>/<uuid>.<ext>` by saveObject,
 * so the owner segment must match the acting user and the scope must match.
 */
export function assertOwnedObjectKey(objectKey: string, ownerId: string, scope: StorageScope): void {
  const match = OBJECT_KEY_PATTERN.exec(objectKey);
  const expectedFolder = scope === "PUBLIC" ? "public" : "private";
  if (!match || match[1] !== expectedFolder || match[2] !== ownerId) {
    throw errors.fileRejected("Upload the file again from this account, then attach it.");
  }
  if (scope === "PUBLIC" && match[3] === "pdf") {
    throw errors.fileRejected("Product images must be JPG, PNG or WebP.");
  }
}

export async function readObject(objectKey: string): Promise<Buffer> {
  try {
    return await fs.readFile(absoluteKey(objectKey));
  } catch {
    throw errors.notFound("That file is no longer available.");
  }
}

export function signObject(objectKey: string, ttlSeconds = 600): string {
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const signature = hmacSha256(getConfig().SESSION_SECRET, `${objectKey}:${expires}`);
  return `${expires}.${signature}`;
}

export function verifyObjectToken(objectKey: string, token: string | null): boolean {
  if (!token) return false;
  const [expiresRaw, signature] = token.split(".");
  const expires = Number(expiresRaw);
  if (!Number.isFinite(expires) || !signature) return false;
  if (expires * 1000 < Date.now()) return false;
  return safeEqual(hmacSha256(getConfig().SESSION_SECRET, `${objectKey}:${expires}`), signature);
}

/** Public URL for files under the public scope (served through a route handler). */
export function publicUrl(objectKey: string): string {
  return `/api/v1/files?key=${encodeURIComponent(objectKey)}`;
}

export function privateUrl(objectKey: string): string {
  return `/api/v1/files?key=${encodeURIComponent(objectKey)}&token=${signObject(objectKey, 300)}`;
}
