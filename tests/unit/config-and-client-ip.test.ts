import { afterEach, describe, expect, it } from "vitest";
import { getConfig, resetConfigCache } from "@/lib/config";
import { clientIp } from "@/lib/http";

const env = process.env as Record<string, string | undefined>;
const saved = { ...env };

afterEach(() => {
  for (const key of Object.keys(env)) if (!(key in saved)) delete env[key];
  Object.assign(env, saved);
  resetConfigCache();
});

const STRONG = "a-strong-random-secret-value-that-is-long-enough-1234";

function productionEnv(extra: Record<string, string | undefined> = {}) {
  Object.assign(env, { NODE_ENV: "production", SESSION_SECRET: STRONG, JOBS_SECRET: STRONG, ...extra });
  delete env.DEMO_DATA_ENABLED;
  for (const [key, value] of Object.entries(extra)) if (value === undefined) delete env[key];
  resetConfigCache();
}

describe("production configuration", () => {
  it("refuses to start with the placeholder jobs secret", () => {
    productionEnv({ JOBS_SECRET: undefined });
    expect(() => getConfig()).toThrow(/JOBS_SECRET/);
  });

  it("turns demo data off in production unless it is switched on explicitly", () => {
    productionEnv();
    expect(getConfig().DEMO_DATA_ENABLED).toBe(false);
  });

  it("keeps demo data on outside production when it is not set", () => {
    delete env.DEMO_DATA_ENABLED;
    resetConfigCache();
    expect(getConfig().DEMO_DATA_ENABLED).toBe(true);
  });
});

function request(headers: Record<string, string>) {
  return { headers: new Headers(headers) };
}

describe("client IP for rate limits", () => {
  it("ignores the forgeable first X-Forwarded-For entry", () => {
    resetConfigCache();
    expect(clientIp(request({ "x-forwarded-for": "1.2.3.4, 10.0.0.9" }))).toBe("10.0.0.9");
  });

  it("uses the configured header when one is set", () => {
    env.CLIENT_IP_HEADER = "CF-Connecting-IP";
    resetConfigCache();
    expect(clientIp(request({ "cf-connecting-ip": "41.59.1.2", "x-forwarded-for": "1.2.3.4" }))).toBe("41.59.1.2");
  });

  it("falls back to x-real-ip, then a local marker", () => {
    resetConfigCache();
    expect(clientIp(request({ "x-real-ip": "41.59.1.3" }))).toBe("41.59.1.3");
    expect(clientIp(request({}))).toBe("local");
  });
});
