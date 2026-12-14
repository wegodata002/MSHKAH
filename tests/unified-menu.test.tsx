import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Category, Product } from "@/types";
import type { Bundle } from "@/lib/bundles/bundle";

/**
 * One menu everywhere: the staff screen's new order (waiter / tablet) shows exactly the site's menu
 * (plainMenuSections): no "All", the admin's categories and order, subcategories inside, hidden
 * categories / products and test items left out; Bundles as the first chip. The printed (PDF) menu
 * leaves out hidden and test products too.
 */

vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED.he[key] ?? fallback ?? key;
  return { useT: () => t, useLocale: () => ({ locale: "he", dir: "rtl" }) };
});
vi.mock("@/features/sales/sale-price-view", () => ({
  SalePrice: ({ product }: { product: Product }) => <span>{product.price}</span>,
  SaleBadge: () => null,
}));

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

function product(id: string, over: Partial<Product> = {}): Product {
  return {
    id,
    name_he: id,
    name_ar: id,
    name_en: id,
    description_he: "",
    description_ar: "",
    description_en: "",
    categoryId: "drinks",
    price: 10,
    cost: 0,
    profit: 0,
    businessType: "beverage",
    image: "",
    isPopular: false,
    isNew: false,
    available: true,
    active: true,
    sortOrder: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}
function category(id: string, sortOrder: number, over: Partial<Category> = {}): Category {
  return { id, name_he: `cat-${id}`, name_ar: `cat-${id}`, name_en: `cat-${id}`, icon: "", image: "", color: "#000", sortOrder, active: true, parentId: null, ...over } as Category;
}

// Admin order: food (1) before drinks (2); "cold" is a subcategory of drinks; "secret" is hidden.
const CATEGORIES = [
  category("drinks", 2),
  category("food", 1),
  category("cold", 1, { parentId: "drinks" }),
  category("secret", 3, { active: false }),
  category("test", 4, { name_en: "TEST" }),
];
const PRODUCTS = [
  product("latte", { sortOrder: 2, name_he: "לאטה", description_he: "קפה עם חלב" }),
  product("espresso", { sortOrder: 1 }),
  product("iced", { subcategoryId: "cold", sortOrder: 1 }),
  product("toast", { categoryId: "food" }),
  product("sold-out", { categoryId: "food", available: false, sortOrder: 2 }),
  product("hidden-one", { hidden: true }),
  product("test-one", { isTestProduct: true }),
  product("TEST", {}),
  product("in-secret", { categoryId: "secret" }),
  product("in-test-cat", { categoryId: "test" }),
];
const BUNDLE = { id: "b1", name: { he: "ארוחת בוקר", ar: "فطور", en: "Breakfast" }, price: 30 } as unknown as Bundle;

const { plainMenuSections, buildCatalogSections, PLAIN_MENU_FILTERS } = await import("@/lib/menu/category-tree");
const { StaffMenu, STAFF_BUNDLES_ID } = await import("@/features/staff/staff-menu");
const { isOnPrintedMenu } = await import("@/lib/pdf-menu/build-wizard-pages");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");

afterEach(cleanup);

const renderMenu = (bundles: Bundle[] = [BUNDLE], onPick = vi.fn()) =>
  render(<StaffMenu products={PRODUCTS} categories={CATEGORIES} bundles={bundles} loading={false} onPick={onPick} onPickBundle={vi.fn()} />);
const chipIds = () => Array.from(document.querySelectorAll("[data-menu-category]")).map((n) => n.getAttribute("data-menu-category"));
const productIds = () => Array.from(document.querySelectorAll("[data-menu-product]")).map((n) => n.getAttribute("data-menu-product"));

describe("the shared menu (site and staff screen)", () => {
  it("is the site's menu with no filter: the admin's order, subcategories inside, hidden and test items out", () => {
    const sections = plainMenuSections(PRODUCTS, CATEGORIES, "he");
    expect(sections).toEqual(buildCatalogSections(PRODUCTS, CATEGORIES, { ...PLAIN_MENU_FILTERS }, "he"));
    expect(sections.map((s) => s.category.id)).toEqual(["food", "drinks"]);
    const drinks = sections[1]!;
    expect(drinks.groups.map((g) => [g.subcategory?.id ?? null, g.products.map((p) => p.id)])).toEqual([
      [null, ["espresso", "latte"]],
      ["cold", ["iced"]],
    ]);
    const all = sections.flatMap((s) => s.groups.flatMap((g) => g.products.map((p) => p.id)));
    for (const id of ["hidden-one", "test-one", "TEST", "in-secret", "in-test-cat"]) expect(all).not.toContain(id);
    expect(all).toContain("sold-out"); // unavailable: shown greyed, as on the site
  });

  it("the site's menu opens with the same plain filters", () => {
    expect(read("src/features/catalog/catalog-view.tsx")).toContain("useState<ProductFilters>({ ...PLAIN_MENU_FILTERS })");
  });
});

describe("staff screen: new order menu", () => {
  it("no 'All': Bundles first, then the site's categories in the admin's order", () => {
    renderMenu();
    expect(chipIds()).toEqual([STAFF_BUNDLES_ID, "food", "drinks"]);
    expect(screen.queryByRole("button", { name: UI_TRANSLATIONS_SEED.he["catalog.all"] })).toBeNull();
    expect(screen.getByRole("button", { name: UI_TRANSLATIONS_SEED.he["bundles.title"] })).toBeTruthy();
    expect(productIds()).toEqual(["toast", "sold-out", "espresso", "latte", "iced"]);
    expect(document.querySelector('[data-menu-group="cold"]')?.textContent).toContain("cat-cold");
  });

  it("no bundles to order: no Bundles chip or section", () => {
    renderMenu([]);
    expect(chipIds()).toEqual(["food", "drinks"]);
    expect(document.querySelector("[data-menu-bundles]")).toBeNull();
  });

  it("an unavailable product is greyed and cannot be picked; an available one opens", () => {
    const onPick = vi.fn();
    renderMenu([BUNDLE], onPick);
    const soldOut = document.querySelector<HTMLButtonElement>('[data-menu-product="sold-out"]')!;
    expect(soldOut.disabled).toBe(true);
    fireEvent.click(document.querySelector('[data-menu-product="toast"]')!);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: "toast" }));
  });

  it("search like the site: descriptions too, a small typo forgiven (said so), bundles hidden, Clear", () => {
    renderMenu();
    const input = document.querySelector<HTMLInputElement>("[data-menu-search]")!;
    fireEvent.change(input, { target: { value: "חלב" } });
    expect(productIds()).toEqual(["latte"]);
    expect(chipIds()).toEqual(["drinks"]);
    expect(document.querySelector("[data-menu-bundles]")).toBeNull();

    fireEvent.change(input, { target: { value: "לאטע" } });
    expect(productIds()).toEqual(["latte"]);
    expect(document.querySelector("[data-menu-close-matches]")?.textContent).toContain("לאטע");

    fireEvent.change(input, { target: { value: "zzzzzz" } });
    expect(document.querySelector("[data-menu-empty]")?.textContent).toBe(UI_TRANSLATIONS_SEED.he["waiter.newOrder.noResults"]);

    fireEvent.click(document.querySelector("[data-menu-search-clear]")!);
    expect(input.value).toBe("");
    expect(chipIds()).toEqual([STAFF_BUNDLES_ID, "food", "drinks"]);
  });

  it("touch: big chips (44px on a tablet), all categories shown on a tablet, a sticky bar", () => {
    const src = read("src/features/staff/staff-menu.tsx");
    expect(src).toContain("h-10 shrink-0 touch-manipulation");
    expect(src).toContain("md:h-11");
    expect(src).toContain("md:flex-wrap md:overflow-visible");
    expect(src).toContain("sticky top-0 z-20");
    // Light text on turquoise stays light in dark mode.
    expect(src).toContain("bg-turquoise text-ivory");
  });

  it("the form uses the shared menu and the site's bundle rule; the old menu code is gone", () => {
    const form = read("src/features/staff/waiter-new-order.tsx");
    expect(form).toContain("<StaffMenu");
    expect(form).toContain("offersPageBundles(bundles, products, Date.now())");
    expect(form).not.toMatch(/"all"|waiter\.newOrder\.all|usedCategories/);
    for (const locale of ["he", "ar", "en"] as const) expect(UI_TRANSLATIONS_SEED[locale]["waiter.newOrder.all"]).toBeUndefined();
  });

  it("new texts in Hebrew, Arabic and English", () => {
    for (const key of ["waiter.newOrder.noResults", "waiter.newOrder.clearSearch", "waiter.newOrder.categories", "bundles.title", "catalog.searchClose"])
      for (const locale of ["he", "ar", "en"] as const) expect(UI_TRANSLATIONS_SEED[locale][key], `${locale} ${key}`).toBeTruthy();
  });
});

describe("printed (PDF) menu", () => {
  it("leaves out hidden and test products (and, as before, unavailable / inactive ones)", () => {
    const shown = PRODUCTS.filter(isOnPrintedMenu).map((p) => p.id);
    expect(shown).toEqual(["latte", "espresso", "iced", "toast", "in-secret", "in-test-cat"]);
    for (const file of [
      "src/lib/pdf-menu/build-wizard-pages.ts",
      "src/features/admin/menu-builder/wizard/wizard-admin.tsx",
      "src/features/admin/menu-builder/wizard/step-products.tsx",
    ])
      expect(read(file), file).not.toMatch(/p\.available && p\.active/);
  });
});

describe("old category components", () => {
  it("are deleted (no 'All' strip / dropdown / grid left)", () => {
    for (const f of ["category-scroll", "menu-category-strip", "mobile-category-dropdown", "subcategory-chips"])
      expect(existsSync(resolve(process.cwd(), `src/features/catalog/${f}.tsx`)), f).toBe(false);
    expect(read("src/features/catalog/catalog-sections.tsx")).not.toMatch(/CategoryGrid|filterProductsByCategories/);
  });
});
