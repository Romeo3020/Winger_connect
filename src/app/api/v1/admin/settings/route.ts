import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { SETTING_DEFAULTS, listSettings, setSetting, type SettingKey } from "@/lib/settings";
import { requireAdminTwoFactor, requireStaff } from "@/lib/auth/guards";
import { logAudit } from "@/lib/audit";
import { errors } from "@/lib/errors";

export const GET = withApi(async ({ actor }) => {
  requireStaff(actor);
  return { body: { settings: listSettings() } };
});

const schema = z.object({ key: z.string().min(3).max(80), value: z.string().max(200) });

export const PUT = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const admin = requireAdminTwoFactor(actor);
  const body = schema.parse(await readJson(req));
  if (!Object.prototype.hasOwnProperty.call(SETTING_DEFAULTS, body.key)) {
    throw errors.validation("That setting is not configurable here.");
  }
  if (!/^-?\d+(\.\d+)?$|^true$|^false$|^[\w .:-]+$/.test(body.value)) {
    throw errors.validation("That value is not accepted.");
  }
  setSetting(body.key as SettingKey, body.value, admin.id);
  logAudit(
    {
      actorId: admin.id,
      actorRole: "ADMIN",
      action: "settings.updated",
      entityType: "app_setting",
      entityId: body.key,
      metadata: { value: body.value },
    },
  );
  return { body: { settings: listSettings() } };
});
