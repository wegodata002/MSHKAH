import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { Category, Product } from "@/types";
import { DEFAULT_PDF_DRAFT, type MenuPage, type PdfMenuDraft } from "@/types/pdf-menu";
import {
  autoPackCategoryIds,
  buildWizardPages,
  selectedCategoriesWithProducts,
  syncPageOrder,
} from "@/lib/pdf-menu/build-wizard-pages";
import { getCategoryPresentation } from "@/lib/pdf-menu/presentation";
import { packCategories } from "@/lib/pdf-menu/pagination-engine";
import { joinedPartsByTarget, partBefore, partNumber } from "@/lib/pdf-menu/layout-edits";
import { loadPdfDraft, normalizePdfDraft } from "@/lib/pdf-menu/draft-storage";
import {
  hasMenuImageFailed,
  menuImageCandidates,
  MENU_IMAGE_WIDTH,
  preloadExportImages,
} from "@/lib/pdf-menu/menu-image";
import { ADMIN_TRANSLATIONS } from "@/data/admin-translations";
import type { AppSettings } from "@/services/settingsService";

const uiLocale = vi.hoisted(() => ({ current: "he" as "he" | "ar" | "en" }));
vi.mock("@/components/providers/locale-provider", async () => {
  const { ADMIN_TRANSLATIONS: T } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => T[uiLocale.current][key] ?? fallback ?? key;
  return {
    useLocale: () => ({ locale: uiLocale.current, dir: uiLocale.current === "en" ? "ltr" : "rtl", t }),
    useT: () => t,
  };
});
vi.mock("@/features/admin/image-upload", () => ({ ImageUpload: () => null }));
vi.mock("@/services/storageService", () => ({ uploadSettingsImage: vi.fn() }));

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const FIREBASE = "https://firebasestorage.googleapis.com/v0/b/mshkah.firebasestorage.app/o/products%2Fposter.jpg?alt=media&token=abc";

function category(id: string, sortOrder = 0): Category {
  return { id, name_he: `ק-${id}`, name_ar: `ف-${id}`, name_en: `C-${id}`, icon: "", image: "", color: "", sortOrder, active: true };
}

function product(id: string, categoryId: string, sortOrder: number, description = ""): Product {
  return {
    id,
    name_he: `מוצר ${id}`,
    name_ar: `منتج ${id}`,
    name_en: `Item ${id}`,
    description_he: description,
    description_ar: description,
    description_en: description,
    categoryId,
    price: 18,
    cost: 0,
    profit: 0,
    businessType: "cafe",
    image: "",
    isPopular: false,
    isNew: false,
    available: true,
    active: true,
    sortOrder,
    createdAt: "",
    updatedAt: "",
  } as Product;
}

const LONG = "תיאור ארוך של המוצר עם הרבה מילים כדי שהקטגוריה לא תיכנס בעמוד אחד ותתפצל לחלקים";
// "long" splits into several parts; "a" and "b" are small.
const cats = [category("long", 0), category("a", 1), category("b", 2)];
const products: Product[] = [
  ...Array.from({ length: 30 }, (_, i) => product(`l${i}`, "long", i, LONG)),
  ...Array.from({ length: 3 }, (_, i) => product(`a${i}`, "a", i)),
  ...Array.from({ length: 3 }, (_, i) => product(`b${i}`, "b", i)),
];

const settings = {
  storeName: "MISHKAT",
  storeNameI18n: {},
  logoUrl: "",
  storeImageUrl: "",
  phone: "",
  social: { instagram: "", facebook: "", whatsapp: "" },
} as unknown as AppSettings;

function draft(over: Partial<PdfMenuDraft> = {}): PdfMenuDraft {
  return { ...DEFAULT_PDF_DRAFT, selectedCategoryIds: ["long", "a", "b"], ...over };
}

const partsOf = (d: PdfMenuDraft) => selectedCategoriesWithProducts(d, cats, products, "he");
const ids = (d: PdfMenuDraft) => partsOf(d).map((c) => c.setting.categoryId);

describe("posters: a resized copy first, and a slow image is not a failed one", () => {
  it("tries the resized copy, then the full image (straight on screen, through the proxy for the PDF)", () => {
    const preview = menuImageCandidates(FIREBASE, "preview");
    expect(preview).toHaveLength(2);
    expect(preview[0]).toMatch(/^\/_next\/image\?url=/);
    expect(new URL(preview[0]!, "http://x").searchParams.get("url")).toBe(FIREBASE);
    expect(new URL(preview[0]!, "http://x").searchParams.get("w")).toBe(String(MENU_IMAGE_WIDTH.preview));
    expect(preview[1]).toBe(FIREBASE);

    const exported = menuImageCandidates(FIREBASE, "export");
    expect(new URL(exported[0]!, "http://x").searchParams.get("w")).toBe("1080");
    expect(exported[1]).toMatch(/^\/api\/media\/proxy\?url=/);

    expect(new URL(menuImageCandidates(FIREBASE, "thumb")[0]!, "http://x").searchParams.get("w")).toBe("256");
  });

  it("uses local files and other hosts as they are, and nothing for a broken value", () => {
    expect(menuImageCandidates("/logo.png", "preview")).toEqual(["/logo.png"]);
    expect(menuImageCandidates("https://example.com/a.jpg", "preview")).toEqual(["https://example.com/a.jpg"]);
    expect(menuImageCandidates("", "preview")).toEqual([]);
    expect(menuImageCandidates("blob:http://x/1", "preview")).toEqual([]);
  });

  it("uses only widths Next's image optimizer accepts by default", () => {
    const allowed = [16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];
    for (const w of Object.values(MENU_IMAGE_WIDTH)) expect(allowed).toContain(w);
    // The optimizer accepts Firebase Storage images (the same hosts the proxy allows).
    expect(read("next.config.mjs")).toContain("firebasestorage.googleapis.com");
    expect(read("next.config.mjs")).not.toMatch(/unoptimized|deviceSizes|imageSizes/);
  });

  describe("the image on the page", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("keeps waiting for a slow poster (no 4-second cut-off) and never marks it failed", async () => {
      const { SafeMenuImage } = await import("@/features/admin/menu-builder/safe-menu-image");
      const slow = FIREBASE.replace("poster", "slow-poster");
      const { container } = render(createElement(SafeMenuImage, { src: slow, mode: "preview" }));
      act(() => {
        vi.advanceTimersByTime(30000);
      });
      const img = container.querySelector("img");
      expect(img).toBeTruthy();
      expect(img!.getAttribute("src")).toMatch(/^\/_next\/image/);
      expect(hasMenuImageFailed(slow)).toBe(false);
    });

    it("falls back to the full image when the resized copy errors, and hides only when both do", async () => {
      const { SafeMenuImage } = await import("@/features/admin/menu-builder/safe-menu-image");
      const broken = FIREBASE.replace("poster", "broken-poster");
      const { container } = render(createElement(SafeMenuImage, { src: broken, mode: "preview" }));
      fireEvent.error(container.querySelector("img")!);
      expect(container.querySelector("img")!.getAttribute("src")).toBe(broken);
      expect(hasMenuImageFailed(broken)).toBe(false);
      fireEvent.error(container.querySelector("img")!);
      expect(container.querySelector("img")).toBeNull();
      expect(hasMenuImageFailed(broken)).toBe(true);
    });
  });

  describe("the PDF export's image wait", () => {
    const realImage = globalThis.Image;
    afterEach(() => {
      globalThis.Image = realImage;
      vi.useRealTimers();
    });

    function fakeImage(behaviour: (src: string) => "load" | "error" | "never") {
      globalThis.Image = class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        naturalWidth = 0;
        set src(value: string) {
          const what = behaviour(value);
          if (what === "load") {
            this.naturalWidth = 800;
            setTimeout(() => this.onload?.(), 0);
          } else if (what === "error") setTimeout(() => this.onerror?.(), 0);
        }
      } as unknown as typeof Image;
    }

    it("a poster that does not arrive in time is reported missing but not marked failed for the session", async () => {
      vi.useFakeTimers();
      fakeImage(() => "never");
      const url = FIREBASE.replace("poster", "late-poster");
      const pending = preloadExportImages([url], 12000);
      await vi.advanceTimersByTimeAsync(30000);
      expect(await pending).toEqual([url]);
      expect(hasMenuImageFailed(url)).toBe(false);
    });

    it("uses the full image when the resized one errors; marks failed only when both error", async () => {
      vi.useFakeTimers();
      fakeImage((src) => (src.startsWith("/_next/image") ? "error" : "load"));
      const ok = FIREBASE.replace("poster", "fallback-ok");
      let pending = preloadExportImages([ok], 12000);
      await vi.advanceTimersByTimeAsync(10);
      expect(await pending).toEqual([]);

      fakeImage(() => "error");
      const bad = FIREBASE.replace("poster", "both-bad");
      pending = preloadExportImages([bad], 12000);
      await vi.advanceTimersByTimeAsync(10);
      expect(await pending).toEqual([bad]);
      expect(hasMenuImageFailed(bad)).toBe(true);
    });

    it("the exporter waits up to 12 s per image (was 4 s) and does not wait twice for a missing one", () => {
      const exporter = read("src/features/admin/menu-builder/pdf-exporter.tsx");
      expect(exporter).toContain("preloadExportImages(originals, EXPORT_IMAGE_TIMEOUT_MS)");
      expect(exporter).not.toContain("preloadExportImages(originals, 4000)");
      expect(exporter).toContain("!missing.has(url)");
      expect(read("src/features/admin/menu-builder/safe-menu-image.tsx")).not.toContain("setTimeout");
    });
  });
});

describe("the size from Advanced is kept when a category splits", () => {
  it("auto: a long category still becomes full pages, as before", () => {
    const parts = partsOf(draft()).filter((c) => c.setting.categoryId.startsWith("long"));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((c) => c.computedSize === 100)).toBe(true);
  });

  it("half on a long category: full pages, then a last part of half a page that keeps the size", () => {
    const parts = partsOf(draft({ categorySizes: { long: "HALF" } })).filter((c) => c.setting.categoryId.startsWith("long"));
    const last = parts[parts.length - 1]!;
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.slice(0, -1).every((c) => c.computedSize === 100)).toBe(true);
    expect(last.computedSize).toBe(50);
    expect(last.setting.pageSize).toBe("HALF");
    expect(last.continuation).toBe(true);
    const height = getCategoryPresentation({ productCount: last.products.length, imageCount: 0, products: last.products, templateId: "elegant", budgetPx: 450 }).contentHeight;
    if (last.products.length > 1) expect(height).toBeLessThanOrEqual(450);
    // Every product is still there, once.
    expect(parts.flatMap((c) => c.products.map((p) => p.id)).sort()).toEqual(products.filter((p) => p.categoryId === "long").map((p) => p.id).sort());
  });

  it("the next category fills the rest of that last page; no extra half-empty pages", () => {
    const half = partsOf(draft({ categorySizes: { long: "HALF" } }));
    const pages = autoPackCategoryIds(half);
    const lastLong = half.filter((c) => c.setting.categoryId.startsWith("long")).pop()!.setting.categoryId;
    const shared = pages.find((group) => group.includes(lastLong))!;
    expect(shared.length).toBe(2);
    // At most one page more than automatic (when the leftover is bigger than half a page).
    expect(pages.length).toBeLessThanOrEqual(autoPackCategoryIds(partsOf(draft())).length + 1);
    expect(half.filter((c) => c.setting.categoryId.startsWith("long")).filter((c) => c.computedSize < 100)).toHaveLength(1);
    for (const group of pages) {
      const sources = group.map((id) => id.replace(/__p\d+$/, ""));
      expect(new Set(sources).size).toBe(sources.length);
    }
  });

  it("a category that fits takes the chosen size whole, as before", () => {
    const a = partsOf(draft({ categorySizes: { a: "THREE_QUARTERS" } })).filter((c) => c.setting.categoryId === "a");
    expect(a).toHaveLength(1);
    expect(a[0]!.computedSize).toBe(75);
    // A part never shares a page with the part before it (two parts of one category).
    const pages = packCategories(partsOf(draft({ categorySizes: { long: "QUARTER" } })));
    for (const page of pages) {
      const sources = page.map((c) => c.setting.categoryId.replace(/__p\d+$/, ""));
      expect(new Set(sources).size).toBe(sources.length);
    }
  });

  it("the size list in Advanced shows one row per category (no row per part)", () => {
    const layout = read("src/features/admin/menu-builder/wizard/step-layout.tsx");
    expect(layout).toContain("partIds.map(sourceCategoryId)");
    expect(layout).toContain("data-layout-size={id}");
  });
});

describe("remove, put back, move, join and split parts (step 3)", () => {
  it("knows parts and which part a joined one belongs to", () => {
    expect(partNumber("long")).toBe(1);
    expect(partNumber("long__p3")).toBe(3);
    expect(partBefore(["long", "long__p2", "long__p3"], "long__p3")).toBe("long__p2");
    expect(partBefore(["long", "long__p3"], "long__p3")).toBe("long");
    expect(joinedPartsByTarget(["long", "a"], ["long__p2", "long__p3"])).toEqual({ long: ["long__p2", "long__p3"] });
    expect(joinedPartsByTarget(["a"], ["gone__p2"])).toEqual({});
  });

  it("join puts a continued part's products back into the part before it", () => {
    const before = partsOf(draft()).filter((c) => c.setting.categoryId.startsWith("long"));
    const second = before[1]!;
    const after = partsOf(draft({ mergedPartIds: [second.setting.categoryId] })).filter((c) => c.setting.categoryId.startsWith("long"));
    expect(after).toHaveLength(before.length - 1);
    expect(after.map((c) => c.setting.categoryId)).not.toContain(second.setting.categoryId);
    expect(after[0]!.products).toHaveLength(before[0]!.products.length + second.products.length);
    expect(after[0]!.continuation).toBe(false);
    // Split again: the part is back as it was.
    expect(ids(draft())).toEqual(before.map((c) => c.setting.categoryId).concat(["a", "b"]).filter((id, i, all) => all.indexOf(id) === i));
  });

  it("a removed part is not printed; auto packs the rest, manual keeps its place for 'put back'", () => {
    const d = draft();
    const parts = partsOf(d);
    const target = "a";
    const auto = buildWizardPages(draft({ hiddenPartIds: [target] }), parts, settings, "", "");
    expect(auto.pages.flatMap((p) => p.categories.map((c) => c.setting.categoryId))).not.toContain(target);

    const manualOrder = syncPageOrder(draft({ layoutMode: "manual", pageOrder: [] }), parts);
    const manual = draft({ layoutMode: "manual", pageOrder: manualOrder, hiddenPartIds: [target] });
    const kept = syncPageOrder(manual, parts);
    expect(kept).toBe(manual.pageOrder);
    expect(kept.flatMap((p) => p.categoryIds)).toContain(target);
    const printed = buildWizardPages(manual, parts, settings, "", "").pages.flatMap((p) => p.categories.map((c) => c.setting.categoryId));
    expect(printed).not.toContain(target);
    const restored = buildWizardPages({ ...manual, hiddenPartIds: [] }, parts, settings, "", "").pages.flatMap((p) => p.categories.map((c) => c.setting.categoryId));
    expect(restored).toContain(target);
  });

  it("when the first part is removed, the next one is printed without '— continued'", () => {
    const parts = partsOf(draft());
    const pages = buildWizardPages(draft({ hiddenPartIds: ["long"] }), parts, settings, "", "").pages;
    const printed = pages.flatMap((p) => p.categories).filter((c) => c.setting.categoryId.startsWith("long"));
    expect(printed[0]!.setting.categoryId).toBe("long__p2");
    expect(printed[0]!.continuation).toBe(false);
    expect(printed.slice(1).every((c) => c.continuation)).toBe(true);
  });

  it("manual: a part that appears again (split again) goes right after the page of the part before it", () => {
    const all = partsOf(draft());
    const second = all.find((c) => c.setting.categoryId === "long__p2")!;
    expect(second).toBeTruthy();
    const merged = draft({ layoutMode: "manual", mergedPartIds: ["long__p2"] });
    const mergedOrder = syncPageOrder({ ...merged, pageOrder: [] }, partsOf(merged));
    const manual = { ...merged, pageOrder: mergedOrder };
    const split = { ...manual, mergedPartIds: [] };
    const order = syncPageOrder(split, partsOf(split));
    const at = order.findIndex((p) => p.categoryIds.includes("long__p2"));
    expect(order[at - 1]?.categoryIds).toContain("long");
  });
});

describe("the arrangement survives going back and forth", () => {
  const parts = partsOf(draft());

  it("the page ids are stable, so a page template picked in step 4 applies in auto mode too", () => {
    const first = buildWizardPages(draft(), parts, settings, "", "");
    const second = buildWizardPages(draft(), parts, settings, "", "");
    expect(first.pages.map((p) => p.id)).toEqual(second.pages.map((p) => p.id));
    const order = syncPageOrder(draft(), parts);
    const target = order[order.length - 1]!;
    const withOverride = buildWizardPages(draft({ pageOrder: order, pageTemplateOverrides: { [target.id]: "promo" } }), parts, settings, "", "");
    expect(withOverride.pages.find((p) => p.id === target.id)?.pageTemplateId).toBe("promo");
  });

  it("nothing changed → the very same order (no re-render loop, nothing rewritten)", () => {
    const order = syncPageOrder(draft(), parts);
    expect(syncPageOrder(draft({ pageOrder: order }), parts)).toBe(order);
    const manual = draft({ layoutMode: "manual", pageOrder: order });
    expect(syncPageOrder(manual, parts)).toBe(order);
  });

  it("manual pages stay as arranged after a new template, language or text size", () => {
    const base = syncPageOrder(draft(), parts);
    // Swap two pages by hand.
    const arranged = [base[base.length - 1]!, ...base.slice(0, -1)];
    const manual = draft({ layoutMode: "manual", pageOrder: arranged });
    for (const change of [{ templateId: "minimal" as const }, { menuLanguage: "en" as const }, { fontScale: "lg" as const }, { imageFit: "contain" as const }]) {
      const next = { ...manual, ...change };
      const synced = syncPageOrder(next, selectedCategoriesWithProducts(next, cats, products, next.menuLanguage ?? "he"));
      const firstIds = synced[0]?.categoryIds;
      expect(firstIds).toEqual(arranged[0]?.categoryIds.filter((id) => synced.flatMap((p) => p.categoryIds).includes(id)));
    }
  });

  it("the wizard no longer empties the order on a new template, and keeps it in step after data loads", () => {
    const wizard = read("src/features/admin/menu-builder/wizard/wizard-admin.tsx");
    expect(wizard).not.toContain("next.pageOrder = [];");
    expect(wizard).toContain("if (!ready || !dataReady || packedCats.length === 0) return;");
  });
});

describe("an old draft loads without errors and keeps what it had", () => {
  const OLD = {
    selectedCategoryIds: ["long", "a"],
    excludedProductIds: ["a1"],
    layoutMode: "manual",
    pageOrder: [{ id: "page-x", categoryIds: ["a", "long"] }],
    templateId: "image-focus",
    colorThemeId: "black-gold",
    customColors: { primary: "#111111" },
    showLogo: false,
    showCover: true,
    showQr: false,
    currentStep: 4,
    categorySizes: { long: "HALF", "long__p2": "FULL" },
    logoOverrideUrl: "https://x/logo.png",
    pageTemplateOverrides: { "page-x": "promo" },
    menuLanguage: "ar",
  };

  afterEach(() => window.localStorage.clear());

  it("every saved field is kept; new fields get their defaults", () => {
    window.localStorage.setItem("mishkat-pdf-menu-draft", JSON.stringify(OLD));
    const loaded = loadPdfDraft();
    expect(loaded.selectedCategoryIds).toEqual(OLD.selectedCategoryIds);
    expect(loaded.excludedProductIds).toEqual(["a1"]);
    expect(loaded.layoutMode).toBe("manual");
    expect(loaded.pageOrder).toEqual(OLD.pageOrder);
    expect(loaded.templateId).toBe("image-focus");
    expect(loaded.colorThemeId).toBe("black-gold");
    expect(loaded.customColors.primary).toBe("#111111");
    expect(loaded.customColors.background).toBe(DEFAULT_PDF_DRAFT.customColors.background);
    expect([loaded.showLogo, loaded.showCover, loaded.showQr]).toEqual([false, true, false]);
    expect(loaded.currentStep).toBe(4);
    expect(loaded.categorySizes).toEqual(OLD.categorySizes);
    expect(loaded.logoOverrideUrl).toBe("https://x/logo.png");
    expect(loaded.pageTemplateOverrides).toEqual({ "page-x": "promo" });
    expect(loaded.menuLanguage).toBe("ar");
    expect(loaded.fontScale).toBe("md");
    expect(loaded.imageFit).toBe("cover");
    expect(loaded.hiddenPartIds).toEqual([]);
    expect(loaded.mergedPartIds).toEqual([]);
  });

  it("a broken field falls back alone; broken JSON gives a fresh draft, never an error", () => {
    const loaded = normalizePdfDraft({ ...OLD, pageOrder: "oops", currentStep: 9, categorySizes: { long: "HUGE" }, hiddenPartIds: [1, "a"] });
    expect(loaded.selectedCategoryIds).toEqual(OLD.selectedCategoryIds);
    expect(loaded.pageOrder).toEqual([]);
    expect(loaded.currentStep).toBe(1);
    expect(loaded.categorySizes).toEqual({});
    expect(loaded.hiddenPartIds).toEqual(["a"]);
    window.localStorage.setItem("mishkat-pdf-menu-draft", "{not json");
    expect(() => loadPdfDraft()).not.toThrow();
    expect(loadPdfDraft().selectedCategoryIds).toEqual([]);
    expect(normalizePdfDraft(null).fontScale).toBe("md");
  });

  it("an old draft builds its pages", () => {
    const loaded = normalizePdfDraft(OLD);
    const parts = selectedCategoriesWithProducts(loaded, cats, products, "ar");
    expect(() => buildWizardPages(loaded, parts, settings, "", "")).not.toThrow();
    expect(buildWizardPages(loaded, parts, settings, "", "").pages.length).toBeGreaterThan(1);
  });
});

describe("text size and whole pictures", () => {
  const sample = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `Item ${i}`, description: "Espresso, milk", price: 10, image: "", visible: true, sortOrder: i }));
  const at = (fontScale: number) => getCategoryPresentation({ productCount: 6, imageCount: 0, products: sample, templateId: "elegant", fontScale });

  it("scales names, prices and titles; descriptions never below 12px; normal is unchanged", () => {
    expect(at(1).nameSize).toBe(getCategoryPresentation({ productCount: 6, imageCount: 0, products: sample, templateId: "elegant" }).nameSize);
    expect(at(1.15).nameSize).toBeGreaterThan(at(1).nameSize);
    expect(at(0.9).nameSize).toBeLessThan(at(1).nameSize);
    expect(at(1.15).priceSize).toBeGreaterThan(at(1).priceSize);
    expect(at(0.9).descSize).toBeGreaterThanOrEqual(12);
    expect(at(1.15).contentHeight).toBeGreaterThan(at(1).contentHeight);
  });

  it("larger text never needs fewer pages", () => {
    const pagesAt = (fontScale: PdfMenuDraft["fontScale"]) => autoPackCategoryIds(partsOf(draft({ fontScale }))).length;
    expect(pagesAt("lg")).toBeGreaterThanOrEqual(pagesAt("md"));
    expect(pagesAt("md")).toBeGreaterThanOrEqual(pagesAt("sm"));
  });

  it("the page draws with the chosen text size and picture fit", async () => {
    const { MenuPageRenderer } = await import("@/features/admin/menu-builder/menu-page-renderer");
    const withImages = products.map((p) => (p.categoryId === "a" ? { ...p, image: FIREBASE } : p));
    const d = draft({ selectedCategoryIds: ["a"], templateId: "image-focus" });
    const nameSizeAt = (over: Partial<PdfMenuDraft>) => {
      const next = { ...d, ...over };
      const parts = selectedCategoriesWithProducts(next, cats, withImages, "he");
      const built = buildWizardPages(next, parts, settings, "", "");
      const page = built.pages.find((p) => p.pageKind === "content") as MenuPage;
      const view = render(createElement(MenuPageRenderer, { page, menuTemplate: built.menuTemplate, mode: "preview" }));
      const size = parseFloat((view.container.querySelector(".product-name") as HTMLElement).style.fontSize);
      const fit = (view.container.querySelector("[data-product-card] img") as HTMLElement | null)?.style.objectFit;
      view.unmount();
      return { size, fit };
    };
    const normal = nameSizeAt({});
    const large = nameSizeAt({ fontScale: "lg" });
    expect(large.size).toBeGreaterThan(normal.size);
    expect(normal.fit).toBe("cover");
    expect(nameSizeAt({ imageFit: "contain" }).fit).toBe("contain");
  });
});

describe("step 3 and step 4 screens", () => {
  async function renderLayout(over: Record<string, unknown> = {}) {
    const { StepLayout } = await import("@/features/admin/menu-builder/wizard/step-layout");
    const props = {
      layoutMode: "manual" as const,
      onLayoutMode: vi.fn(),
      pageOrder: [
        { id: "p1", categoryIds: ["long"] },
        { id: "p2", categoryIds: ["long__p2", "a"] },
      ],
      categoryNames: { long: "ארוכה", "long__p2": "ארוכה — המשך", a: "קטנה", b: "עוד" },
      categoryCount: 3,
      partIds: ["long", "long__p2", "a", "b"],
      hiddenPartIds: ["b"],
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
      ...over,
    };
    render(createElement(StepLayout, props));
    return props;
  }

  it("remove, put back, join (only on a continued part), split again and move to a new page", async () => {
    uiLocale.current = "he";
    const props = await renderLayout({ pageOrder: [{ id: "p1", categoryIds: ["long"] }, { id: "p2", categoryIds: ["long__p2", "a", "b"] }] });
    fireEvent.click(document.querySelector('[data-layout-remove="a"]')!);
    expect(props.onHidePart).toHaveBeenCalledWith("a");
    // "b" is removed: not drawn on its page, listed with "put back".
    expect(document.querySelector('[data-layout-part="b"]')).toBeNull();
    fireEvent.click(document.querySelector('[data-layout-restore="b"]')!);
    expect(props.onRestorePart).toHaveBeenCalledWith("b");
    expect(document.querySelector('[data-layout-merge="a"]')).toBeNull();
    fireEvent.click(document.querySelector('[data-layout-merge="long__p2"]')!);
    expect(props.onMergePart).toHaveBeenCalledWith("long__p2");
    const move = document.querySelector('[data-layout-move="a"]') as HTMLSelectElement;
    expect(within(move).getByText(ADMIN_TRANSLATIONS.he["admin.pdfMenu.moveToNewPage"]!)).toBeTruthy();
    fireEvent.change(move, { target: { value: "2" } });
    expect(props.onMoveCategory).toHaveBeenCalledWith(1, "a", 2);
  });

  it("shows 'split again' on a part with joined parts, and no join when the part before is removed", async () => {
    const props = await renderLayout({ joinedInto: { long: ["long__p2"] }, pageOrder: [{ id: "p1", categoryIds: ["long", "a"] }] });
    fireEvent.click(document.querySelector('[data-layout-split="long"]')!);
    expect(props.onSplitPart).toHaveBeenCalledWith(["long__p2"]);
    document.body.innerHTML = "";
    await renderLayout({ hiddenPartIds: ["long"] });
    expect(document.querySelector('[data-layout-merge="long__p2"]')).toBeNull();
  });

  for (const locale of ["he", "ar", "en"] as const) {
    it(`reset asks first, in ${locale}; cancel keeps everything, confirm resets`, async () => {
      uiLocale.current = locale;
      document.body.innerHTML = "";
      const props = await renderLayout();
      const T = ADMIN_TRANSLATIONS[locale];
      fireEvent.click(document.querySelector("[data-layout-reset]")!);
      expect(props.onReset).not.toHaveBeenCalled();
      expect(screen.getByText(T["admin.pdfMenu.layout.resetTitle"]!)).toBeTruthy();
      expect(screen.getByText(T["admin.pdfMenu.layout.resetBody"]!)).toBeTruthy();
      fireEvent.click(screen.getByText(T["admin.pdfMenu.layout.resetCancel"]!));
      expect(props.onReset).not.toHaveBeenCalled();
      fireEvent.click(document.querySelector("[data-layout-reset]")!);
      fireEvent.click(document.querySelector("[data-layout-reset-confirm]")!);
      expect(props.onReset).toHaveBeenCalledTimes(1);
      uiLocale.current = "he";
    });
  }

  it("the design step has text size (3 choices) and 'show whole picture'", async () => {
    uiLocale.current = "he";
    document.body.innerHTML = "";
    const { StepDesign } = await import("@/features/admin/menu-builder/wizard/step-design");
    const onChange = vi.fn();
    render(createElement(StepDesign, { draft: { ...DEFAULT_PDF_DRAFT }, menuLanguage: "he", logoUrl: "", hasOrderUrl: true, categoryNames: {}, onChange, onMenuLanguage: vi.fn() }));
    const T = ADMIN_TRANSLATIONS.he;
    fireEvent.click(document.querySelector('[data-font-scale="lg"]')!);
    expect(onChange).toHaveBeenCalledWith({ fontScale: "lg" });
    expect(document.querySelector('[data-font-scale="md"]')!.getAttribute("aria-checked")).toBe("true");
    const label = screen.getByText(T["admin.pdfMenu.design.imageWhole"]!);
    fireEvent.click(within(label.closest("label")!).getByRole("switch"));
    expect(onChange).toHaveBeenCalledWith({ imageFit: "contain" });
  });

  it("the live preview has ‹ › and 'page n of N', below the steps on a tablet (was hidden there)", () => {
    const wizard = read("src/features/admin/menu-builder/wizard/wizard-admin.tsx");
    expect(wizard).toContain("data-live-preview-pager");
    expect(wizard).toContain('t("admin.pdfMenu.pageOf")');
    expect(wizard).not.toContain('<aside className="hidden lg:block">');
    // Arrows flip in right-to-left; the count can shrink, the buttons cannot.
    expect(wizard).toContain("rtl:-scale-x-100");
    expect(wizard).toContain("min-w-0 flex-1 text-center");
  });
});

describe("texts and housekeeping", () => {
  const NEW_KEYS = [
    "admin.pdfMenu.layout.sizesSplitHint",
    "admin.pdfMenu.layout.remove",
    "admin.pdfMenu.layout.removeNamed",
    "admin.pdfMenu.layout.removed",
    "admin.pdfMenu.layout.removedHint",
    "admin.pdfMenu.layout.restore",
    "admin.pdfMenu.layout.restoreNamed",
    "admin.pdfMenu.layout.merge",
    "admin.pdfMenu.layout.mergeNamed",
    "admin.pdfMenu.layout.mergeHint",
    "admin.pdfMenu.layout.joined",
    "admin.pdfMenu.layout.split",
    "admin.pdfMenu.layout.splitNamed",
    "admin.pdfMenu.layout.moveNamed",
    "admin.pdfMenu.moveToNewPage",
    "admin.pdfMenu.layout.reset",
    "admin.pdfMenu.layout.resetTitle",
    "admin.pdfMenu.layout.resetBody",
    "admin.pdfMenu.layout.resetConfirm",
    "admin.pdfMenu.layout.resetCancel",
    "admin.pdfMenu.pageOf",
    "admin.pdfMenu.preview.prev",
    "admin.pdfMenu.preview.next",
    "admin.pdfMenu.design.fontSize",
    "admin.pdfMenu.design.fontSizeHint",
    "admin.pdfMenu.design.font.sm",
    "admin.pdfMenu.design.font.md",
    "admin.pdfMenu.design.font.lg",
    "admin.pdfMenu.design.imageWhole",
    "admin.pdfMenu.design.imageWholeHint",
  ];

  it("every new text exists in Hebrew, Arabic and English, each in its own script", () => {
    for (const key of NEW_KEYS) {
      expect(ADMIN_TRANSLATIONS.he[key], `he ${key}`).toMatch(/[א-ת]/);
      expect(ADMIN_TRANSLATIONS.ar[key], `ar ${key}`).toMatch(/[؀-ۿ]/);
      expect(ADMIN_TRANSLATIONS.en[key], `en ${key}`).toMatch(/[A-Za-z]/);
    }
    for (const lang of ["he", "ar", "en"] as const) {
      expect(ADMIN_TRANSLATIONS[lang]["admin.pdfMenu.pageOf"]).toContain("{n}");
      expect(ADMIN_TRANSLATIONS[lang]["admin.pdfMenu.pageOf"]).toContain("{total}");
    }
  });

  it("tmp/ (local screenshots and previews) is ignored by git", () => {
    expect(read(".gitignore")).toMatch(/^\/tmp\/$/m);
  });
});

describe("image focus: a 2×2 card grid, also with long descriptions", () => {
  const PROMO_TEXT = [
    "Special offer for two: two drinks of your choice",
    "• Caesar salad or pasta of the day",
    "• Large pizza with two toppings and a side of fries",
    "• Two desserts from the display, ice cream or a crêpe",
    "• Two small milkshakes, any flavour you like, with whipped cream",
  ].join("\n");
  const promoCats = [category("promo", 0), category("next", 1)];
  const promoProducts: Product[] = [
    { ...product("o1", "promo", 0, "Waffle, French fries, mini pancake crepe roll, and 2 small milkshakes"), image: FIREBASE },
    { ...product("o2", "promo", 1, PROMO_TEXT), image: FIREBASE },
    { ...product("o3", "promo", 2, PROMO_TEXT), image: FIREBASE },
    ...Array.from({ length: 6 }, (_, i) => ({ ...product(`n${i}`, "next", i, "Espresso and milk"), image: FIREBASE })),
  ];
  const promoDraft = (over: Partial<PdfMenuDraft> = {}) =>
    draft({ selectedCategoryIds: ["promo", "next"], templateId: "image-focus", menuLanguage: "en", ...over });
  const promoParts = (d: PdfMenuDraft) => selectedCategoriesWithProducts(d, promoCats, promoProducts, "en");

  it("cuts a long description to its lines with '…' (in the text, so the PDF has it too)", async () => {
    const { clampCardDescription, cardMetrics } = await import("@/lib/pdf-menu/presentation");
    const two = cardMetrics(2);
    expect(clampCardDescription("Espresso and milk", two)).toBe("Espresso and milk");
    const cut = clampCardDescription(PROMO_TEXT, two);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.length).toBeLessThan(PROMO_TEXT.length);
    const lines = cut.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / two.charsPerLine)), 0);
    expect(lines).toBeLessThanOrEqual(two.descLines);
    const long = clampCardDescription("word ".repeat(200), two);
    expect(long.endsWith("…")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(two.descLines * two.charsPerLine);
  });

  it("the 3 promotions (two with long texts) share one page, two across", () => {
    const parts = promoParts(promoDraft()).filter((c) => c.setting.categoryId.startsWith("promo"));
    expect(parts).toHaveLength(1);
    expect(parts[0]!.products).toHaveLength(3);
    const pres = getCategoryPresentation({ productCount: 3, imageCount: 3, products: parts[0]!.products, templateId: "image-focus" });
    expect(pres.columns).toBe(2);
    expect(pres.contentHeight).toBeLessThanOrEqual(900);
    const pages = buildWizardPages(promoDraft(), promoParts(promoDraft()), settings, "", "").pages;
    expect(pages.filter((p) => p.categories.some((c) => c.setting.categoryId.startsWith("promo")))).toHaveLength(1);
  });

  it("4 cards fill a page (2×2); a 5th starts the next page", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, name: `Card ${i}`, description: PROMO_TEXT, price: 10, image: FIREBASE, visible: true, sortOrder: i }));
    const four = getCategoryPresentation({ productCount: 4, imageCount: 4, products: many.slice(0, 4), templateId: "image-focus" });
    const six = getCategoryPresentation({ productCount: 6, imageCount: 6, products: many.slice(0, 6), templateId: "image-focus" });
    expect(four.columns).toBe(2);
    expect(four.contentHeight).toBeLessThanOrEqual(900);
    expect(six.contentHeight).toBeGreaterThan(900);
  });

  it("half really is half a page: the 3 promotions in one part of 50%, three across", () => {
    const d = promoDraft({ categorySizes: { promo: "HALF" } });
    const parts = promoParts(d).filter((c) => c.setting.categoryId.startsWith("promo"));
    expect(parts).toHaveLength(1);
    expect(parts[0]!.computedSize).toBe(50);
    expect(parts[0]!.setting.pageSize).toBe("HALF");
    const pres = getCategoryPresentation({ productCount: 3, imageCount: 3, products: parts[0]!.products, templateId: "image-focus", budgetPx: 450 });
    expect(pres.columns).toBe(3);
    expect(pres.contentHeight).toBeLessThanOrEqual(450);
  });

  it("the card draws a fixed-height picture (no 168px strip) and the cut text", async () => {
    const { MenuPageRenderer } = await import("@/features/admin/menu-builder/menu-page-renderer");
    const built = buildWizardPages(promoDraft(), promoParts(promoDraft()), settings, "", "");
    const page = built.pages.find((p) => p.categories.some((c) => c.setting.categoryId.startsWith("promo"))) as MenuPage;
    const view = render(createElement(MenuPageRenderer, { page, menuTemplate: built.menuTemplate, mode: "preview" }));
    const pictures = [...view.container.querySelectorAll("[data-card-picture]")] as HTMLElement[];
    expect(pictures).toHaveLength(3);
    expect(pictures.every((p) => p.style.height === "190px")).toBe(true);
    expect(pictures.some((p) => p.style.maxHeight === "168px")).toBe(false);
    const texts = [...view.container.querySelectorAll("[data-product-card] [data-product-description]")].map((e) => e.textContent ?? "");
    expect(texts.filter((t) => t.endsWith("…"))).toHaveLength(2);
    expect((view.container.querySelector("[data-product-card] [data-product-description]") as HTMLElement).style.overflow).toBe("hidden");
    view.unmount();
  });

  it("'show whole picture' works in Split Layout and list thumbnails too", async () => {
    const { MenuPageRenderer } = await import("@/features/admin/menu-builder/menu-page-renderer");
    const fitIn = (over: Partial<PdfMenuDraft>, selector: string) => {
      const d = promoDraft(over);
      const built = buildWizardPages(d, promoParts(d), settings, "", "");
      const page = built.pages.find((p) => p.pageKind === "content") as MenuPage;
      const view = render(createElement(MenuPageRenderer, { page, menuTemplate: built.menuTemplate, mode: "preview" }));
      const fit = (view.container.querySelector(selector) as HTMLElement | null)?.style.objectFit;
      view.unmount();
      return fit;
    };
    expect(fitIn({ templateId: "split", imageFit: "contain" }, "img")).toBe("contain");
    expect(fitIn({ templateId: "split", imageFit: "cover" }, "img")).toBe("cover");
    expect(fitIn({ templateId: "image-focus", imageFit: "contain" }, "[data-card-picture] img")).toBe("contain");
  });

  it("the switch sits right under the templates in step 4, in three languages", async () => {
    for (const locale of ["he", "ar", "en"] as const) {
      uiLocale.current = locale;
      document.body.innerHTML = "";
      const { StepDesign } = await import("@/features/admin/menu-builder/wizard/step-design");
      render(createElement(StepDesign, { draft: { ...DEFAULT_PDF_DRAFT }, menuLanguage: locale, logoUrl: "", hasOrderUrl: true, categoryNames: {}, onChange: vi.fn(), onMenuLanguage: vi.fn() }));
      const T = ADMIN_TRANSLATIONS[locale];
      const box = document.querySelector("[data-design-image-fit]")!;
      expect(within(box as HTMLElement).getByText(T["admin.pdfMenu.design.imageWhole"]!)).toBeTruthy();
      const colors = screen.getByText(T["admin.pdfMenu.design.colors"]!);
      // Before the colours (right after the template cards).
      expect(box.compareDocumentPosition(colors) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    uiLocale.current = "he";
  });
});

describe("the sizes in Advanced go in a sensible order, with clear names", () => {
  const LONG_TEXT = "Luxurious breakfast for two special offer for only NIS 100:\n• 2 ciabatta sandwiches (choice of: omelet, Bulgarian cheese, toasted, tuna)\n• 2 small mojitos (orange, lemon-mint)\n• 2 small croissants";
  const promos = [
    { id: "o1", name: "Special Offer: 01 Desserts", description: "Waffle, French fries, mini pancake crepe roll, and 2 small milkshakes", price: 100, image: FIREBASE, visible: true, sortOrder: 0 },
    { id: "o2", name: "Special Offer: 02 Mishkat Morning", description: LONG_TEXT, price: 100, image: FIREBASE, visible: true, sortOrder: 1 },
    { id: "o3", name: "Special Offer: 03 Mishkat", description: LONG_TEXT, price: 100, image: FIREBASE, visible: true, sortOrder: 2 },
  ];
  const at = (budgetPx?: number) => getCategoryPresentation({ productCount: 3, imageCount: 3, products: promos, templateId: "image-focus", budgetPx });

  it("full page and three quarters are 2×2; half and quarter are three across; each fits its space", async () => {
    const { sizeBudgetPx } = await import("@/lib/pdf-menu/presentation");
    const full = at(sizeBudgetPx("FULL"));
    const threeQuarters = at(sizeBudgetPx("THREE_QUARTERS"));
    const half = at(sizeBudgetPx("HALF"));
    const quarter = at(sizeBudgetPx("QUARTER"));
    expect([full.card.columns, threeQuarters.card.columns, half.card.columns, quarter.card.columns]).toEqual([2, 2, 3, 3]);
    expect(threeQuarters.contentHeight).toBeLessThanOrEqual(675);
    expect(half.contentHeight).toBeLessThanOrEqual(450);
    expect(quarter.contentHeight).toBeLessThanOrEqual(225);
    // Less space never means bigger cards: the picture area per card only goes down.
    const area = (p: ReturnType<typeof at>) => p.card.imageHeight * (690 / p.card.columns);
    expect(area(full)).toBeGreaterThan(area(threeQuarters));
    expect(area(threeQuarters)).toBeGreaterThan(area(half));
    expect(area(half)).toBeGreaterThan(area(quarter));
    expect(full.contentHeight).toBeGreaterThan(threeQuarters.contentHeight);
    expect(threeQuarters.contentHeight).toBeGreaterThan(half.contentHeight);
    expect(half.contentHeight).toBeGreaterThan(quarter.contentHeight);
  });

  it("three quarters keeps all 3 promotions in one part of 75%; quarter in one part of 25%", () => {
    const promoCats = [category("promo", 0)];
    const items = promos.map((p, i) => ({ ...product(p.id, "promo", i, p.description), name_en: p.name, image: FIREBASE }));
    for (const [size, share] of [["THREE_QUARTERS", 75], ["QUARTER", 25], ["HALF", 50]] as const) {
      const d = draft({ selectedCategoryIds: ["promo"], templateId: "image-focus", menuLanguage: "en", categorySizes: { promo: size } });
      const parts = selectedCategoriesWithProducts(d, promoCats, items, "en");
      expect(parts, size).toHaveLength(1);
      expect(parts[0]!.computedSize, size).toBe(share);
    }
  });

  it("each option says how much of the page it takes, in three languages, all different", () => {
    const sizes = ["AUTO", "QUARTER", "HALF", "THREE_QUARTERS", "FULL"];
    for (const lang of ["he", "ar", "en"] as const) {
      const names = sizes.map((s) => ADMIN_TRANSLATIONS[lang][`admin.pdfMenu.size.${s}`]!);
      expect(new Set(names).size).toBe(5);
    }
    expect(ADMIN_TRANSLATIONS.he["admin.pdfMenu.size.QUARTER"]).toBe("רבע עמוד");
    expect(ADMIN_TRANSLATIONS.he["admin.pdfMenu.size.THREE_QUARTERS"]).toBe("שלושה רבעים מהעמוד");
    expect(ADMIN_TRANSLATIONS.ar["admin.pdfMenu.size.HALF"]).toBe("نصف صفحة");
    expect(ADMIN_TRANSLATIONS.en["admin.pdfMenu.size.THREE_QUARTERS"]).toBe("Three quarters of a page");
    for (const lang of ["he", "ar", "en"] as const) expect(ADMIN_TRANSLATIONS[lang]["admin.pdfMenu.size.QUARTER"]).not.toMatch(/^(קטן|صغير|Small)$/);
  });
});

describe("sizes in a list template (Elegant, Minimal…) and the live preview", () => {
  const LONG_TEXT = "Luxurious breakfast for two special offer for only NIS 100:\n• 2 ciabatta sandwiches (choice of: omelet, Bulgarian cheese, toasted, tuna)\n• 2 small mojitos (orange, lemon-mint)\n• 2 small croissants (choice of: Bulgarian cheese, yellow cheese, tuna)\n• Small salad of your choice (Tabbouleh or Fattoush)";
  const promoCats = [category("promo", 0)];
  const items = [
    { ...product("o1", "promo", 0, "Waffle, French fries, mini pancake crepe roll, and 2 small milkshakes"), name_en: "Special Offer: 01 Desserts" },
    { ...product("o2", "promo", 1, LONG_TEXT), name_en: "Special Offer: 02 Mishkat Morning" },
    { ...product("o3", "promo", 2, LONG_TEXT), name_en: "Special Offer: 03 Mishkat" },
  ];
  const partsAt = (size?: "QUARTER" | "HALF" | "THREE_QUARTERS" | "FULL") =>
    selectedCategoriesWithProducts(
      draft({ selectedCategoryIds: ["promo"], templateId: "elegant", menuLanguage: "en", categorySizes: size ? { promo: size } : {} }),
      promoCats,
      items,
      "en"
    );
  const presentationAt = (budgetPx?: number) =>
    getCategoryPresentation({ productCount: 3, imageCount: 0, products: partsAt()[0]!.products, templateId: "elegant", budgetPx });

  it("auto: 3 promotions with long texts stay on one page (no '— continued')", () => {
    const parts = partsAt();
    expect(parts).toHaveLength(1);
    expect(parts[0]!.continuation).toBeFalsy();
  });

  it("every size keeps the 3 promotions in one part (never '— continued'); less space = shorter texts", async () => {
    const { sizeBudgetPx } = await import("@/lib/pdf-menu/presentation");
    for (const [size, share] of [["HALF", 50], ["THREE_QUARTERS", 75], ["FULL", 100]] as const) {
      const parts = partsAt(size);
      expect(parts, size).toHaveLength(1);
      expect(parts[0]!.computedSize, size).toBe(share);
    }
    // Three long English names do not fit a quarter even without descriptions: the next size up,
    // still one part (step 3 says so next to the size).
    const quarterParts = partsAt("QUARTER");
    expect(quarterParts).toHaveLength(1);
    expect(quarterParts[0]!.computedSize).toBe(50);
    const quarter = presentationAt(sizeBudgetPx("QUARTER"));
    const half = presentationAt(sizeBudgetPx("HALF"));
    const full = presentationAt(undefined);
    expect(full.listDescLines).toBeNull();
    expect(half.listDescLines).not.toBeNull();
    expect(quarter.listDescLines).toBe(0);
    expect(half.listDescLines!).toBeGreaterThan(quarter.listDescLines!);
    expect(half.contentHeight).toBeLessThanOrEqual(sizeBudgetPx("HALF")!);
    expect(quarter.contentHeight).toBeLessThan(half.contentHeight);
  });

  it("short names fit a quarter: 25%, names and prices only", () => {
    const short = items.map((p, i) => ({ ...p, name_en: `Offer ${i + 1}` }));
    const parts = selectedCategoriesWithProducts(
      draft({ selectedCategoryIds: ["promo"], templateId: "elegant", menuLanguage: "en", categorySizes: { promo: "QUARTER" } }),
      promoCats,
      short,
      "en"
    );
    expect(parts).toHaveLength(1);
    expect(parts[0]!.computedSize).toBe(25);
  });

  it("step 3 says when a category takes more than the size picked", async () => {
    uiLocale.current = "en";
    document.body.innerHTML = "";
    const { StepLayout } = await import("@/features/admin/menu-builder/wizard/step-layout");
    render(createElement(StepLayout, {
      layoutMode: "auto", onLayoutMode: vi.fn(), pageOrder: [{ id: "p1", categoryIds: ["promo", "b"] }],
      categoryNames: { promo: "Sale", b: "Drinks" }, categoryCount: 2, partIds: ["promo", "b"], hiddenPartIds: [], joinedInto: {},
      categorySizes: { promo: "QUARTER", b: "HALF" }, sizeTaken: { promo: 50, b: 50 },
      onCategorySize: vi.fn(), onMovePage: vi.fn(), onMoveCategory: vi.fn(), onHidePart: vi.fn(), onRestorePart: vi.fn(),
      onMergePart: vi.fn(), onSplitPart: vi.fn(), onReset: vi.fn(),
    }));
    const note = document.querySelector('[data-layout-size-note="promo"]');
    expect(note?.textContent).toBe("Doesn't fit this size even without descriptions, so it takes Half page.");
    expect(document.querySelector('[data-layout-size-note="b"]')).toBeNull();
    for (const lang of ["he", "ar", "en"] as const) expect(ADMIN_TRANSLATIONS[lang]["admin.pdfMenu.layout.sizeTooSmall"]).toContain("{size}");
    uiLocale.current = "he";
  });

  it("the list row prints the shortened text the layout counted", async () => {
    const { MenuPageRenderer } = await import("@/features/admin/menu-builder/menu-page-renderer");
    const d = draft({ selectedCategoryIds: ["promo"], templateId: "elegant", menuLanguage: "en", categorySizes: { promo: "HALF" } });
    const built = buildWizardPages(d, selectedCategoriesWithProducts(d, promoCats, items, "en"), settings, "", "");
    const page = built.pages.find((p) => p.pageKind === "content") as MenuPage;
    const view = render(createElement(MenuPageRenderer, { page, menuTemplate: built.menuTemplate, mode: "preview" }));
    const texts = [...view.container.querySelectorAll("[data-product-row] [data-product-description]")].map((e) => e.textContent ?? "");
    expect(texts.some((t) => t.endsWith("…"))).toBe(true);
    expect(texts.every((t) => t.length < LONG_TEXT.length)).toBe(true);
    view.unmount();
    const quarter = draft({ selectedCategoryIds: ["promo"], templateId: "elegant", menuLanguage: "en", categorySizes: { promo: "QUARTER" } });
    const builtQ = buildWizardPages(quarter, selectedCategoriesWithProducts(quarter, promoCats, items, "en"), settings, "", "");
    const pageQ = builtQ.pages.find((p) => p.pageKind === "content") as MenuPage;
    const viewQ = render(createElement(MenuPageRenderer, { page: pageQ, menuTemplate: builtQ.menuTemplate, mode: "preview" }));
    expect(viewQ.container.querySelectorAll("[data-product-row]")).toHaveLength(3);
    expect(viewQ.container.querySelectorAll("[data-product-row] [data-product-description]")).toHaveLength(0);
    viewQ.unmount();
  });

  it("the list estimate uses the measured line width (with a margin), not half of it", async () => {
    const { charsPerLineForColumns } = await import("@/lib/pdf-menu/presentation");
    expect(charsPerLineForColumns(1)).toBe(52);
    expect(charsPerLineForColumns(2)).toBe(26);
  });

  it("after a change in step 3 the live preview turns to that category's page", () => {
    const wizard = read("src/features/admin/menu-builder/wizard/wizard-admin.tsx");
    expect(wizard).toContain("commitLayout({ ...draft, categorySizes: sizes }, categoryId);");
    expect(wizard).toContain("if (focus) setPreviewFocus(sourceCategoryId(focus));");
    expect(wizard).toMatch(/findIndex\(\(page\) => page\.categories\.some\(\(c\) => sourceCategoryId\(c\.setting\.categoryId\) === previewFocus\)\)/);
  });
});

describe("two categories share a page only when both really fit", () => {
  const mk = (id: string, computedSize: number, fitPct?: number) =>
    ({
      setting: { ...DEFAULT_PDF_DRAFT, id: "", templateId: "wizard", categoryId: id, sortOrder: 0, visible: true, pageSize: "AUTO", startOnNewPage: false } as never,
      category: { id, name: id, image: "" },
      products: [],
      computedSize,
      fitPct,
    }) as never;

  it("packs by the real need when known (its box included), else by the ¼ ½ ¾ size as before", () => {
    // Both "half", but together they need more than a page: separate pages.
    expect(packCategories([mk("a", 50, 55), mk("b", 50, 52)]).map((p) => p.length)).toEqual([1, 1]);
    // Both "half" and really small: one page.
    expect(packCategories([mk("a", 50, 30), mk("b", 50, 40)]).map((p) => p.length)).toEqual([2]);
    // Menus saved before (no fitPct): as before.
    expect(packCategories([mk("a", 50), mk("b", 50)]).map((p) => p.length)).toEqual([2]);
    // A full-page part never shares its page.
    expect(packCategories([mk("a", 100, 60), mk("b", 25, 10)]).map((p) => p.length)).toEqual([1, 1]);
  });

  it("two categories with descriptions are stacked (full width), not side by side", () => {
    const cats2 = [category("x", 0), category("y", 1)];
    const items = [
      ...Array.from({ length: 3 }, (_, i) => product(`x${i}`, "x", i, "Espresso, milk and a long description of the drink")),
      ...Array.from({ length: 3 }, (_, i) => product(`y${i}`, "y", i)),
    ];
    const d = draft({ selectedCategoryIds: ["x", "y"], templateId: "elegant" });
    const page = buildWizardPages(d, selectedCategoriesWithProducts(d, cats2, items, "he"), settings, "", "").pages.find((p) => p.categories.length === 2);
    expect(page).toBeTruthy();
    expect(page!.customSettings.columns).toBe(1);
  });
});
