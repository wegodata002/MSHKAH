import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  PWA_APP_NAME,
  PWA_ICONS,
  PWA_SHORT_NAME,
  PWA_START_URL,
  PWA_SW_VERSION,
} from "@/lib/pwa/config";
import { buildPwaManifest } from "@/lib/pwa/manifest";

describe("PWA setup", () => {
  it("uses customer menu as start URL", () => {
    expect(PWA_START_URL).toBe("/");
  });

  it("service worker does not cache API routes", () => {
    const sw = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(sw).toMatch(/isApiRequest/);
    expect(sw).toMatch(/if \(isApiRequest\(url\)\) return/);
    expect(sw).toMatch(PWA_SW_VERSION);
  });

  it("manifest defines standalone app name", () => {
    expect(PWA_APP_NAME).toBe("MISHKAT CAFE");
    expect(PWA_SHORT_NAME).toBe("MISHKAT CAFE");
    expect(PWA_ICONS.favicon).toBe("/favicon.ico");
    expect(PWA_ICONS.icon192).toBe("/icons/app-192.png");
    expect(PWA_ICONS.icon512).toBe("/icons/app-512.png");
    expect(PWA_START_URL).toBe("/");
    const manifest = buildPwaManifest("customer");
    expect(manifest.display).toBe("standalone");
    expect(manifest.name).toBe(PWA_APP_NAME);
    expect(manifest.icons?.map((i) => i.src)).toEqual([PWA_ICONS.icon192, PWA_ICONS.icon512, PWA_ICONS.maskable512]);
    expect(manifest.icons?.some((i) => i.purpose === "maskable")).toBe(true);
  });

  it("layout registers PWA manager without changing admin routes", () => {
    const layout = readFileSync(resolve(process.cwd(), "src/app/layout.tsx"), "utf8");
    expect(layout).toMatch(/PwaManager/);
    expect(layout).toContain('pwaAppMetadata("customer")');
  });
});
