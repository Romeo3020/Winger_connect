import { ApiError } from "@/lib/client";

export interface UploadResult {
  objectKey: string;
  scope: "PUBLIC" | "PRIVATE";
  mimeType: string;
  size: number;
  url: string;
}

/** Uploads through the authenticated file API; the server validates type and size. */
export async function uploadFile(file: File, scope: "PUBLIC" | "PRIVATE"): Promise<UploadResult> {
  const form = new FormData();
  form.append("file", file);
  form.append("scope", scope);
  const response = await fetch("/api/v1/files", { method: "POST", body: form, credentials: "same-origin" });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      payload?.error?.code ?? "INTERNAL",
      payload?.error?.message ?? "The upload failed.",
    );
  }
  return payload as UploadResult;
}
