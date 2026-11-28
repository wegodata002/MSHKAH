import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Category, Product } from "@/types";

/**
 * Admin reorder: a category's products as the menu shows them (drag to order — only that
 * category's numbers change, nothing else moves), quick price / available, move to another
 * category (to its end); the products page "Arrange" by category; the offers list by drag; the menu
 * sorts and filters by the price paid now (sale included).
 */

vi.mock("@/components/providers/locale-provider", async () => {
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const t = (key: string, fallback?: string) => ADMIN_TRANSLATIONS.he[key] ?? UI_TRANSLATIONS_SEED.he[key] ?? fallback ?? key;
  return { useT: () => t, useLocale: () => ({ locale: "he", dir: "rtl" }) };
});
const saveOrders = vi.fn(async (_u: unknown) => ({ success: true }));
const update = vi.fn(async (_id: string, _patch: unknown) => ({ success: true }));
vi.mock("@/services", () => ({ saveProductSortOrders: (u: unknown) => saveOrders(u), updateProduct: (id: string, p: unknown) => update(id, p) }));
vi.mock("@/components/catalog/product-image", () => ({ ProductImage: () => <span /> }));

const { categoryGroups, reorderSortOrders, endOfGroupSortOrder, placementFor, categoryProductTotal } = await import("@/lib/menu/category-order");
const { applyDisplayFilters } = await import("@/lib/menu/category-tree");
const { CategoryProductsPanel } = await import("@/features/admin/category-products-panel");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const he = (k: string) => ADMIN_TRANSLATIONS.he[k]!;
const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

const cat = (id: string, sortOrder: number, parentId: string | null = null): Category =>
  ({ id, name_he: id, name_ar: id, name_en: id, icon: "", image: "", color: "", sortOrder, active: true, parentId }) as Category;
const prod = (id: string, sortOrder: number, categoryId: string, extra: Partial<Product> = {}): Product =>
  ({ id, name_he: id, name_ar: id, name_en: id, categoryId, subcategoryId: null, price: 10, sortOrder, active: true, available: true, hidden: false, ...extra }) as Product;

const CATS = [cat("coffee", 1), cat("cold", 2, "coffee"), cat("pastry", 3)];
const PRODUCTS = [
  prod("espresso", 3, "coffee"),
  prod("latte", 7, "coffee", { price: 18, sales: [{ saleId: "S1", kind: "percent", value: 20, startsAt: "2026-01-01T00:00:00Z", endsAt: "2027-01-01T00:00:00Z" }] } as Partial<Product>),
  prod("cappuccino", 5, "coffee"),
  prod("iced", 4, "coffee", { subcategoryId: "cold" }),
  prod("frappe", 2, "cold"),
  prod("croissant", 1, "pastry"),
  prod("test", 0, "coffee", { isTestProduct: true }),
];

beforeEach(() => {
  saveOrders.mockClear();
  update.mockClear();
});
afterEach(() => cleanup());

describe("a category's products, as the menu shows them (pure)", () => {
  it("root: its own products, then each subcategory; by sortOrder; test products left out", () => {
    const groups = categoryGroups(PRODUCTS, CATS, "coffee");
    expect(groups.map((g) => [g.category.id, g.direct, g.products.map((p) => p.id)])).toEqual([
      ["coffee", true, ["espresso", "cappuccino", "latte"]],
      ["cold", false, ["frappe", "iced"]],
    ]);
    expect(categoryGroups(PRODUCTS, CATS, "cold").map((g) => g.products.map((p) => p.id))).toEqual([["frappe", "iced"]]);
    expect(categoryProductTotal(PRODUCTS, CATS, "coffee")).toBe(5);
  });

  it("a drag hands the group's own numbers out again: nothing else moves", () => {
    const [direct] = categoryGroups(PRODUCTS, CATS, "coffee");
    // latte to the top: espresso 3, cappuccino 5, latte 7 → latte 3, espresso 5, cappuccino 7.
    expect(reorderSortOrders(direct!.products, ["latte", "espresso", "cappuccino"])).toEqual([
      { id: "latte", sortOrder: 3 },
      { id: "espresso", sortOrder: 5 },
      { id: "cappuccino", sortOrder: 7 },
    ]);
    // Same order: nothing to save. Equal numbers (old data) become strictly increasing.
    expect(reorderSortOrders(direct!.products, ["espresso", "cappuccino", "latte"])).toEqual([]);
    const same = [prod("a", 0, "x"), prod("b", 0, "x"), prod("c", 0, "x")];
    expect(reorderSortOrders(same, ["c", "a", "b"])).toEqual([
      { id: "a", sortOrder: 1 },
      { id: "b", sortOrder: 2 },
    ]);
    // A list that doesn't match the group is ignored.
    expect(reorderSortOrders(direct!.products, ["latte"])).toEqual([]);
  });

  it("a moved product goes to the end; a subcategory saves under its root", () => {
    expect(endOfGroupSortOrder(categoryGroups(PRODUCTS, CATS, "pastry")[0]!.products)).toBe(2);
    expect(endOfGroupSortOrder([])).toBe(1);
    expect(placementFor(CATS[1]!)).toEqual({ categoryId: "coffee", subcategoryId: "cold" });
    expect(placementFor(CATS[2]!)).toEqual({ categoryId: "pastry", subcategoryId: null });
  });
});

describe("the menu sorts and filters by the price paid now", () => {
  it("a product on sale sorts and filters by its sale price", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T10:00:00Z"));
    const list = [prod("a", 1, "c", { price: 15 }), prod("latte", 2, "c", { price: 18, sales: PRODUCTS[1]!.sales } as Partial<Product>)];
    // latte: ₪18 → ₪14.40 on sale.
    expect(applyDisplayFilters(list, { sortBy: "price-asc" }, "he").map((p) => p.id)).toEqual(["latte", "a"]);
    expect(applyDisplayFilters(list, { maxPrice: 14.5 }, "he").map((p) => p.id)).toEqual(["latte"]);
    // After the sale: the regular price again.
    expect(applyDisplayFilters(list, { sortBy: "price-asc" }, "he", Date.parse("2027-02-01")).map((p) => p.id)).toEqual(["a", "latte"]);
    vi.useRealTimers();
    for (const f of ["src/lib/menu/map-master-menu.ts", "src/services/productService.ts"]) {
      expect(read(f)).toContain("effectivePrice(a) - effectivePrice(b)");
      expect(read(f)).not.toMatch(/p\.price >= filters\.minPrice/);
    }
  });
});

describe("the panel (rendered)", () => {
  const renderPanel = (onEdit = vi.fn()) => render(<CategoryProductsPanel categoryId="coffee" products={PRODUCTS} categories={CATS} onEdit={onEdit} />);

  it("groups as on the menu, with drag handles, price (sale shown), available, edit, move", () => {
    const onEdit = vi.fn();
    const { container } = renderPanel(onEdit);
    expect([...container.querySelectorAll("[data-category-group]")].map((g) => g.getAttribute("data-category-group"))).toEqual(["coffee", "cold"]);
    expect(container.querySelectorAll("[data-category-product]")).toHaveLength(5);
    expect(screen.getAllByLabelText(he("admin.catProducts.dragLabel"))).toHaveLength(5);
    expect(container.querySelector('[data-category-price="latte"] s')!.textContent).toContain("18");
    fireEvent.click(container.querySelector('[data-category-edit="espresso"]')!);
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: "espresso" }));
  });

  it("quick price: Enter saves once; Escape cancels; a product on sale shows the note", async () => {
    const { container } = renderPanel();
    fireEvent.click(container.querySelector('[data-category-price="latte"]')!);
    expect(screen.getByText(he("admin.catProducts.saleNote"))).toBeInTheDocument();
    const input = container.querySelector("[data-category-price-input]") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "20" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith("latte", { price: 20 });
    fireEvent.click(container.querySelector('[data-category-price="espresso"]')!);
    const second = container.querySelector("[data-category-price-input]") as HTMLInputElement;
    fireEvent.change(second, { target: { value: "99" } });
    fireEvent.keyDown(second, { key: "Escape" });
    fireEvent.blur(second);
    await new Promise((r) => setTimeout(r, 0));
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("available switch: the existing field only", async () => {
    const { container } = renderPanel();
    fireEvent.click(container.querySelector('[data-category-available="espresso"] input')!);
    await waitFor(() => expect(update).toHaveBeenCalledWith("espresso", { available: false }));
  });

  it("move to another category: confirmation, then to the end of it", async () => {
    const { container } = renderPanel();
    fireEvent.click(container.querySelector('[data-category-move="espresso"]')!);
    fireEvent.change(document.querySelector("[data-category-move-to]")!, { target: { value: "pastry" } });
    expect(screen.getByText(/המוצר יוצא מ/)).toBeInTheDocument();
    fireEvent.click(document.querySelector("[data-category-move-confirm]")!);
    await waitFor(() => expect(update).toHaveBeenCalledWith("espresso", { categoryId: "pastry", subcategoryId: null, sortOrder: 2 }));
  });

  it("add an existing product: from another category, into a chosen group, to its end", async () => {
    renderPanel();
    fireEvent.click(document.querySelector("[data-category-add-product]")!);
    fireEvent.change(document.querySelector("[data-category-add-search]")!, { target: { value: "crois" } });
    fireEvent.click(document.querySelector('[data-category-add-match="croissant"]')!);
    fireEvent.click(screen.getByLabelText("cold"));
    fireEvent.click(document.querySelector("[data-category-add-confirm]")!);
    await waitFor(() => expect(update).toHaveBeenCalledWith("croissant", { categoryId: "coffee", subcategoryId: "cold", sortOrder: 5 }));
  });
});

describe("wiring", () => {
  it("categories page opens the panel; products page arranges by category only; offers by drag", () => {
    const categories = read("src/features/admin/categories-admin.tsx");
    expect(categories).toContain("<CategoryProductsPanel");
    expect(categories).toContain("data-category-open-products");
    const products = read("src/features/admin/products-admin.tsx");
    expect(products).toContain("<CategoryProductsPanel");
    expect(products).not.toContain("reorderProducts(items");
    expect(read("src/features/admin/assistant-manager-admin.tsx")).not.toContain("ChevronUp");
    expect(read("src/services/productService.ts")).toContain("const batch = writeBatch(db);");
  });

  it("texts in three languages", () => {
    const admin = read("src/data/admin-translations.ts");
    for (const key of ["admin.catProducts.title", "admin.catProducts.dragHint", "admin.catProducts.leaves", "admin.catProducts.saleNote", "admin.assistant.offersDragHint"]) {
      expect(admin.split(`"${key}":`).length - 1).toBe(3);
    }
  });
});
