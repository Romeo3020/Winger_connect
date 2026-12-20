import { getDb, nowIso, type Db } from "@/lib/db";
import { getConfig } from "@/lib/config";

/**
 * Defaults mirror the recommended pending-approval defaults in
 * OPEN_DECISIONS.md. Anything business-policy shaped lives here rather than in
 * code so the owner can change it without a deployment.
 */
export const SETTING_DEFAULTS = {
  "platform.commission_bps": "0",
  "platform.name": "Winger Connect",
  "delivery.flat_fee_minor": "500000",
  "delivery.pickup_fee_minor": "0",
  "delivery.pickup_enabled": "true",
  "orders.reservation_minutes": "15",
  "orders.cancellation_window_minutes": "60",
  "catalog.max_images": "6",
  "reviews.require_delivered_order": "true",
  "pricing.show_wholesale_cost": "false",
  "seller.allow_public_certificate_files": "false",
  "hold.check_window_hours": "72",
  "hold.certified_window_hours": "168",
  "hold.seller_accept_hours": "24",
  "hold.dispute_decision_days": "5",
  "payout.number_wait_hours": "48",
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;

export function getSetting(key: SettingKey, db: Db = getDb()): string {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? SETTING_DEFAULTS[key];
}

export function getNumberSetting(key: SettingKey, db: Db = getDb()): number {
  const value = Number(getSetting(key, db));
  return Number.isFinite(value) ? value : 0;
}

export function getBooleanSetting(key: SettingKey, db: Db = getDb()): boolean {
  return getSetting(key, db) === "true";
}

export function listSettings(db: Db = getDb()): { key: string; value: string; updated_at: string | null }[] {
  const rows = db.prepare("SELECT key, value, updated_at FROM app_settings ORDER BY key").all() as {
    key: string;
    value: string;
    updated_at: string | null;
  }[];
  const map = new Map(rows.map((r) => [r.key, r]));
  return Object.keys(SETTING_DEFAULTS).map((key) => ({
    key,
    value: map.get(key)?.value ?? SETTING_DEFAULTS[key as SettingKey],
    updated_at: map.get(key)?.updated_at ?? null,
  }));
}

export function setSetting(key: SettingKey, value: string, updatedBy: string, db: Db = getDb()): void {
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  ).run(key, value, updatedBy, nowIso());
}

export function runtimeFlags() {
  const config = getConfig();
  return {
    paymentConfigured: config.PAYMENT_PROVIDER !== "UNCONFIGURED" && Boolean(config.PAYMENT_API_KEY),
    paymentProvider: config.PAYMENT_PROVIDER,
    notificationsConfigured: config.NOTIFICATION_PROVIDER !== "UNCONFIGURED",
    notificationProvider: config.NOTIFICATION_PROVIDER,
    devPaymentSimulation: config.DEV_PAYMENT_SIMULATION && config.NODE_ENV !== "production",
    demoDataEnabled: config.DEMO_DATA_ENABLED,
  };
}
