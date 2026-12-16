import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { createAddress, listAddresses } from "@/lib/modules/identity";
import { requireActor } from "@/lib/auth/guards";

const schema = z.object({
  label: z.string().min(1).max(40).optional(),
  recipientName: z.string().min(2).max(120),
  phone: z.string().min(9).max(20),
  region: z.string().min(2).max(80),
  district: z.string().min(2).max(80),
  street: z.string().min(4).max(240),
  deliveryNotes: z.string().max(300).optional(),
  isDefault: z.boolean().optional(),
});

export const GET = withApi(async ({ actor }) => {
  const resolved = requireActor(actor);
  return { body: { addresses: listAddresses(resolved.id) } };
});

export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  const body = schema.parse(await readJson(req));
  return { status: 201, body: { address: createAddress(resolved, { ...body, label: body.label ?? "Home" }) } };
});
