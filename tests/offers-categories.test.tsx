import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Category, Product } from "@/types";

/**
 * Admin → Categories: "Show on the Offers page" (off by default). On the Offers page each marked
 * category is its own part, named after it, in its menu order: bundles → on sale now → marked
 * categories → recommended; a product shows once (first part). The products stay on the menu.
 */

const NOW = Date.parse("2026-11-28T10:00:00Z");
const SALE = [{ saleId: "S1", kind: "percent", value: 20, startsAt: "2026-01-01T00:00:00Z", endsAt: "2027-01-01T00:00:00Z" }];

function cat(id: string, sortOrder: number, over: Partial<Category> = {}): Category {
  return { id, name_he: `${id}-he`, name_ar: `${id}-ar`, name_en: `${id}-en`, icon: "", image: "", color: "#000", sortOrder, active: true, parentId: null, ...over };
}
function prod(id: string, categoryId: string, sortOrder: number, over: Partial<Product> = {}): Product {
  return {
    id,
    name_he: id,
    name_ar: id,
    name_en: id,
    description_he: "",
    description_ar: "",
    description_en: "",
    categoryId,
    price: 30,
    cost: 0,
    profit: 0,
    businessType: "food",
    image: "",
    isPopular: false,
    isNew: false,
    available: true,
    active: true,
    sortOrder,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

const CATEGORIES: Category[] = [
  cat("desserts", 2),
  cat("drinks", 1, { showOnOffers: true }),
  cat("cold", 1, { parentId: "drinks" }),
  cat("cakes", 1, { parentId: "desserts", showOnOffers: true }),
  cat("food", 3, { showOnOffers: true, active: false }),
];
const PRODUCTS: Product[] = [
  prod("espresso", "drinks", 2),
  prod("latte", "drinks", 1, { sales: SALE } as Partial<Product>),
  prod("iced", "drinks", 3, { subcategoryId: "cold" }),
  prod("cheesecake", "desserts", 1, { subcategoryId: "cakes" }),
  prod("brownie", "desserts", 2),
  prod("toast", "food", 1),
  prod("secret", "drinks", 4, { active: false }),
];
const OFFERS = [{ productId: "espresso" }, { productId: "brownie" }, { productId: "cheesecake" }];

const state = { categories: CATEGORIES, products: PRODUCTS, bundles: [] as unknown[] };

vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED.he[key] ?? fallback ?? key;
  return { useT: () => t, useLocale: () => ({ locale: "he", dir: "rtl" }) };
});
vi.mock("@/hooks/useProducts", () => ({
  useProducts: () => ({ products: state.products.filter((p) => p.active), loading: false }),
  useCategories: () => ({ categories: state.categories, loading: false }),
}));
vi.mock("@/hooks/usePopularity", () => ({ usePopularProducts: (p: Product[]) => p, topPopular: (p: Product[]) => p.slice(0, 2) }));
vi.mock("@/features/sales/sale-price-view", () => ({ useSaleClock: () => NOW }));
vi.mock("@/features/catalog/product-card", () => ({ ProductCard: ({ product }: { product: Product }) => <span>{product.id}</span> }));
vi.mock("@/features/catalog/product-detail-drawer", () => ({ ProductDetailDrawer: () => null }));
vi.mock("@/features/catalog/catalog-modifier-preview-context", () => ({
  CatalogModifierPreviewProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/features/bundles/bundles-section", () => ({ BundlesSection: () => <div data-bundles /> }));
vi.mock("@/features/bundles/use-bundles", () => ({ useActiveBundles: () => ({ bundles: state.bundles, loaded: true }) }));

const { offerCategorySections, offersPageSections } = await import("@/lib/catalog/offers");
const { OffersScreen } = await import("@/features/offers/offers-screen");
const { categorySchema } = await import("@/lib/validation/schemas");
const { mapCategory } = await import("@/lib/mappers");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");

const ids = (list: Product[]) => list.map((p) => p.id);
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("offerCategorySections", () => {
  it("marked categories in menu order, products as the menu shows them; hidden ones left out", () => {
    const out = offerCategorySections(PRODUCTS, CATEGORIES, "he");
    expect(out.map((s) => s.category.id)).toEqual(["drinks", "cakes"]);
    // A root: its own products (menu order), then its subcategories; inactive product left out.
    expect(ids(out[0]!.products)).toEqual(["latte", "espresso", "iced"]);
    // A subcategory alone: only its products, not the rest of "desserts".
    expect(ids(out[1]!.products)).toEqual(["cheesecake"]);
  });

  it("nothing marked → no category parts (off by default)", () => {
    expect(offerCategorySections(PRODUCTS, CATEGORIES.map((c) => ({ ...c, showOnOffers: undefined })), "he")).toEqual([]);
  });
});

describe("offersPageSections", () => {
  it("on sale → marked categories → recommended; each product once, in the first part", () => {
    const parts = offersPageSections(PRODUCTS, CATEGORIES, OFFERS, NOW, "he");
    expect(parts.map((p) => (p.key === "category" ? `category:${p.category.id}` : p.key))).toEqual(["onSale", "category:drinks", "category:cakes", "recommended"]);
    expect(parts.map((p) => ids(p.products))).toEqual([["latte"], ["espresso", "iced"], ["cheesecake"], ["brownie"]]);
  });

  it("a part left empty by the de-duplication is dropped", () => {
    const parts = offersPageSections(PRODUCTS, CATEGORIES, [{ productId: "espresso" }], NOW, "he");
    expect(parts.map((p) => p.key)).toEqual(["onSale", "category", "category"]);
  });

  it("when the sale is over, the product is back in its category part", () => {
    const after = Date.parse("2027-02-01T00:00:00Z");
    const parts = offersPageSections(PRODUCTS, CATEGORIES, [], after, "he");
    expect(parts[0]!.key).toBe("category");
    expect(ids(parts[0]!.products)).toEqual(["latte", "espresso", "iced"]);
  });
});

describe("Offers page", () => {
  beforeEach(() => {
    state.categories = CATEGORIES;
    state.products = PRODUCTS;
    state.bundles = [];
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ offers: OFFERS }) })));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("bundles, on sale, each marked category under its name, then recommended — no product twice", async () => {
    const { container } = render(<OffersScreen />);
    await waitFor(() => expect(container.querySelector("[data-offers-section]")).toBeTruthy());
    const sections = Array.from(container.querySelectorAll("[data-offers-section]"));
    expect(sections.map((s) => s.getAttribute("data-offers-section"))).toEqual(["onSale", "category", "category", "recommended"]);
    expect(sections.map((s) => s.querySelector("h2")?.textContent)).toEqual([
      UI_TRANSLATIONS_SEED.he["offers.onSale"],
      "drinks-he",
      "cakes-he",
      UI_TRANSLATIONS_SEED.he["offers.recommended"],
    ]);
    const shown = Array.from(container.querySelectorAll("[data-offer-product]")).map((n) => n.getAttribute("data-offer-product"));
    expect(shown).toEqual(["latte", "espresso", "iced", "cheesecake", "brownie"]);
    expect(new Set(shown).size).toBe(shown.length);
    // Bundles come first, before every product part.
    const bundles = container.querySelector("[data-bundles]")!;
    expect(bundles.compareDocumentPosition(sections[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("only a marked category (no sale, no recommended) counts as an offer: no 'No offers' box", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ offers: [] }) })));
    state.categories = [cat("desserts", 1, { showOnOffers: true })];
    state.products = [prod("brownie", "desserts", 1)];
    const { container } = render(<OffersScreen />);
    await waitFor(() => expect(container.querySelector("[data-offers-section]")).toBeTruthy());
    expect(container.querySelector("[data-offers-empty]")).toBeNull();
    expect(container.querySelector("[data-offers-section]")!.getAttribute("data-offers-section")).toBe("category");
  });
});

describe("admin and data", () => {
  it("off by default: the form schema, the mapper (old categories) and the new-category defaults", () => {
    const parsed = categorySchema.parse({ nameHe: "א", nameAr: "ب", nameEn: "c", icon: "coffee", sortOrder: 1 });
    expect(parsed.showOnOffers).toBe(false);
    const base = { id: "x", nameHe: "א", nameAr: "ب", nameEn: "c", icon: "coffee", imageUrl: "", sortOrder: 1, active: true };
    expect(mapCategory(base).showOnOffers).toBe(false);
    expect(mapCategory({ ...base, showOnOffers: true }).showOnOffers).toBe(true);
    const admin = read("src/features/admin/categories-admin.tsx");
    expect(admin).toContain('form.register("showOnOffers")');
    expect(admin).toContain("showOnOffers: cat.showOnOffers === true");
    expect(admin.match(/showOnOffers: false,/g)?.length).toBe(2);
  });

  it("texts in he / ar / en", () => {
    for (const l of ["he", "ar", "en"] as const) {
      for (const k of ["admin.categories.showOnOffers", "admin.categories.showOnOffersHint", "admin.categories.onOffersBadge"]) {
        expect(ADMIN_TRANSLATIONS[l][k], `${l} ${k}`).toBeTruthy();
      }
    }
  });
});
