import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Category, Product } from "@/types";

/**
 * fix/product-names-3-langs: admin names follow the admin language, the old "nameAr was Hebrew"
 * fallback no longer shows Arabic as Hebrew, the "fix and translate" window (Arabic in the Hebrew
 * field moves to Arabic, missing text translated from the right language, coffee names as known,
 * nothing saved until Save — ticked rows and changed cells only), and the hint in the product form.
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => ADMIN_TRANSLATIONS[locale][key] ?? UI_TRANSLATIONS_SEED[locale][key] ?? fallback ?? key;
  return { useT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});
const translateDirected = vi.fn();
vi.mock("@/lib/admin/translate-text", async (orig) => ({
  ...(await orig<object>()),
  translateDirected: (...a: unknown[]) => translateDirected(...a),
}));

const { detectTextLang, fitsLangField, isCleanTranslation } = await import("@/lib/i18n/text-script");
const { planTexts, buildFixRows, buildFixPatches, translationGroups } = await import("@/lib/admin/fix-names-rows");
const { glossaryLookup, COFFEE_GLOSSARY } = await import("@/lib/admin/coffee-glossary");
const { parseTranslateResponse, buildTranslatePrompt } = await import("@/lib/ai/gemini-translate");
const { getAdminDisplayName, getAdminOtherNames } = await import("@/lib/i18n/localized-content");
const { mapProduct, mapCategory } = await import("@/lib/mappers");
const { FixNamesDialog } = await import("@/features/admin/translations/fix-names-dialog");
const { WrongLanguageHint } = await import("@/features/admin/product-form/wrong-language-hint");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

afterEach(() => {
  cleanup();
  translateDirected.mockReset();
  locale = "he";
});

const product = (id: string, he: string, ar: string, en: string, desc: Partial<Record<"he" | "ar" | "en", string>> = {}) =>
  ({
    id,
    name_he: he,
    name_ar: ar,
    name_en: en,
    description_he: desc.he ?? "",
    description_ar: desc.ar ?? "",
    description_en: desc.en ?? "",
  }) as Product;
const category = (id: string, he: string, ar: string, en: string) => ({ id, name_he: he, name_ar: ar, name_en: en }) as Category;

describe("which language a text is in", () => {
  it("by its letters; mixed text by the most letters", () => {
    expect(detectTextLang("טירמיסו")).toBe("he");
    expect(detectTextLang("تيراميسو")).toBe("ar");
    expect(detectTextLang("Tiramisu")).toBe("en");
    expect(detectTextLang("12 ₪")).toBe("none");
    expect(detectTextLang("حلومي, بندورة, جرجير, דבס רימון")).toBe("ar");
  });

  it("what may stay in each field; brand names in Latin fit everywhere", () => {
    expect(fitsLangField("he", "تيراميسو")).toBe(false);
    expect(fitsLangField("he", "Oreo")).toBe(true);
    expect(fitsLangField("ar", "טירמיסו")).toBe(false);
    expect(fitsLangField("en", "Tiramisu")).toBe(true);
    expect(fitsLangField("en", "تيراميسو")).toBe(false);
    expect(isCleanTranslation("he", "לאטה")).toBe(true);
    expect(isCleanTranslation("he", "لاتيه")).toBe(false);
    expect(isCleanTranslation("en", "Latte לאטה")).toBe(false);
  });
});

describe("planTexts", () => {
  it("a good product (like the tiramisu) has nothing to fix", () => {
    expect(planTexts({ he: "טירמיסו", ar: "تيراميسو", en: "Tiramisu" })).toBeNull();
  });

  it("Arabic in the Hebrew field with the Arabic field empty: moves it, then Hebrew + English from the Arabic", () => {
    const plan = planTexts({ he: "ساندويش تونه", ar: "", en: "" })!;
    expect(plan.proposed).toEqual({ he: "", ar: "ساندويش تونه", en: "" });
    expect(plan.moved).toEqual([{ from: "he", to: "ar" }]);
    expect(plan.need).toEqual(["he", "en"]);
    expect(plan.source).toEqual({ lang: "ar", text: "ساندويش تونه" });
  });

  it("Arabic in the Hebrew field with Arabic already there: the Arabic stays, Hebrew is translated from it", () => {
    const plan = planTexts({ he: "سلطة", ar: "سلطة قيصر", en: "Caesar salad" })!;
    expect(plan.proposed).toEqual({ he: "", ar: "سلطة قيصر", en: "Caesar salad" });
    expect(plan.moved).toEqual([]);
    expect(plan.need).toEqual(["he"]);
    expect(plan.source?.lang).toBe("ar");
  });

  it("a copy of the Hebrew in the Arabic / English field is missing; Hebrew is the source when it is good", () => {
    const plan = planTexts({ he: "שקשוקה", ar: "שקשוקה", en: "שקשוקה" })!;
    expect(plan.need).toEqual(["ar", "en"]);
    expect(plan.source).toEqual({ lang: "he", text: "שקשוקה" });
  });

  it("Hebrew in the Arabic field with an empty Hebrew field moves to Hebrew", () => {
    const plan = planTexts({ he: "", ar: "לחם", en: "Bread" })!;
    expect(plan.proposed).toEqual({ he: "לחם", ar: "", en: "Bread" });
    expect(plan.moved).toEqual([{ from: "ar", to: "he" }]);
  });

  it("nothing in any language: nothing to do (an empty description)", () => {
    expect(planTexts({ he: "", ar: "", en: "" })).toBeNull();
  });
});

describe("rows, groups and what is saved", () => {
  const products = [
    product("p1", "טירמיסו", "تيراميسو", "Tiramisu"),
    product("p2", "ساندويش تونه", "", "", { ar: "تشمل خيار مكبوس" }),
    product("p3", "לאטה", "", ""),
  ];
  const categories = [category("c1", "سلطات", "", "Salads")];

  it("only what needs fixing; 'show all' adds the good ones", () => {
    const rows = buildFixRows(products, categories);
    expect(rows.map((r) => r.key)).toEqual(["productName:p2", "productDescription:p2", "productName:p3", "categoryName:c1"]);
    expect(rows[0].label).toBe("ساندويش تونه");
    expect(buildFixRows(products, categories, { showAll: true }).map((r) => r.key)).toContain("productName:p1");
  });

  it("one request type per direction", () => {
    const groups = translationGroups(buildFixRows(products, categories));
    expect(groups).toEqual([
      { from: "ar", to: ["he", "en"], items: [
        { id: "productName:p2", text: "ساندويش تونه" },
        { id: "productDescription:p2", text: "تشمل خيار مكبوس" },
      ] },
      { from: "he", to: ["ar", "en"], items: [{ id: "productName:p3", text: "לאטה" }] },
      { from: "ar", to: ["he"], items: [{ id: "categoryName:c1", text: "سلطات" }] },
    ]);
  });

  it("only ticked rows, only changed cells, never an empty one; name + description in one product write", () => {
    const rows = buildFixRows(products, categories);
    const patches = buildFixPatches(rows, {
      "productName:p2": { values: { he: "סנדוויץ' טונה", ar: "ساندويش تونه", en: "" }, approved: true },
      "productDescription:p2": { values: { he: "כולל מלפפון חמוץ", ar: "تشمل خيار مكبوس", en: "With pickles" }, approved: true },
      "productName:p3": { values: { he: "לאטה", ar: "لاتيه", en: "Latte" }, approved: false },
      "categoryName:c1": { values: { he: "סלטים", ar: "سلطات", en: "Salads" }, approved: true },
    });
    expect(patches.products).toEqual([
      { id: "p2", patch: { nameHe: "סנדוויץ' טונה", nameAr: "ساندويش تونه", descriptionHe: "כולל מלפפון חמוץ", descriptionEn: "With pickles" } },
    ]);
    expect(patches.categories).toEqual([{ id: "c1", patch: { nameHe: "סלטים", nameAr: "سلطات" } }]);
  });
});

describe("coffee names are kept as known in each language", () => {
  it("a whole name that is a coffee term is filled from the list (any spelling)", () => {
    expect(glossaryLookup("לאטה")).toMatchObject({ ar: "لاتيه", en: "Latte" });
    expect(glossaryLookup("كابوتشينو")).toMatchObject({ he: "קפוצ'ינו", en: "Cappuccino" });
    expect(glossaryLookup("اسبريسو")).toMatchObject({ he: "אספרסו", en: "Espresso" });
    expect(glossaryLookup("FLAT WHITE")).toMatchObject({ he: "פלאט וייט" });
    expect(glossaryLookup("לאטה וניל")).toBeNull();
    expect(COFFEE_GLOSSARY.length).toBeGreaterThanOrEqual(20);
  });

  it("the translation prompt has the list and the rule, in the asked direction", () => {
    const prompt = buildTranslatePrompt([{ id: "a", text: "لاتيه بالفانيلا" }], { from: "ar", to: ["he", "en"] });
    expect(prompt).toContain("from Arabic into Hebrew and English");
    expect(prompt).toContain("never a word-by-word");
    expect(prompt).toContain("לאטה = لاتيه = Latte");
    expect(prompt).toContain('"ar":"لاتيه بالفانيلا"');
  });

  it("answers in the wrong language are dropped", () => {
    const text = JSON.stringify({ items: [{ id: "a", he: "لاتيه", en: "Vanilla latte" }, { id: "b", he: "לאטה", en: "Latte" }] });
    expect(parseTranslateResponse(text, [{ id: "a", text: "x" }, { id: "b", text: "y" }], { from: "ar", to: ["he", "en"] })).toEqual([
      { id: "a", he: null, en: "Vanilla latte" },
      { id: "b", he: "לאטה", en: "Latte" },
    ]);
  });
});

describe("names in the admin", () => {
  it("the admin language first, never empty while any language has a name", () => {
    const p = { name_he: "טירמיסו", name_ar: "تيراميسو", name_en: "Tiramisu" };
    expect(getAdminDisplayName(p, "he")).toBe("טירמיסו");
    expect(getAdminDisplayName(p, "ar")).toBe("تيراميسو");
    expect(getAdminDisplayName(p, "en")).toBe("Tiramisu");
    expect(getAdminDisplayName({ name_he: "", name_ar: "فتوش", name_en: "" }, "he")).toBe("فتوش");
    expect(getAdminOtherNames(p, "he")).toBe("تيراميسو · Tiramisu");
  });

  it("the product list no longer shows the Arabic name whatever the language", () => {
    const src = read("src/features/admin/products-admin.tsx");
    expect(src).not.toContain(">{product.name_ar}<");
    expect(src).not.toContain("?.name_en}</td>");
    expect(src.match(/getAdminDisplayName\(product, locale\)/g)).toHaveLength(2);
    expect(src).toContain("<FixNamesDialog");
    expect(src).not.toContain("BulkTranslateDialog");
    expect(read("src/features/admin/categories-admin.tsx")).toContain('initialTab="categoryName"');
  });

  it("an old document without nameHe: Hebrew in nameAr is the Hebrew name, Arabic there is not", () => {
    const legacyHe = mapProduct({ id: "a", nameAr: "קפה", nameEn: "Coffee", categoryId: "c", price: 1 } as never);
    expect(legacyHe.name_he).toBe("קפה");
    const arabicOnly = mapProduct({ id: "b", nameAr: "قهوة", nameEn: "", categoryId: "c", price: 1 } as never);
    expect(arabicOnly.name_he).toBe("");
    expect(arabicOnly.name_ar).toBe("قهوة");
    expect(mapCategory({ id: "c", nameAr: "مشروبات", nameEn: "Drinks", icon: "x", sortOrder: 0, active: true } as never).name_he).toBe("");
    // A stored Hebrew name is always used as is.
    expect(mapProduct({ id: "d", nameHe: "טירמיסו", nameAr: "تيراميسو", nameEn: "Tiramisu", categoryId: "c", price: 1 } as never).name_he).toBe("טירמיסו");
  });
});

describe("the fix and translate window", () => {
  const products = [product("p1", "טירמיסו", "تيراميسو", "Tiramisu"), product("p2", "فتوش", "", ""), product("p3", "לאטה", "", "")];

  it("moves, translates from Arabic, fills coffee names from the list, and saves only what is ticked when Save is pressed", async () => {
    translateDirected.mockImplementation(async (items: { id: string }[], dir: { from: string; to: string[] }) => {
      expect(dir).toEqual({ from: "ar", to: ["he", "en"] });
      return { results: new Map(items.map((i) => [i.id, { he: "פתוש", en: "Fattoush" }])), failed: 0, denied: false };
    });
    const onSave = vi.fn(async () => ({ saved: 1, failed: 0 }));
    render(<FixNamesDialog open onOpenChange={() => undefined} products={products} categories={[]} onSave={onSave} />);

    await waitFor(() => expect(document.querySelector('[data-fix-cell="productName:p2:he"]')).toHaveProperty("value", "פתוש"));
    expect(translateDirected).toHaveBeenCalledTimes(1); // the latte came from the list, no request
    expect((document.querySelector('[data-fix-cell="productName:p3:ar"]') as HTMLInputElement).value).toBe("لاتيه");
    expect(document.querySelector('[data-fix-row="productName:p1"]')).toBeNull(); // nothing to fix
    expect(document.querySelector("[data-fix-moved]")?.textContent).toContain("הועבר מעברית לערבית");
    expect(onSave).not.toHaveBeenCalled();

    // Edit a cell, untick the latte, save.
    fireEvent.change(document.querySelector('[data-fix-cell="productName:p2:en"]')!, { target: { value: "Fattoush salad" } });
    fireEvent.click(document.querySelector('[data-fix-tick="productName:p3"]')!);
    await act(async () => {
      fireEvent.click(document.querySelector("[data-fix-save]")!);
    });
    expect(onSave).toHaveBeenCalledWith({
      products: [{ id: "p2", patch: { nameHe: "פתוש", nameAr: "فتوش", nameEn: "Fattoush salad" } }],
      categories: [],
    });
    expect(screen.getByRole("status").textContent).toContain("1");
  });

  it("'show all' lists the good products too, to fix any cell by hand", async () => {
    translateDirected.mockResolvedValue({ results: new Map(), failed: 0, denied: false });
    render(<FixNamesDialog open onOpenChange={() => undefined} products={products} categories={[]} onSave={vi.fn()} />);
    await waitFor(() => expect(document.querySelector("[data-fix-save]")).not.toBeNull());
    fireEvent.click(document.querySelector("[data-fix-show-all]")!);
    expect(document.querySelector('[data-fix-row="productName:p1"]')).not.toBeNull();
  });

  it("every text exists in Hebrew, Arabic and English", () => {
    const keys = Object.keys(ADMIN_TRANSLATIONS.he).filter((k) => k.startsWith("admin.fixNames."));
    expect(keys.length).toBe(16);
    for (const loc of ["ar", "en"] as const) for (const key of keys) expect(ADMIN_TRANSLATIONS[loc][key], `${loc} ${key}`).toBeTruthy();
  });
});

describe("the hint in the product form", () => {
  it("Arabic in the Hebrew field: offers to move it when the Arabic field is empty", () => {
    const onMove = vi.fn();
    render(<WrongLanguageHint value="فتوش" arabicValue="" onMove={onMove} />);
    fireEvent.click(document.querySelector("[data-wrong-language-move]")!);
    expect(onMove).toHaveBeenCalled();
  });

  it("Arabic field already filled: asks for Hebrew, no move; Hebrew text: nothing", () => {
    render(<WrongLanguageHint value="فتوش" arabicValue="سلطة فتوش" onMove={vi.fn()} />);
    expect(document.querySelector("[data-wrong-language]")?.textContent).toContain(ADMIN_TRANSLATIONS.he["admin.fixNames.formHintFilled"]);
    expect(document.querySelector("[data-wrong-language-move]")).toBeNull();
    cleanup();
    render(<WrongLanguageHint value="פתוש" arabicValue="" onMove={vi.fn()} />);
    expect(document.querySelector("[data-wrong-language]")).toBeNull();
  });

  it("the form does not auto-translate Arabic typed in the Hebrew field", () => {
    const form = read("src/features/admin/product-form/product-form-dialog.tsx");
    expect(form).toContain('detectTextLang(nameHe) === "ar"');
    expect(form).toContain('detectTextLang(descriptionHe) === "ar"');
    expect(form.match(/<WrongLanguageHint/g)).toHaveLength(2);
  });
});
