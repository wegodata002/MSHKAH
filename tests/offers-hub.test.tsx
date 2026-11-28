import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Category, Product } from "@/types";

/**
 * Admin → Offers: one page for everything the site's Offers page shows. "What's on the site" = /offers
 * (same hook and function); discounts and bundles unchanged and locked for non-admins; offer
 * categories (show on offers: all staff; 🚚 free delivery: system admin only) saved at once; the
 * recommended list moved here (only `featuredProductIds` written); a short guide that can be closed.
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
  cat("campaigns", 1, { showOnOffers: true, freeDelivery: true, freeDeliveryMin: 0 }),
  cat("coffee", 2),
  cat("cold", 1, { parentId: "coffee" }),
  cat("desserts", 3, { active: false }),
];
const PRODUCTS: Product[] = [
  prod("offer01", "campaigns", 1, { price: 100 }),
  prod("offer02", "campaigns", 2, { price: 100 }),
  prod("latte", "coffee", 1, { price: 18, sales: SALE } as Partial<Product>),
  prod("iced", "coffee", 2, { subcategoryId: "cold" }),
  prod("cake", "desserts", 1),
];
const FEATURED = ["iced", "offer01"]; // offer01 already in its category part → shown once

const state = {
  role: "Admin" as "Admin" | "Manager" | "Employee",
  featured: FEATURED,
  products: PRODUCTS,
  categories: CATEGORIES,
};
const updateCategory = vi.fn(async (..._args: unknown[]) => ({ success: true }));
const updateAssistantConfig = vi.fn(async (..._args: unknown[]) => ({ success: true }));

vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => ADMIN_TRANSLATIONS.he[key] ?? UI_TRANSLATIONS_SEED.he[key] ?? fallback ?? key;
  return { useT: () => t, useLocale: () => ({ locale: "he", dir: "rtl" }) };
});
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ user: { uid: "u1", role: state.role } }) }));
vi.mock("@/hooks/useProducts", () => ({
  useProducts: () => ({ products: state.products.filter((p) => p.active), loading: false }),
  useAllProducts: () => ({ products: state.products, loading: false }),
  useCategories: () => ({ categories: state.categories.filter((c) => c.active), loading: false }),
  useAllCategories: () => ({ categories: state.categories, loading: false }),
}));
vi.mock("@/features/catalog/catalog-modifier-preview-context", () => ({
  CatalogModifierPreviewProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/hooks/usePopularity", () => ({ usePopularProducts: (p: Product[]) => p, topPopular: (p: Product[]) => p.slice(0, 2) }));
vi.mock("@/features/bundles/use-bundles", () => ({ useActiveBundles: () => ({ bundles: [], loaded: true }) }));
vi.mock("@/services", () => ({ updateCategory: (...a: unknown[]) => updateCategory(...a) }));
vi.mock("@/services/assistantService", () => ({
  subscribeToAssistantConfig: (onData: (c: { featuredProductIds: string[] }) => void) => {
    onData({ featuredProductIds: state.featured });
    return () => {};
  },
  updateAssistantConfig: (...a: unknown[]) => updateAssistantConfig(...a),
}));
vi.mock("@/services/categoryService", () => ({
  subscribeToCategories: (onData: (c: unknown[]) => void) => {
    onData(state.categories);
    return () => {};
  },
}));
vi.mock("@/features/sales/sale-price-view", async (orig) => ({ ...(await orig<object>()), useSaleClock: () => NOW }));
vi.mock("@/features/admin/sales-admin", () => ({ SalesAdmin: () => <div data-testid="sales-admin" /> }));
vi.mock("@/features/admin/bundles-admin", () => ({ BundlesAdmin: () => <div data-testid="bundles-admin" /> }));
vi.mock("@/features/admin/category-products-panel", () => ({ CategoryProductsPanel: ({ categoryId }: { categoryId: string }) => <div data-testid="products-panel">{categoryId}</div> }));
vi.mock("@/features/admin/product-form/product-form-dialog", () => ({ ProductFormDialog: () => null }));
vi.mock("@/features/catalog/product-card", () => ({ ProductCard: ({ product }: { product: Product }) => <span>{product.id}</span> }));
vi.mock("@/features/catalog/product-detail-drawer", () => ({ ProductDetailDrawer: () => null }));
vi.mock("@/features/bundles/bundles-section", () => ({ BundlesSection: () => null }));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: ({ fill: _f, unoptimized: _u, priority: _p, ...rest }: Record<string, unknown>) => <img {...(rest as object)} />,
}));

const { SalesPage } = await import("@/features/admin/sales-page");
const { OffersScreen } = await import("@/features/offers/offers-screen");
const { SitePreview } = await import("@/features/admin/offers-hub/site-preview");
const { categoriesInTreeOrder, parseFreeDeliveryMin } = await import("@/features/admin/offers-hub/offer-categories");
const { tabFromSearch } = await import("@/features/admin/offers-hub/tabs");
const { OFFER_GUIDE_KEY } = await import("@/features/admin/offers-hub/offer-guide");
const { FreeDeliveryFields } = await import("@/features/admin/free-delivery-fields");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const he = (k: string) => ADMIN_TRANSLATIONS.he[k]!;
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

beforeEach(() => {
  state.role = "Admin";
  state.featured = FEATURED;
  state.products = PRODUCTS;
  state.categories = CATEGORIES;
  updateCategory.mockClear();
  updateAssistantConfig.mockClear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/admin/sales");
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ offers: state.featured.map((productId) => ({ productId })) }) })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tab = (id: string) => document.querySelector(`[data-sales-tab="${id}"]`) as HTMLElement;

describe("pure helpers", () => {
  it("?tab= opens a tab (old ?tab=bundles links too); unknown → What's on the site", () => {
    expect(tabFromSearch("?tab=bundles")).toBe("bundles");
    expect(tabFromSearch("?tab=recommended")).toBe("recommended");
    expect(tabFromSearch("?tab=nope")).toBe("site");
    expect(tabFromSearch("")).toBe("site");
  });

  it("categories in the menu's order (root, then its subcategories); 'from ₪' parsing", () => {
    expect(categoriesInTreeOrder(CATEGORIES).map((r) => `${r.depth}:${r.category.id}`)).toEqual(["0:campaigns", "0:coffee", "1:cold", "0:desserts"]);
    expect(parseFreeDeliveryMin("")).toBe(0);
    expect(parseFreeDeliveryMin("80")).toBe(80);
    expect(parseFreeDeliveryMin("12.345")).toBe(12.35);
    expect(parseFreeDeliveryMin("20000")).toBeNull();
    expect(parseFreeDeliveryMin("abc")).toBeNull();
  });
});

describe("What's on the site = /offers", () => {
  it("the same products in the same order as the site's Offers page, each once", async () => {
    const site = render(<OffersScreen />);
    await waitFor(() => expect(site.container.querySelector("[data-offer-product]")).toBeTruthy());
    const onSite = Array.from(site.container.querySelectorAll("[data-offer-product]")).map((n) => n.getAttribute("data-offer-product"));
    site.unmount();
    const admin = render(<SitePreview onEdit={() => {}} />);
    const inAdmin = Array.from(admin.container.querySelectorAll("[data-site-preview-product]")).map((n) => n.getAttribute("data-site-preview-product"));
    expect(inAdmin).toEqual(onSite);
    expect(inAdmin).toEqual(["latte", "offer01", "offer02", "iced"]);
    expect(Array.from(admin.container.querySelectorAll("[data-site-preview-part]")).map((n) => n.getAttribute("data-site-preview-part"))).toEqual(["onSale", "category", "recommended"]);
    expect(read("src/features/offers/offers-screen.tsx")).toContain("useOffersPage(offers)");
  });

  it("🚚 on a part with free delivery; 'Edit' opens the right tab (a category → its products window)", async () => {
    render(<SalesPage />);
    const part = document.querySelector('[data-site-preview-part="category"]') as HTMLElement;
    expect(part.querySelector("[data-free-delivery-tag]")).toBeTruthy();
    fireEvent.click(within(part).getByText(new RegExp(he("admin.offersHub.edit"))));
    expect(tab("categories").getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(screen.getByTestId("products-panel").textContent).toBe("campaigns"));
    expect(window.location.search).toBe("?tab=categories");
  });

  it("nothing on offer: says what customers see", () => {
    state.featured = [];
    state.products = PRODUCTS.map((p) => ({ ...p, sales: undefined }));
    state.categories = CATEGORIES.map((c) => ({ ...c, showOnOffers: false }));
    const { container } = render(<SitePreview onEdit={() => {}} />);
    expect(container.querySelector("[data-site-preview-part]")).toBeNull();
    expect(container.querySelector("[data-site-preview-empty]")!.textContent).toContain(UI_TRANSLATIONS_SEED.he["offers.none"]!);
  });
});

describe("permissions", () => {
  it("Employee: page open; discounts and bundles locked; free delivery locked; 'show on offers' works", async () => {
    state.role = "Employee";
    render(<SalesPage />);
    fireEvent.click(tab("sales"));
    expect(document.querySelector('[data-offers-hub-locked="sales"]')).toBeTruthy();
    expect(screen.queryByTestId("sales-admin")).toBeNull();
    fireEvent.click(tab("bundles"));
    expect(screen.queryByTestId("bundles-admin")).toBeNull();

    fireEvent.click(tab("categories"));
    const free = document.querySelector('[data-offer-category-free="campaigns"]') as HTMLButtonElement;
    expect(free.getAttribute("aria-checked")).toBe("true"); // sees the state
    expect(free.disabled).toBe(true); // can't change it
    expect((document.querySelector('[data-offer-category-min="campaigns"]') as HTMLInputElement).disabled).toBe(true);
    expect(document.querySelector("[data-offer-categories-locked]")).toBeTruthy();

    await act(async () => fireEvent.click(document.querySelector('[data-offer-category-show="coffee"]')!));
    expect(updateCategory).toHaveBeenCalledWith("coffee", { showOnOffers: true });
  });

  it("Admin: discounts and bundles as before; free delivery saved at once; 'from ₪' on Enter", async () => {
    render(<SalesPage />);
    fireEvent.click(tab("sales"));
    expect(screen.getByTestId("sales-admin")).toBeTruthy();
    fireEvent.click(tab("bundles"));
    expect(screen.getByTestId("bundles-admin")).toBeTruthy();

    fireEvent.click(tab("categories"));
    await act(async () => fireEvent.click(document.querySelector('[data-offer-category-free="coffee"]')!));
    expect(updateCategory).toHaveBeenLastCalledWith("coffee", { freeDelivery: true });
    expect(document.querySelector('[data-offer-categories-status="ok"]')).toBeTruthy();

    const min = document.querySelector('[data-offer-category-min="campaigns"]') as HTMLInputElement;
    fireEvent.change(min, { target: { value: "80" } });
    await act(async () => {
      fireEvent.keyDown(min, { key: "Enter" });
      fireEvent.blur(min);
    });
    expect(updateCategory).toHaveBeenLastCalledWith("campaigns", { freeDeliveryMin: 80 });
    expect(updateCategory).toHaveBeenCalledTimes(2);
  });

  it("the free delivery fields in the product and category editors are locked for non-admins", () => {
    const { container } = render(<FreeDeliveryFields enabled min="" onChange={() => {}} hint="" locked />);
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(container.querySelector("[data-free-delivery-locked]")).toBeTruthy();
    expect(read("src/features/admin/product-form/product-form-dialog.tsx")).toContain("locked={!isSystemAdmin}");
    expect(read("src/features/admin/categories-admin.tsx")).toContain("locked={!isSystemAdmin}");
    // The menu shows the page to all staff now (no adminOnly on it).
    expect(read("src/features/admin/admin-nav-config.ts")).toMatch(/segment: "sales", labelKey: "admin\.sales\.title", icon: BadgePercent \}/);
  });
});

describe("recommended", () => {
  it("drag list with search; Save writes ONLY the recommended list", async () => {
    render(<SalesPage />);
    fireEvent.click(tab("recommended"));
    expect(Array.from(document.querySelectorAll("[data-recommended-item]")).map((n) => n.getAttribute("data-recommended-item"))).toEqual(FEATURED);
    fireEvent.change(document.querySelector("[data-recommended-search]")!, { target: { value: "lat" } });
    fireEvent.click(document.querySelector('[data-recommended-add="latte"]')!);
    fireEvent.click(document.querySelector('[data-recommended-remove="iced"]')!);
    await act(async () => fireEvent.click(document.querySelector("[data-recommended-save]")!));
    expect(updateAssistantConfig).toHaveBeenCalledWith({ featuredProductIds: ["offer01", "latte"] });
    expect(document.querySelector('[data-recommended-status="ok"]')).toBeTruthy();
  });

  it("the assistant page links here and never overwrites the list on its own save", () => {
    const assistant = read("src/features/admin/assistant-manager-admin.tsx");
    expect(assistant).toContain("?tab=recommended");
    expect(assistant).toContain("const { featuredProductIds: _managedOnOffers, ...rest } = config;");
    expect(assistant).toContain("updateAssistantConfig(rest)");
  });
});

describe("guide", () => {
  it("'Which offer should I pick?' opens the right tab, and once closed stays closed on this device", () => {
    const first = render(<SalesPage />);
    expect(document.querySelector("[data-offer-guide]")).toBeTruthy();
    fireEvent.click(document.querySelector('[data-offer-guide-go="categories"]')!);
    expect(tab("categories").getAttribute("aria-selected")).toBe("true");
    fireEvent.click(document.querySelector("[data-offer-guide-close]")!);
    expect(document.querySelector("[data-offer-guide]")).toBeNull();
    expect(window.localStorage.getItem(OFFER_GUIDE_KEY)).toBe("1");
    first.unmount();
    render(<SalesPage />);
    expect(document.querySelector("[data-offer-guide]")).toBeNull();
  });
});

describe("texts", () => {
  it("every Offers page text in he / ar / en", () => {
    const keys = Object.keys(ADMIN_TRANSLATIONS.he).filter((k) => k.startsWith("admin.offersHub."));
    expect(keys.length).toBeGreaterThan(25);
    for (const l of ["ar", "en"] as const) for (const k of keys) expect(ADMIN_TRANSLATIONS[l][k], `${l} ${k}`).toBeTruthy();
  });
});
