import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Category, Product } from "@/types";
import { DEFAULT_CATEGORY_SETTING, DEFAULT_PAGE_CUSTOM_SETTINGS, DEFAULT_PDF_DRAFT, type MenuPage, type PdfLanguage, type PdfMenuDraft } from "@/types/pdf-menu";
import { buildWizardPages, selectedCategoriesWithProducts } from "@/lib/pdf-menu/build-wizard-pages";
import { MENU_TEXTS, menuDirection, resolveMenuLanguage } from "@/lib/pdf-menu/menu-language";
import { preparePdfExportNode } from "@/lib/pdf-menu/pdf-safe-color";
import { loadPdfDraft } from "@/lib/pdf-menu/draft-storage";
import { WIZARD_TEMPLATES } from "@/lib/pdf-menu/page-templates";
import { PDF_COLOR_THEMES } from "@/lib/pdf-menu/color-themes";
import { ADMIN_TRANSLATIONS } from "@/data/admin-translations";
import type { AppSettings } from "@/services/settingsService";
import { MenuPageRenderer } from "@/features/admin/menu-builder/menu-page-renderer";

const uiLocale = vi.hoisted(() => ({ current: "en" as "he" | "ar" | "en" }));
vi.mock("@/components/providers/locale-provider", async () => {
  const { ADMIN_TRANSLATIONS: T } = await import("@/data/admin-translations");
  return {
    useLocale: () => ({
      locale: uiLocale.current,
      dir: uiLocale.current === "en" ? "ltr" : "rtl",
      t: (key: string, fallback?: string) => T[uiLocale.current][key] ?? fallback ?? key,
    }),
  };
});
vi.mock("@/features/admin/image-upload", () => ({ ImageUpload: () => null }));
vi.mock("@/services/storageService", () => ({ uploadSettingsImage: vi.fn() }));

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const ARABIC = /[؀-ۿ]/;
const WIZARD_FILES = ["wizard-admin", "step-categories", "step-products", "step-layout", "step-design", "step-preview"].map(
  (name) => `src/features/admin/menu-builder/wizard/${name}.tsx`
);

function category(id: string): Category {
  return { id, name_he: "שתייה קרה", name_ar: "مشروبات باردة", name_en: "Cold drinks", icon: "", image: "", color: "", sortOrder: 0, active: true };
}

function product(id: string): Product {
  return {
    id,
    name_he: "אייס לאטה",
    name_ar: "آيس لاتيه",
    name_en: "Iced latte",
    description_he: "אספרסו, חלב וקרח",
    description_ar: "إسبريسو وحليب وثلج",
    description_en: "Espresso, milk and ice",
    categoryId: "cold",
    price: 18,
    cost: 0,
    profit: 0,
    businessType: "cafe",
    image: "",
    isPopular: false,
    isNew: false,
    available: true,
    active: true,
    sortOrder: 0,
    createdAt: "",
    updatedAt: "",
  } as Product;
}

const settings = {
  storeName: "משכאת קפה",
  storeNameI18n: { ar: "مشكاة كافيه", en: "MISHKAT CAFE" },
  logoUrl: "",
  storeImageUrl: "",
  phone: "",
  social: { instagram: "", facebook: "", whatsapp: "" },
} as unknown as AppSettings;

function build(menuLanguage: PdfLanguage | null) {
  const draft: PdfMenuDraft = { ...DEFAULT_PDF_DRAFT, selectedCategoryIds: ["cold"], showQr: false, menuLanguage };
  const language = menuLanguage ?? "ar";
  const cats = selectedCategoriesWithProducts(draft, [category("cold")], [product("p1")], language);
  return buildWizardPages(draft, cats, settings, "", "");
}

describe("menu language", () => {
  it("English reads left to right, Hebrew and Arabic right to left", () => {
    expect(menuDirection("en")).toBe("ltr");
    expect(menuDirection("he")).toBe("rtl");
    expect(menuDirection("ar")).toBe("rtl");
  });

  it("starts in the interface language and keeps the language picked in the wizard", () => {
    expect(resolveMenuLanguage({ menuLanguage: null }, "he")).toBe("he");
    expect(resolveMenuLanguage({ menuLanguage: "en" }, "he")).toBe("en");
    expect(resolveMenuLanguage({ menuLanguage: "xx" as PdfLanguage }, "ar")).toBe("ar");
  });

  it("a draft saved before the picker loads without a language (follows the interface)", () => {
    window.localStorage.setItem("mishkat-pdf-menu-draft", JSON.stringify({ selectedCategoryIds: ["a"] }));
    expect(loadPdfDraft().menuLanguage).toBeNull();
    window.localStorage.removeItem("mishkat-pdf-menu-draft");
  });
});

describe("the menu the wizard builds", () => {
  it.each([
    ["en", "ltr", "PDF menu", "Menu", "MISHKAT CAFE", "Iced latte"],
    ["he", "rtl", "תפריט PDF", "התפריט", "משכאת קפה", "אייס לאטה"],
    ["ar", "rtl", "قائمة PDF", "القائمة", "مشكاة كافيه", "آيس لاتيه"],
  ] as const)("%s: direction, template name, cover subtitle, business name and products in that language", (language, dir, name, subtitle, business, productName) => {
    const { menuTemplate, pages } = build(language);
    expect(menuTemplate.language).toBe(language);
    expect(menuTemplate.direction).toBe(dir);
    expect(menuTemplate.name).toBe(name);
    expect(menuTemplate.coverSettings.subtitle).toBe(subtitle);
    expect(menuTemplate.coverSettings.businessName).toBe(business);
    expect(menuTemplate.footerSettings.businessName).toBe(business);
    expect(pages.flatMap((p) => p.categories.flatMap((c) => c.products.map((x) => x.name)))).toEqual([productName]);
  });

  it("a draft without a language stays Arabic, as before", () => {
    const { menuTemplate } = build(null);
    expect(menuTemplate.language).toBe("ar");
    expect(menuTemplate.direction).toBe("rtl");
  });
});

describe("the printed page", () => {
  it.each([
    ["en", "ltr"],
    ["he", "rtl"],
    ["ar", "rtl"],
  ] as const)("%s: the page and the descriptions follow the menu direction", (language, dir) => {
    const { pages, menuTemplate } = build(language);
    const content = pages.find((p) => p.pageKind === "content")!;
    for (const mode of ["preview", "export"] as const) {
      const { container, unmount } = render(createElement(MenuPageRenderer, { page: content, menuTemplate, mode }));
      const root = container.querySelector(".menu-pdf-page") as HTMLElement;
      expect(root.getAttribute("dir")).toBe(dir);
      expect(root.getAttribute("lang")).toBe(language);
      expect(root.style.direction).toBe(dir);
      expect(root.style.textAlign).toBe("start");
      const description = container.querySelector("[data-product-description]") as HTMLElement;
      expect(description.getAttribute("dir")).toBeNull();
      expect(description.style.direction).toBe("");
      unmount();
    }
  });

  it("the cover's subtitle and \"scan to order\" are in the menu language", () => {
    for (const language of ["he", "ar", "en"] as const) {
      const { pages, menuTemplate } = build(language);
      const cover = pages.find((p) => p.pageKind === "cover")!;
      const withQr = { ...menuTemplate, coverSettings: { ...menuTemplate.coverSettings, subtitle: "", showQr: true, qrUrl: "data:image/png;base64,xx" } };
      const { container, unmount } = render(createElement(MenuPageRenderer, { page: cover, menuTemplate: withQr, mode: "preview" }));
      expect(container.textContent).toContain(MENU_TEXTS[language].coverSubtitle);
      expect(container.textContent).toContain(MENU_TEXTS[language].scanToOrder);
      unmount();
    }
  });

  it("an empty page says so in the menu language", () => {
    const { menuTemplate } = build("en");
    const empty: MenuPage = {
      id: "empty",
      pageNumber: 1,
      sortOrder: 0,
      pageTemplateId: "elegant",
      pageKind: "content",
      usedCapacity: 0,
      categories: [],
      locked: false,
      customSettings: { ...DEFAULT_PAGE_CUSTOM_SETTINGS },
      recommendedTemplateId: "elegant",
    };
    const { container } = render(createElement(MenuPageRenderer, { page: empty, menuTemplate, mode: "preview" }));
    expect(container.textContent).toContain("Empty page");
    void DEFAULT_CATEGORY_SETTING;
  });

  it("the renderer and the exporter no longer fix the direction to right-to-left", () => {
    const renderer = read("src/features/admin/menu-builder/menu-page-renderer.tsx");
    expect(renderer).not.toMatch(/dir="rtl"|direction: "rtl"|textAlign: "right"|lang="ar"/);
    expect(renderer).not.toMatch(ARABIC);
    const exporter = read("src/features/admin/menu-builder/pdf-exporter.tsx");
    expect(exporter).toContain('direction: template.direction ?? "rtl"');
    expect(exporter).toContain("doc.documentElement.dir = template.direction");
    expect(exporter).toContain("preparePdfExportNode(el, direction)");
    expect(exporter).toContain("preparePdfExportNode(clonedEl, direction)");
    expect(exporter).not.toMatch(/^\s*direction: rtl;/m);
  });

  it("the shared capture step takes the direction; invoices and reports keep right-to-left", () => {
    const ltr = document.createElement("div");
    preparePdfExportNode(ltr, "ltr");
    expect(ltr.style.direction).toBe("ltr");
    const other = document.createElement("div");
    preparePdfExportNode(other);
    expect(other.style.direction).toBe("rtl");
  });
});

describe("the wizard's own texts", () => {
  it("no Arabic is written into the wizard any more", () => {
    for (const file of WIZARD_FILES) {
      const lines = read(file).split("\n").filter((line) => ARABIC.test(line));
      // The only Arabic left: the "، " list separator used when the interface is Arabic.
      expect(lines.every((line) => line.includes('locale === "ar" ? "، "')), file).toBe(true);
    }
  });

  it("every key the wizard uses exists in Hebrew, Arabic and English", () => {
    const used = new Set<string>();
    for (const file of WIZARD_FILES) {
      for (const match of read(file).matchAll(/t\("(admin\.pdfMenu\.[^"]+)"\)/g)) used.add(match[1]!);
    }
    for (const step of [1, 2, 3, 4, 5]) used.add(`admin.pdfMenu.step.${step}`);
    for (const size of ["AUTO", "QUARTER", "HALF", "THREE_QUARTERS", "FULL"]) used.add(`admin.pdfMenu.size.${size}`);
    for (const color of ["primary", "secondary", "background", "text", "accent"]) used.add(`admin.pdfMenu.color.${color}`);
    for (const tmpl of WIZARD_TEMPLATES) used.add(`admin.pdfMenu.template.${tmpl.id}.desc`);
    for (const theme of PDF_COLOR_THEMES) used.add(`admin.pdfMenu.theme.${theme.id}`);
    expect(used.size).toBeGreaterThan(70);
    for (const locale of ["he", "ar", "en"] as const) {
      for (const key of used) expect(ADMIN_TRANSLATIONS[locale][key], `${locale} ${key}`).toBeTruthy();
    }
    expect(ADMIN_TRANSLATIONS.en["admin.pdfMenu.export.error"]).not.toMatch(ARABIC);
    expect(ADMIN_TRANSLATIONS.he["admin.pdfMenu.export.error"]).not.toMatch(ARABIC);
  });

  it("the wizard follows the interface direction", () => {
    expect(read("src/features/admin/menu-builder/wizard/wizard-admin.tsx")).toContain("md:-mx-6 md:-my-8\" dir={dir}>");
    expect(read("src/features/admin/menu-builder/wizard/step-design.tsx")).toContain("rtl:space-x-reverse");
  });

  it("the design step: texts in the interface language, a menu-language picker that starts on the interface language", async () => {
    const { StepDesign } = await import("@/features/admin/menu-builder/wizard/step-design");
    const onMenuLanguage = vi.fn();
    for (const locale of ["en", "he", "ar"] as const) {
      uiLocale.current = locale;
      const { unmount } = render(
        createElement(StepDesign, {
          draft: { ...DEFAULT_PDF_DRAFT },
          menuLanguage: locale,
          logoUrl: "/logo.png",
          hasOrderUrl: true,
          categoryNames: {},
          onChange: vi.fn(),
          onMenuLanguage,
        })
      );
      const T = ADMIN_TRANSLATIONS[locale];
      expect(screen.getByText(T["admin.pdfMenu.design.title"]!)).toBeTruthy();
      expect(screen.getByText(T["admin.pdfMenu.design.language"]!)).toBeTruthy();
      expect(screen.getByText(T["admin.pdfMenu.theme.rose-cream"]!)).toBeTruthy();
      expect(screen.getByText(T["admin.pdfMenu.template.elegant.desc"]!)).toBeTruthy();
      // The language picker (the text-size buttons are radios too, in their own group).
      const radios = within(screen.getByTestId("pdf-menu-language")).getAllByRole("radio");
      expect(radios.map((r) => r.textContent)).toEqual(["עברית", "العربية", "English"]);
      expect(radios.find((r) => r.getAttribute("aria-checked") === "true")?.getAttribute("lang")).toBe(locale);
      expect(screen.getByRole("radio", { name: "English" }).getAttribute("dir")).toBe("ltr");
      unmount();
    }
    uiLocale.current = "he";
    render(
      createElement(StepDesign, {
        draft: { ...DEFAULT_PDF_DRAFT },
        menuLanguage: "he",
        logoUrl: "",
        hasOrderUrl: true,
        categoryNames: {},
        onChange: vi.fn(),
        onMenuLanguage,
      })
    );
    fireEvent.click(screen.getByRole("radio", { name: "English" }));
    expect(onMenuLanguage).toHaveBeenCalledWith("en");
  });

  it("layout and design steps: category names in the interface language, a split part reads \"— continued\"", async () => {
    const { wizardCategoryNames } = await import("@/features/admin/menu-builder/wizard/wizard-text");
    const ids = ["sale", "sale__p2", "sale__p3", "drinks"];
    expect(wizardCategoryNames({ sale: "מבצעים", drinks: "שתייה" }, ids, "he")).toMatchObject({
      sale: "מבצעים",
      sale__p2: "מבצעים — המשך",
      sale__p3: "מבצעים — המשך",
      drinks: "שתייה",
    });
    expect(wizardCategoryNames({ sale: "حملات مشكاة" }, ["sale", "sale__p2"], "ar")).toMatchObject({ sale: "حملات مشكاة", sale__p2: "حملات مشكاة — متابعة" });
    expect(wizardCategoryNames({ sale: "SALE" }, ["sale", "sale__p2"], "en")).toMatchObject({ sale: "SALE", sale__p2: "SALE — continued" });
    // A category that is gone keeps its id, as before.
    expect(wizardCategoryNames({}, ["gone__p2"], "en").gone__p2).toBe("gone — continued");
  });

  it("the wizard takes those names from the interface language, not from the menu language", () => {
    const src = read("src/features/admin/menu-builder/wizard/wizard-admin.tsx");
    expect(src).toContain("interfaceNames[c.id] = getLocalizedName(c, locale)");
    expect(src).toContain("return wizardCategoryNames(interfaceNames, ids, locale)");
    expect(src).not.toContain("map[c.setting.categoryId] = c.category.name");
  });

  it("the layout step shows the interface-language names it is given, with the continued part", async () => {
    const { StepLayout } = await import("@/features/admin/menu-builder/wizard/step-layout");
    const { wizardCategoryNames } = await import("@/features/admin/menu-builder/wizard/wizard-text");
    uiLocale.current = "he";
    const categoryNames = wizardCategoryNames({ sale: "מבצעים" }, ["sale", "sale__p2"], "he");
    render(
      createElement(StepLayout, {
        layoutMode: "auto",
        onLayoutMode: vi.fn(),
        pageOrder: [{ id: "p1", categoryIds: ["sale", "sale__p2"] }],
        categoryNames,
        categoryCount: 2,
        partIds: ["sale", "sale__p2"],
        hiddenPartIds: [],
        joinedInto: {},
        categorySizes: {},
        onCategorySize: vi.fn(),
        onMovePage: vi.fn(),
        onMoveCategory: vi.fn(),
        onHidePart: vi.fn(),
        onRestorePart: vi.fn(),
        onMergePart: vi.fn(),
        onSplitPart: vi.fn(),
        onReset: vi.fn(),
      })
    );
    expect(screen.getAllByText("מבצעים").length).toBeGreaterThan(0);
    expect(screen.getAllByText("מבצעים — המשך").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain("sale__p2");
  });

  it("the scaled preview page is pinned to the box's left edge, so it shows in a right-to-left column", async () => {
    const { A4Stage } = await import("@/features/admin/menu-builder/a4-stage");
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const { container } = render(createElement("div", { dir: "rtl" }, createElement(A4Stage, null, createElement("p", null, "page"))));
    const inner = container.querySelector(".preview-scale") as HTMLElement;
    expect(inner.style.position).toBe("absolute");
    expect(inner.style.left).toBe("0px");
    expect(inner.style.top).toBe("0px");
    expect(inner.style.transformOrigin).toBe("top left");
    expect((inner.parentElement as HTMLElement).style.position).toBe("relative");
    expect((inner.parentElement as HTMLElement).style.overflow).toBe("hidden");
  });

  it("the preview step counts pages in the interface language", async () => {
    const { StepPreview } = await import("@/features/admin/menu-builder/wizard/step-preview");
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    uiLocale.current = "en";
    const { pages, menuTemplate } = build("ar");
    render(createElement(StepPreview, { pages, menuTemplate, onJump: vi.fn(), onExport: vi.fn(), exporting: false }));
    expect(screen.getByText(`Pages: ${pages.length}. What you see here is what gets exported.`)).toBeTruthy();
    expect(screen.getByText(`Page 1 of ${pages.length}`)).toBeTruthy();
    expect(screen.getAllByText("Export PDF").length).toBeGreaterThan(0);
  });
});
