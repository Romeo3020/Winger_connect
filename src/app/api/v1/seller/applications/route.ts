import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { submitApplication } from "@/lib/modules/sellers";
import { requireActor } from "@/lib/auth/guards";
import { checkRateLimit, rateLimitKey } from "@/lib/rate-limit";

const documentSchema = z.object({
  documentType: z.enum(["NATIONAL_ID", "BUSINESS_LICENCE", "TIN_CERTIFICATE", "SHOP_PHOTO", "UTILITY_BILL"]),
  objectKey: z.string().min(5).max(300),
  originalName: z.string().min(1).max(200),
  mimeType: z.string().min(3).max(100),
  sizeBytes: z.number().int().min(1),
});

const schema = z.object({
  shopName: z.string().min(3).max(80),
  description: z.string().min(40).max(2000),
  region: z.string().min(2).max(80),
  district: z.string().min(2).max(80),
  publicPhone: z.string().max(20).optional(),
  publicEmail: z.string().max(200).optional(),
  craftFocus: z.string().max(80).optional(),
  documents: z.array(documentSchema).min(1).max(8),
});

export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  checkRateLimit(rateLimitKey("seller-application", resolved.id), 5, 86_400);
  const body = schema.parse(await readJson(req));
  const seller = await submitApplication(resolved, body);
  return { status: 201, body: { seller } };
});
