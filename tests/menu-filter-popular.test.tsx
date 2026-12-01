import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Category, Product } from "@/types";

/**
 * Menu bug: with a price filter / sort / search on, the "best sellers" row (and the bundles) stayed
 * at the top unfiltered (₪100 and ₪52 under "₪25–40"), so the filter looked broken.
 * Now: while refined, only the results with their number; "Clear" brings the rows back.
 */

vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED.he[key] ?? fallback ?? key;
  return { useT: () => t, useLocale: () => ({ locale: "he", dir: "rtl" }) };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@/components/layout/header", () => ({ SiteHeader: () => null }));
vi.mock("@/features/catalog/hero-banner", () => ({ HeroBanner: () => null }));
vi.mock("@/features/catalog/availability-pill", () => ({ AvailabilityPill: () => null }));
vi.mock("@/features/dine-in/table-banner", () => ({ TableBanner: () => null, useTableBannerTable: () => null }));
vi.mock("@/features/catalog/category-nav", () => ({ CategoryNav: () => null }));
vi.mock("@/features/catalog/product-detail-drawer", () => ({ ProductDetailDrawer: () => null }));
vi.mock("@/features/catalog/catalog-modifier-preview-context", () => ({
  CatalogModifierPreviewProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/features/catalog/product-grid", () => ({ ProductGrid: () => <p data-empty>empty</p> }));
vi.mock("@/features/catalog/category-product-section", () => ({
  CategoryProductSection: ({ groups }: { groups: { products: Product[] }[] }) => (
    <section data-menu-section>
      {groups.flatMap((g) => g.products).map((p) => (
        <span key={p.id} data-menu-product>
          {p.id}
        </span>
      ))}
    </section>
  ),
}));
vi.mock("@/features/catalog/catalog-sections", () => ({
  ProductCarousel: ({ products }: { products: Product[] }) => (
    <div data-testid="popular">
      {products.map((p) => (
        <span key={p.id}>{p.id}</span>
      ))}
    </div>
  ),
}));
vi.mock("@/features/bundles/bundles-section", () => ({ BundlesSection: () => <div data-testid="bundles" /> }));

function product(id: string, price: number, over: Partial<Product> = {}): Product {
  return {
    id,
    name_he: id,
    name_ar: id,
    name_en: id,
    description_he: "",
    description_ar: "",
    description_en: "",
    categoryId: "main",
    price,
    cost: 0,
    profit: 0,
    businessType: "food",
    image: "",
    isPopular: false,
    isNew: false,
    available: true,
    active: true,
    sortOrder: price,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}
const PRODUCTS = [
  product("platter", 100, { isPopular: true }),
  product("pizza", 52, { isPopular: true }),
  product("crepe", 32),
  product("latte", 18),
];
const CATEGORIES = [
  { id: "main", name_he: "main", name_ar: "main", name_en: "main", icon: "", image: "", color: "#000", sortOrder: 1, active: true, parentId: null } as Category,
];
vi.mock("@/hooks/useProducts", () => ({
  useAllProducts: () => ({ products: PRODUCTS, loading: false }),
  useCategories: () => ({ categories: CATEGORIES }),
}));
vi.mock("@/hooks/usePopularity", () => ({
  usePopularProducts: (p: Product[]) => p,
  topPopular: (p: Product[]) => p.filter((x) => x.isPopular),
}));

const { CatalogView } = await import("@/features/catalog/catalog-view");
const { clearedFilters, countActiveFilters, isMenuRefined } = await import("@/features/catalog/product-filters-bar");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const he = (key: string) => UI_TRANSLATIONS_SEED.he[key]!;

afterEach(cleanup);

const menuIds = () => Array.from(document.querySelectorAll("[data-menu-product]")).map((n) => n.textContent);
const results = () => document.querySelector("[data-menu-results]");
const openFilters = () => fireEvent.click(screen.getAllByRole("button", { name: new RegExp(he("filters.filterAndSort")) })[0]);

describe("isMenuRefined / clearedFilters", () => {
  it("on for a filter, a sort or a search; off for the plain menu order", () => {
    expect(isMenuRefined({ sortBy: "menu", active: true }, "")).toBe(false);
    expect(isMenuRefined({ sortBy: "menu", active: true }, "   ")).toBe(false);
    expect(isMenuRefined({ sortBy: "menu", minPrice: 25, maxPrice: 40 }, "")).toBe(true);
    expect(isMenuRefined({ sortBy: "price-asc" }, "")).toBe(true);
    expect(isMenuRefined({ sortBy: "menu", available: true }, "")).toBe(true);
    expect(isMenuRefined({ sortBy: "menu" }, "לאטה")).toBe(true);
  });

  it("clear keeps the menu's own flags and resets the customer's choices", () => {
    const cleared = clearedFilters({ active: true, sortBy: "price-desc", minPrice: 25, maxPrice: 40, isNew: true, isPopular: true, available: true });
    expect(cleared).toMatchObject({ active: true, sortBy: "menu" });
    expect(countActiveFilters(cleared)).toBe(0);
  });
});

describe("menu with a filter / sort / search", () => {
  it("plain menu: best sellers and bundles shown, no results line", () => {
    render(<CatalogView />);
    expect(screen.getByTestId("popular").textContent).toContain("platter");
    expect(screen.getByTestId("bundles")).toBeTruthy();
    expect(results()).toBeNull();
    expect(menuIds()).toEqual(["latte", "crepe", "pizza", "platter"]);
  });

  it("₪25–40: the row is hidden, only the matching product, '1 result', and Clear brings everything back", () => {
    render(<CatalogView />);
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: he("filters.range2540") }));

    expect(screen.queryByTestId("popular")).toBeNull();
    expect(screen.queryByTestId("bundles")).toBeNull();
    expect(menuIds()).toEqual(["crepe"]);
    expect(within(results() as HTMLElement).getByRole("status").textContent).toBe(he("catalog.resultsOne"));

    fireEvent.click(document.querySelector("[data-menu-results-clear]")!);
    expect(results()).toBeNull();
    expect(screen.getByTestId("popular")).toBeTruthy();
    expect(screen.getByTestId("bundles")).toBeTruthy();
    expect(menuIds()).toHaveLength(4);
  });

  it("a sort alone also hides the row and shows the count", () => {
    render(<CatalogView />);
    openFilters();
    fireEvent.click(screen.getByRole("radio", { name: he("filters.sortPriceDesc") }));
    expect(screen.queryByTestId("popular")).toBeNull();
    expect(menuIds()).toEqual(["platter", "pizza", "crepe", "latte"]);
    expect(results()!.textContent).toContain(he("catalog.resultsCount").replace("{count}", "4"));
  });

  it("a search hides the row; Clear empties the search too", () => {
    render(<CatalogView />);
    const input = screen.getAllByRole("textbox", { name: he("header.search") })[0] as HTMLInputElement;
    fireEvent.change(input, { target: { value: "crepe" } });
    expect(screen.queryByTestId("popular")).toBeNull();
    expect(menuIds()).toEqual(["crepe"]);
    fireEvent.click(document.querySelector("[data-menu-results-clear]")!);
    expect(input.value).toBe("");
    expect(screen.getByTestId("popular")).toBeTruthy();
  });

  it("no match: still the count (0) and Clear", () => {
    render(<CatalogView />);
    fireEvent.change(screen.getAllByRole("textbox", { name: he("header.search") })[0], { target: { value: "zzzzzz" } });
    expect(results()!.textContent).toContain(he("catalog.resultsCount").replace("{count}", "0"));
    expect(document.querySelector("[data-empty]")).toBeTruthy();
  });
});

describe("texts", () => {
  it("he / ar / en", () => {
    for (const l of ["he", "ar", "en"] as const) {
      expect(UI_TRANSLATIONS_SEED[l]["catalog.resultsCount"]).toContain("{count}");
      expect(UI_TRANSLATIONS_SEED[l]["catalog.resultsOne"]).toBeTruthy();
      expect(UI_TRANSLATIONS_SEED[l]["filters.clear"]).toBeTruthy();
    }
  });

  it("the results line is start-aligned (RTL / LTR)", () => {
    const view = readFileSync(resolve(process.cwd(), "src/features/catalog/catalog-view.tsx"), "utf8");
    expect(view).toMatch(/data-menu-results[\s\S]*?text-start/);
  });
});
