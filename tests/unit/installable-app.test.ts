import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

const root = path.resolve(__dirname, "../..");

describe("installable web app", () => {
  const data = manifest();

  it("opens full screen from the home screen with the Winger Connect name", () => {
    expect(data.name).toBe("Winger Connect");
    expect(data.short_name).toBeTruthy();
    expect((data.short_name ?? "").length).toBeLessThanOrEqual(12);
    expect(data.display).toBe("standalone");
    expect(data.start_url).toMatch(/^\//);
    expect(data.scope).toBe("/");
    expect(data.theme_color).toBe("#123a2e");
    expect(data.background_color).toBeTruthy();
  });

  it("ships the icon sizes Android needs, including a maskable one", () => {
    const icons = data.icons ?? [];
    const sizes = icons.map((icon) => icon.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    expect(icons.some((icon) => icon.purpose === "maskable")).toBe(true);
    for (const icon of icons) {
      const file = path.join(root, "public", icon.src);
      expect(statSync(file).size).toBeGreaterThan(1000);
      const header = readFileSync(file).subarray(0, 8);
      expect(header.toString("hex")).toBe("89504e470d0a1a0a"); // PNG signature
    }
    expect(statSync(path.join(root, "public/icons/apple-touch-icon.png")).size).toBeGreaterThan(1000);
  });

  it("service worker never caches the API, private files or form posts", () => {
    const sw = readFileSync(path.join(root, "public/sw.js"), "utf8");
    expect(sw).toContain('url.pathname.startsWith("/api/")) return;');
    expect(sw).toContain('if (request.method !== "GET") return;');
    expect(sw).toContain('const OFFLINE_URL = "/offline.html"');
    // Only fingerprinted build files and icons go into the cache.
    expect(sw).toMatch(/_next\/static/);
    expect(sw).not.toMatch(/cache\.put\([^)]*api/);
  });

  it("precaches an offline page that needs no other file to show correctly", () => {
    const sw = readFileSync(path.join(root, "public/sw.js"), "utf8");
    expect(sw).toMatch(/const PRECACHE = \[OFFLINE_URL, "\/icons\/icon-192\.png"\]/);
    expect(sw).toContain("cache.addAll(PRECACHE)");
    // A slow network falls back to the offline page instead of hanging.
    expect(sw).toMatch(/NAVIGATION_TIMEOUT_MS = \d+/);
    expect(sw).toContain("fetchWithTimeout(request, NAVIGATION_TIMEOUT_MS)");

    const html = readFileSync(path.join(root, "public/offline.html"), "utf8");
    expect(html).toContain("You are offline");
    expect(html).toContain("<style>");
    // No stylesheet, script or other file that might not be cached.
    expect(html).not.toMatch(/<link[^>]+stylesheet/i);
    expect(html).not.toMatch(/<script/i);
    const assets = [...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((m) => m[1]);
    for (const asset of assets) expect(["/", "/icons/icon-192.png"]).toContain(asset);
  });
});
