import { z } from "zod";

/**
 * Server-side configuration. Nothing here is exposed to the browser bundle.
 * Unknown / unapproved providers stay "UNCONFIGURED" and the application
 * refuses to pretend they work (see OPEN_DECISIONS.md).
 */
const rawSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_PATH: z.string().default("./data/winger-connect.db"),
  SESSION_SECRET: z.string().min(16).default("dev-only-session-secret-change-me-32chars"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),

  PAYMENT_PROVIDER: z.string().default("UNCONFIGURED"),
  PAYMENT_API_KEY: z.string().default(""),
  PAYMENT_WEBHOOK_SECRET: z.string().default(""),
  DEV_PAYMENT_SIMULATION: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
  /**
   * Marking an order paid by hand (for example after a bank transfer). Off by
   * default and always refused in production: real customer money must come
   * through a licensed gateway's confirmed payment, never a typed reference.
   */
  MANUAL_RECONCILIATION_ENABLED: z
    .string()
    .default("false")
    .transform((v) => v === "true"),

  NOTIFICATION_PROVIDER: z.string().default("UNCONFIGURED"),
  NOTIFICATION_FROM_EMAIL: z.string().default("no-reply@wingerconnect.local"),
  NOTIFICATION_FROM_PHONE: z.string().default(""),

  OBJECT_STORAGE_DRIVER: z.enum(["local"]).default("local"),
  OBJECT_STORAGE_LOCAL_ROOT: z.string().default("./data/uploads"),
  UPLOAD_MAX_BYTES: z.coerce.number().int().default(5 * 1024 * 1024),

  PLATFORM_CURRENCY: z.string().default("TZS"),
  PLATFORM_TIMEZONE: z.string().default("Africa/Dar_es_Salaam"),
  SITE_URL: z.string().default("http://localhost:3000"),
  JOBS_SECRET: z.string().default("dev-jobs-secret-change-me"),

  SEED_ADMIN_EMAIL: z.string().default("admin@wingerconnect.demo"),
  SEED_ADMIN_PASSWORD: z.string().default("DevAdmin!2026"),
  SEED_SELLER_PASSWORD: z.string().default("DevSeller!2026"),
  /**
   * Only true in the seeded development database. When unset it is on outside
   * production and off in production, so a live site never shows demo data or
   * development OTP codes by accident.
   */
  DEMO_DATA_ENABLED: z.enum(["true", "false"]).optional(),
  /**
   * Header that carries the real client IP, set by the proxy in front of the
   * app (for example "x-real-ip" or "cf-connecting-ip"). When empty, the last
   * X-Forwarded-For entry is used, because that one is added by the nearest
   * proxy and cannot be forged by the client.
   */
  CLIENT_IP_HEADER: z
    .string()
    .default("")
    .transform((v) => v.trim().toLowerCase()),
});

export type AppConfig = Omit<z.infer<typeof rawSchema>, "DEMO_DATA_ENABLED"> & {
  DEMO_DATA_ENABLED: boolean;
};

let cached: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (cached) return cached;
  const parsed = rawSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      `Invalid server configuration: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
    );
  }
  const config: AppConfig = {
    ...parsed.data,
    DEMO_DATA_ENABLED:
      parsed.data.DEMO_DATA_ENABLED === undefined
        ? parsed.data.NODE_ENV !== "production"
        : parsed.data.DEMO_DATA_ENABLED === "true",
  };
  if (config.NODE_ENV === "production") {
    if (isPlaceholderSecret(config.SESSION_SECRET)) {
      throw new Error("SESSION_SECRET must be set to a strong random value in production.");
    }
    if (isPlaceholderSecret(config.JOBS_SECRET) || config.JOBS_SECRET.startsWith("dev-")) {
      throw new Error("JOBS_SECRET must be set to a strong random value in production.");
    }
  }
  cached = config;
  return config;
}

export function resetConfigCache(): void {
  cached = null;
}

export function isPlaceholderSecret(value: string): boolean {
  return value.startsWith("dev-only") || value.length < 32;
}

export const isProduction = () => getConfig().NODE_ENV === "production";
export const isDevelopment = () => getConfig().NODE_ENV === "development";
export const isTest = () => getConfig().NODE_ENV === "test";
