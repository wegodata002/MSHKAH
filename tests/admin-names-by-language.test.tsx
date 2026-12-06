import { cleanup, render, screen } from "@testing-library/react";
import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";

let mockLocale: "he" | "ar" | "en" = "en";
vi.mock("@/components/providers/locale-provider", async () => {
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  return {
    useT: () => (key: string, fallback?: string) => ADMIN_TRANSLATIONS[mockLocale][key] ?? fallback ?? key,
    useLocale: () => ({ locale: mockLocale, dir: mockLocale === "en" ? "ltr" : "rtl" }),
  };
});
vi.mock("@/hooks/useModifiers", () => ({
  useModifierOptions: () => ({
    loading: false,
    options: [
      { id: "o1", groupId: "g1", name_he: "קטשופ", name_ar: "كاتشب", name_en: "Ketchup", priceDelta: 0, sortOrder: 1, active: true, archived: false },
      { id: "o2", groupId: "g1", name_he: "מיונז", name_ar: "מיונז", name_en: "מיונז", priceDelta: 0, sortOrder: 2, active: true, archived: false },
    ],
  }),
}));
vi.mock("@/services/modifierService", () => ({
  createModifierOption: vi.fn(),
  deleteModifierOption: vi.fn(),
  updateModifierOption: vi.fn(),
}));

const { GroupOptionsManager } = await import("@/features/admin/modifier-groups/group-options-manager");
const { orderNamesFor } = await import("@/features/admin/orders/order-names");
const { MODIFIER_TEMPLATES, templateTranslation } = await import("@/features/admin/product-form/modifier-templates");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");

afterEach(cleanup);

const group = { id: "g1", name_he: "רטבים", name_ar: "صلصات", name_en: "Sauces" } as never;

describe("add-ons page follows the screen language", () => {
  it("English: translated names in English, Hebrew where there is no translation", () => {
    mockLocale = "en";
    render(<GroupOptionsManager group={group} onToast={() => {}} />);
    expect(screen.getByText("Sauces")).toBeTruthy();
    expect(screen.getByText("Ketchup")).toBeTruthy();
    expect(screen.getByText("מיונז")).toBeTruthy();
    expect(screen.queryByText("רטבים")).toBeNull();
  });

  it("Arabic", () => {
    mockLocale = "ar";
    render(<GroupOptionsManager group={group} onToast={() => {}} />);
    expect(screen.getByText("صلصات")).toBeTruthy();
    expect(screen.getByText("كاتشب")).toBeTruthy();
  });
});

describe("order names by id", () => {
  const sources = {
    products: new Map([["p1", { name_he: "קפוצ'ינו", name_ar: "كابتشينو", name_en: "Cappuccino" }]]),
    groups: new Map([["g1", { name_he: "חלב", name_ar: "", name_en: "Milk" }]]),
    options: new Map([["o1", { name_he: "סויה", name_ar: "صويا", name_en: "" }]]),
    bundles: new Map([["b1", { name: { he: "ארוחת בוקר", ar: "فطور", en: "Breakfast" } }]]),
  };

  it("shows the current name in the screen language, Hebrew when not translated", () => {
    const en = orderNamesFor(sources, "en");
    expect(en.product({ productId: "p1", productName: "קפוצ'ינו" })).toBe("Cappuccino");
    expect(en.option({ optionId: "o1", optionName: "סויה" })).toBe("סויה");
    expect(orderNamesFor(sources, "ar").group({ groupId: "g1", groupName: "חלב" })).toBe("חלב");
    expect(en.bundle({ bundleId: "b1", name: "ארוחת בוקר" })).toBe("Breakfast");
  });

  it("deleted product / option / ended bundle: the name saved on the order", () => {
    const en = orderNamesFor(sources, "en");
    expect(en.product({ productId: "gone", productName: "טוסט" })).toBe("טוסט");
    expect(en.option({ optionId: "gone", optionName: "בצל" })).toBe("בצל");
    expect(en.bundle({ bundleId: "gone", name: "מבצע" })).toBe("מבצע");
    expect(en.group({ groupId: "g1", groupName: "" })).toBe("");
  });

  it("the kitchen ticket still prints the saved order names (not touched)", () => {
    const ticket = fs.readFileSync(path.join(process.cwd(), "src/lib/orders/kitchen-ticket.ts"), "utf8");
    expect(ticket).not.toMatch(/order-names|useOrderNames/);
    expect(ticket).toMatch(/escapeHtml\(item\.productName\)/);
  });
});

describe("ready-made add-on templates", () => {
  it("every group and option has Arabic and English", () => {
    for (const tpl of MODIFIER_TEMPLATES) {
      for (const row of [tpl, ...tpl.options]) {
        expect(row.nameAr, row.nameHe).toMatch(/[؀-ۿ]/);
        expect(row.nameEn, row.nameHe).toMatch(/^[A-Za-z0-9% ]+$/);
      }
    }
  });

  it("translations are used only while the Hebrew is the template's own", () => {
    const sauces = MODIFIER_TEMPLATES.find((t) => t.id === "sauces")!;
    expect(templateTranslation(sauces, "רטבים")).toEqual({ nameAr: "صلصات", nameEn: "Sauces" });
    expect(templateTranslation(sauces, "רטבים חמים")).toEqual({});
    expect(templateTranslation(null, "רטבים")).toEqual({});
  });
});

describe("fixed texts", () => {
  it("deleting an ingredient says 'deleted' in every language", () => {
    expect(ADMIN_TRANSLATIONS.he["admin.costing.deleted"]).toBe("המרכיב נמחק");
    expect(ADMIN_TRANSLATIONS.ar["admin.costing.deleted"]).toBe("تم حذف المكوّن");
    expect(ADMIN_TRANSLATIONS.en["admin.costing.deleted"]).toBe("Ingredient deleted");
    const src = fs.readFileSync(path.join(process.cwd(), "src/features/admin/costing/costing-admin.tsx"), "utf8");
    expect(src).not.toMatch(/replace\("הושבת"/);
  });

  it("no hard-coded Hebrew / English left in the assistant preview, order card, printer test", () => {
    const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8");
    expect(read("src/features/admin/assistant-manager/assistant-preview.tsx")).not.toMatch(/העוזר החכם|כתבו הודעה/);
    expect(read("src/features/admin/orders/order-card.tsx")).not.toMatch(/aria-label="Edit extras"/);
    expect(read("src/features/admin/printer-test-admin.tsx")).not.toMatch(/>Printer IP</);
    for (const loc of ["he", "ar", "en"] as const) expect(ADMIN_TRANSLATIONS[loc]["admin.printerTest.ip"]).toBeTruthy();
  });
});
