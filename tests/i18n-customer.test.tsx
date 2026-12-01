import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * fix/i18n-customer: what the customer sees in their language (email badge, "— continued" in the
 * printed menu, missing keys, screen-reader texts, the site / app title), business details in three
 * languages from Settings, and menu.mishkatcafe.dev → the current menu (/catalog).
 */

const ROOT = process.cwd();
const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("menu.mishkatcafe.dev → /catalog (307), /menu-display stays on the main domain", () => {
  const run = async (url: string) => {
    const { middleware } = await import("@/middleware");
    const request = new NextRequest(url, { headers: { host: new URL(url).host } });
    return middleware(request);
  };

  it.each(["/", "/menu-display", "/catalog", "/whatever/deep"])("menu host %s → https://mishkatcafe.dev/catalog (temporary)", async (path) => {
    const response = await run(`https://menu.mishkatcafe.dev${path}`);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://mishkatcafe.dev/catalog");
  });

  it("keeps the query (?table=…), so old table QR codes still land on their table", async () => {
    const response = await run("https://menu.mishkatcafe.dev/?table=5&utm=qr");
    expect(response.headers.get("location")).toBe("https://mishkatcafe.dev/catalog?table=5&utm=qr");
  });

  it("ordering APIs stay blocked on the menu host; other APIs pass", async () => {
    expect((await run("https://menu.mishkatcafe.dev/api/orders")).status).toBe(403);
    const ok = await run("https://menu.mishkatcafe.dev/api/catalog/bundles");
    expect(ok.headers.get("location")).toBeNull();
    expect(ok.status).toBe(200);
  });

  it("the main domain still serves /menu-display (no redirect)", async () => {
    const response = await run("https://mishkatcafe.dev/menu-display");
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("menuHostRedirectUrl", async () => {
    const { menuHostRedirectUrl } = await import("@/lib/domains/host-routing");
    expect(menuHostRedirectUrl()).toBe("https://mishkatcafe.dev/catalog");
    expect(menuHostRedirectUrl("?table=2")).toBe("https://mishkatcafe.dev/catalog?table=2");
  });
});

describe("email badge in the customer's language", () => {
  it("emailShell: label and direction follow the email's language", async () => {
    const { emailShell, emailBadgeLabel } = await import("@/lib/email/templates");
    expect(emailBadgeLabel("new", "he")).toBe("הזמנה חדשה");
    expect(emailBadgeLabel("new", "ar")).toBe("طلب جديد");
    expect(emailBadgeLabel("new", "en")).toBe("New order");
    expect(emailBadgeLabel("cancelled", "en")).toBe("Order cancelled");
    const en = emailShell({ title: "x", badge: "cancelled", bodyHtml: "", locale: "en" });
    expect(en).toContain("Order cancelled");
    expect(en).not.toContain("ביטול הזמנה");
    // Staff emails (no locale) stay Hebrew.
    expect(emailShell({ title: "x", badge: "new", bodyHtml: "" })).toContain("הזמנה חדשה");
  });

  it("the customer payment emails pass their language (English was right-to-left with a Hebrew badge)", async () => {
    const src = read("src/lib/email/customer-payment-templates.ts");
    expect(src.match(/badge: "new",\r?\n    locale,/g)?.length).toBe(1);
    expect(src.match(/badge: "cancelled",\r?\n    locale,/g)?.length).toBe(1);
    const shell = read("src/lib/email/templates.ts");
    expect(shell).toContain("escapeHtml(badge.label[lang] ?? badge.label.he)");
  });
});

describe("printed menu: “— continued” in the menu's language", () => {
  it("added when drawing, by language; the data keeps a clean name", async () => {
    const { displayCategoryName, continuationTitle, baseCategoryName } = await import("@/lib/pdf-menu/presentation");
    expect(continuationTitle("ארוחות בוקר")).toBe("ארוחות בוקר");
    expect(displayCategoryName("ארוחות בוקר", true, "he")).toBe("ארוחות בוקר — המשך");
    expect(displayCategoryName("فطور", true, "ar")).toBe("فطور — متابعة");
    expect(displayCategoryName("Breakfast", true, "en")).toBe("Breakfast — continued");
    expect(displayCategoryName("Breakfast", false, "en")).toBe("Breakfast");
    // Pages saved before: the Arabic suffix in the name, no flag → the menu's own language.
    expect(displayCategoryName("ארוחות בוקר — متابعة", undefined, "he")).toBe("ארוחות בוקר — המשך");
    expect(baseCategoryName("Breakfast — continued")).toBe("Breakfast");
  });

  it("the renderer draws every category title through it, with the template's language", () => {
    const src = read("src/features/admin/menu-builder/menu-page-renderer.tsx");
    expect(src).toContain('<MenuLanguageContext.Provider value={menuTemplate?.language ?? "ar"}>');
    expect(src.match(/displayCategoryName\(/g)?.length).toBe(3);
    expect(read("src/lib/pdf-menu/presentation.ts")).not.toMatch(/return `\$\{base\} — متابعة`/);
  });
});

describe("missing keys and screen-reader texts", () => {
  it("every key exists in Hebrew, Arabic and English", async () => {
    const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
    const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
    for (const locale of ["he", "ar", "en"] as const) {
      for (const key of ["common.remove", "common.share", "common.scrollLeft", "common.scrollRight", "nav.main", "nav.mobile", "site.title", "common.close", "common.loading", "catalog.categories"]) {
        expect(UI_TRANSLATIONS_SEED[locale][key], `${locale} ${key}`).toBeTruthy();
      }
      for (const key of ["admin.pos.alreadyApplied", "admin.settings.localizedHint", "admin.settings.about", "admin.settings.aboutHint", "admin.settings.hoursNote", "admin.settings.hoursNoteHint"]) {
        expect(ADMIN_TRANSLATIONS[locale][key], `${locale} ${key}`).toBeTruthy();
      }
    }
    expect(UI_TRANSLATIONS_SEED.he["site.title"]).toBe("משקאת | MISHKAT CAFE");
    expect(UI_TRANSLATIONS_SEED.ar["site.title"]).toBe("مشكاة | MISHKAT CAFE");
  });

  it("no English-only aria-label / screen-reader text left on the customer side", () => {
    for (const [file, bad] of [
      ["src/features/catalog/catalog-sections.tsx", /aria-label="Scroll (left|right)"/],
      ["src/features/catalog/menu-category-strip.tsx", /aria-label="Categories"/],
      ["src/components/layout/header.tsx", /aria-label="Main"/],
      ["src/components/layout/bottom-nav.tsx", /aria-label="Mobile"/],
      ["src/components/ui/dialog.tsx", /sr-only">Close</],
      ["src/components/brand/app-loading-screen.tsx", /sr-only">Loading</],
    ] as const) {
      expect(read(file), file).not.toMatch(bad);
    }
  });

  it("the loading screen also works before the providers (Hebrew), never throws", async () => {
    const { AppLoadingScreen } = await import("@/components/brand/app-loading-screen");
    render(<AppLoadingScreen />);
    expect(screen.getByText("טוען…")).toBeTruthy();
  });
});

describe("site and app title", () => {
  it("server default carries the three names; the app keeps one name with a three-language description", async () => {
    const { DEFAULT_SITE_TITLE } = await import("@/lib/site-title");
    expect(DEFAULT_SITE_TITLE).toBe("משקאת | MISHKAT CAFE | مشكاة");
    const layout = read("src/app/layout.tsx");
    expect(layout.match(/title: DEFAULT_SITE_TITLE,/g)?.length).toBe(3);
    expect(layout).not.toContain("مشكاة كافيه");
    expect(layout).toContain("<LocalizedDocumentTitle />");
    const { PWA_APP_NAME, PWA_DESCRIPTION } = await import("@/lib/pwa/config");
    expect(PWA_APP_NAME).toBe("Mishkat Cafe");
    for (const part of ["משקאת", "مشكاة", "MISHKAT CAFE"]) expect(PWA_DESCRIPTION).toContain(part);
  });

  it("the tab title follows the page language; info pages get “<page> | <site>”; staff screens keep theirs", async () => {
    const { localizedDocumentTitle } = await import("@/lib/site-title");
    const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
    const t = (locale: "he" | "ar" | "en") => (key: string) => UI_TRANSLATIONS_SEED[locale][key] ?? key;
    expect(localizedDocumentTitle("/", t("he"))).toBe("משקאת | MISHKAT CAFE");
    expect(localizedDocumentTitle("/catalog", t("ar"))).toBe("مشكاة | MISHKAT CAFE");
    expect(localizedDocumentTitle("/faq", t("en"))).toBe(`${UI_TRANSLATIONS_SEED.en["info.faq.title"]} | MISHKAT CAFE`);
    expect(localizedDocumentTitle("/staff", t("he"))).toBeNull();
    expect(localizedDocumentTitle("/menu-display", t("he"))).toBeNull();
  });
});

describe("business details in three languages", () => {
  it("saved fields are the Hebrew; Arabic / English next to them; a missing language falls back to Hebrew", async () => {
    const { localizedBusiness, localizedField, localizedText, normalizeLocalizedExtra, withHoursNote } = await import("@/lib/settings/localized");
    const saved = { storeName: "משקאת", address: "עין מאהל - מדخل البلدة" };
    // Data saved before this change: unchanged, shown in every language.
    for (const locale of ["he", "ar", "en"] as const) {
      expect(localizedBusiness(saved, locale)).toEqual({ storeName: "משקאת", address: saved.address, about: "", hoursNote: "" });
    }
    const full = {
      ...saved,
      storeNameI18n: { ar: "مشكاة", en: "MISHKAT CAFE" },
      addressI18n: { ar: "عين ماهل", en: "" },
      about: { he: "בית קפה", ar: "", en: "Café" },
      hoursNote: { he: "סגור בחגים", ar: "مغلق في الأعياد", en: "Closed on holidays" },
    };
    expect(localizedBusiness(full, "ar")).toEqual({ storeName: "مشكاة", address: "عين ماهل", about: "בית קפה", hoursNote: "مغلق في الأعياد" });
    expect(localizedBusiness(full, "en")).toEqual({ storeName: "MISHKAT CAFE", address: saved.address, about: "Café", hoursNote: "Closed on holidays" });
    expect(localizedField("  א  ", { ar: "  " }, "ar")).toBe("א");
    expect(localizedText(null, "en")).toBe("");
    expect(normalizeLocalizedExtra({ ar: 5, en: " x " })).toEqual({ ar: "", en: "x" });
    expect(withHoursNote("א׳–ה׳ 07:00–23:00", "סגור בחגים")).toBe("א׳–ה׳ 07:00–23:00\nסגור בחגים");
    expect(withHoursNote("", "")).toBe("");
  });

  it("read from the database with the new fields, never written over the Hebrew", () => {
    const src = read("src/services/settingsService.ts");
    for (const line of [
      "storeNameI18n: normalizeLocalizedExtra(data.storeNameI18n),",
      "addressI18n: normalizeLocalizedExtra(data.addressI18n),",
      "hoursNote: normalizeLocalizedText(data.hoursNote),",
      "about: normalizeLocalizedText(data.about),",
    ]) {
      expect(src).toContain(line);
    }
    expect(src).toContain('address: data.address ?? "",');
  });

  it("shown in the page language: footer (name, address, description, hours note), account, info pages, hero, assistant, printed menu", () => {
    const footer = read("src/components/layout/footer.tsx");
    expect(footer).toContain("const business = localizedBusiness(settings, locale);");
    expect(footer).toContain('{business.about || t("footer.about")}');
    expect(footer).toContain("data-hours-note");
    expect(read("src/features/account/account-screen.tsx")).toContain("data-hours-note");
    expect(read("src/features/info-pages/info-page-view.tsx")).toContain("data-hours-note");
    expect(read("src/features/catalog/hero-banner.tsx")).toContain("localizedField(settings?.storeName, settings?.storeNameI18n, locale)");
    expect(read("src/lib/assistant/server-data.ts")).toContain("localizedField(settingsData?.address, settingsData?.addressI18n, locale)");
    expect(read("src/features/assistant/assistant-context.tsx")).toContain("localizedField(settings?.address, settings?.addressI18n, locale)");
    // Printed menu: the business name in the menu's own language (since fix/i18n-print-menu; it was Arabic only).
    expect(read("src/lib/pdf-menu/build-wizard-pages.ts")).toContain("localizedField(settings.storeName, settings.storeNameI18n, language)");
  });

  it("Settings form: a box per language, each in its own direction; Hebrew edits the saved field", async () => {
    vi.doMock("@/components/providers/locale-provider", () => ({ useT: () => (k: string) => k, useLocale: () => ({ locale: "he", dir: "rtl" }) }));
    const { LocalizedFields } = await import("@/features/admin/localized-fields");
    const onChange = vi.fn();
    const { container } = render(<LocalizedFields field="address" label="כתובת" values={{ he: "עין מאהל", en: "Ein Mahel" }} onChange={onChange} />);
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs.map((i) => [i.getAttribute("data-locale"), i.getAttribute("dir"), i.value])).toEqual([
      ["he", "rtl", "עין מאהל"],
      ["ar", "rtl", ""],
      ["en", "ltr", "Ein Mahel"],
    ]);
    fireEvent.change(inputs[1]!, { target: { value: "عين ماهل" } });
    expect(onChange).toHaveBeenCalledWith("ar", "عين ماهل");
    const settings = read("src/features/admin/settings-admin.tsx");
    expect(settings).toContain('{ ...settings, storeName: value }');
    expect(settings).toContain('{ ...settings, addressI18n: { ...settings.addressI18n, [locale]: value } }');
    for (const field of ['field="storeName"', 'field="address"', 'field="about"', 'field="hoursNote"']) expect(settings).toContain(field);
  });
});
