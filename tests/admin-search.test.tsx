import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * feat/admin-search: the admin's top search — pages, products, categories (three languages), orders
 * by number, customers (Manager / Admin), club members and raw materials (Admin); keyboard; opening a
 * result directly; "All results"; phone full screen; read only.
 */

let role: "Admin" | "Manager" | "Employee" = "Admin";
let locale: "he" | "ar" | "en" = "he";
const push = vi.fn();

vi.mock("@/components/providers/locale-provider", async () => {
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const t = (key: string) => ADMIN_TRANSLATIONS[locale][key] ?? UI_TRANSLATIONS_SEED[locale][key] ?? key;
  return { useT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ user: { role } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/admin" }));
vi.mock("@/hooks/useAdminPath", () => ({ useAdminPath: () => (segment: string) => (segment ? `/admin/${segment}` : "/admin") }));

const products = [
  { id: "p1", name_he: "לאטה", name_ar: "لاتيه", name_en: "Latte", price: 18, sortOrder: 1 },
  { id: "p2", name_he: "לאטה קר", name_ar: "لاتيه بارد", name_en: "Iced latte", price: 21, sortOrder: 2 },
  { id: "p3", name_he: "קרואסון שקדים", name_ar: "كرواسون باللوز", name_en: "Almond croissant", price: 22, sortOrder: 3 },
];
const categories = [{ id: "c1", name_he: "שתייה חמה", name_ar: "مشروبات ساخنة", name_en: "Hot drinks", sortOrder: 1 }];
const customers = [{ id: "u1", name: "לאה כהן", phone: "052-555-4433", email: "lea@example.com" }];
const members = [{ id: "m1", memberNumber: "77", name: "Salam Abuleil", email: "salam@example.com" }];
const ingredients = [{ id: "i1", name: "אבקת קקאו", category: "מוצרי אפייה" }];
const orders = [{ id: "o1", orderNumber: "MC-2026-K3X9ZQ1A", customerName: "סלאם", status: "delivered", total: 61 }];

const getProducts = vi.fn(async () => products);
const getCats = vi.fn(async () => categories);
const getCust = vi.fn(async () => customers);
const findOrders = vi.fn(async (prefix: string) => orders.filter((o) => o.orderNumber.startsWith(prefix)));
const adminFetch = vi.fn(async () => ({ ok: true, status: 200, data: { members } }));
const subscribeIngredients = vi.fn((onData: (items: unknown[]) => void) => {
  onData(ingredients);
  return () => {};
});
vi.mock("@/services/productService", () => ({ getAllProductsForExport: () => getProducts() }));
vi.mock("@/services/categoryService", () => ({ getAllCategoriesForExport: () => getCats() }));
vi.mock("@/services/customerService", () => ({ getCustomers: () => getCust() }));
vi.mock("@/services/orderService", () => ({ findOrdersByNumberPrefix: (p: string) => findOrders(p) }));
vi.mock("@/services/costingService", () => ({ subscribeToIngredients: (onData: (items: unknown[]) => void) => subscribeIngredients(onData) }));
vi.mock("@/lib/auth/client-admin-fetch", () => ({ clientAdminFetch: () => adminFetch() }));

const search = await import("@/lib/admin-search/search");
const { buildSearchItems, pageItems } = await import("@/features/admin/search/search-items");
const { AdminSearch } = await import("@/features/admin/search/admin-search");
const { useDeepLinkParams } = await import("@/hooks/useDeepLinkParams");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");

const ROOT = process.cwd();
const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");
const tHe = (key: string) => ADMIN_TRANSLATIONS.he[key] ?? key;

beforeEach(() => {
  role = "Admin";
  locale = "he";
  push.mockReset();
  for (const fn of [getProducts, getCats, getCust, findOrders, adminFetch, subscribeIngredients]) fn.mockClear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({ matches: q.includes("min-width: 1024px"), addEventListener() {}, removeEventListener() {} }),
  });
});
afterEach(cleanup);

describe("who sees what", () => {
  it("customers: Manager + Admin; club members and raw materials: Admin; the rest: all staff", () => {
    expect([...search.allowedSearchGroups("Employee")].sort()).toEqual(["categories", "orders", "pages", "products"]);
    expect(search.allowedSearchGroups("Manager").has("customers")).toBe(true);
    expect(search.allowedSearchGroups("Manager").has("members")).toBe(false);
    expect(search.allowedSearchGroups("Manager").has("inventory")).toBe(false);
    expect(search.allowedSearchGroups("Admin").has("members")).toBe(true);
    expect(search.allowedSearchGroups("Admin").has("inventory")).toBe(true);
    expect(search.allowedSearchGroups(null).has("customers")).toBe(false);
  });

  it("pages follow the side menu: admin-only pages only for the system Admin", () => {
    const employee = pageItems("Employee", tHe).map((p) => p.segment);
    const admin = pageItems("Admin", tHe).map((p) => p.segment);
    for (const segment of ["club", "coupons", "staff", "costing", "reports", "users"]) {
      expect(employee).not.toContain(segment);
      expect(admin).toContain(segment);
    }
    expect(employee).toContain("orders");
  });

  it("a group the role may not see is never returned, even with data in it", () => {
    const items = buildSearchItems(
      { products: [], categories: [], customers: customers as never, members: members as never, ingredients: [], loading: false },
      [],
      "Employee",
      "he",
      tHe
    );
    expect(search.searchAdmin("לאה", items, "Employee").map((g) => g.id)).not.toContain("customers");
    expect(search.searchAdmin("Salam", items, "Employee")).toEqual([]);
  });
});

describe("matching (like the menu)", () => {
  const item = (texts: string[], digits?: string[]) => ({ texts, digits });
  it("ignores case, niqqud and Arabic vowel marks", () => {
    expect(search.matchScore("LATTE", item(["Iced latte"]))).toBe(0);
    expect(search.matchScore("לָאטֶה", item(["לאטה"]))).toBe(0);
    expect(search.matchScore("لاتيه", item(["لَاتِيه"]))).toBe(0);
  });
  it("a small typo counts only when nothing matches exactly", () => {
    expect(search.matchScore("לאטע", item(["לאטה"]))).toBe(1);
    expect(search.matchScore("קרואסן", item(["קרואסון שקדים"]))).toBe(1);
    expect(search.matchScore("xyz", item(["לאטה"]))).toBeNull();
    const items = buildSearchItems({ products: products as never, categories: [], customers: [], members: [], ingredients: [], loading: false }, [], "Admin", "he", tHe);
    // "לאטה" matches exactly → the typo-only results are not mixed in.
    const groups = search.searchAdmin("לאטה", items, "Admin");
    expect(groups.find((g) => g.id === "products")!.items.map((i) => i.id)).toEqual(["p1", "p2"]);
  });
  it("phone: any 3+ digits, however it was typed", () => {
    expect(search.matchScore("4433", item(["לאה"], ["0525554433"]))).toBe(0);
    expect(search.matchScore("052-555", item(["לאה"], ["0525554433"]))).toBe(0);
    expect(search.matchScore("12", item(["לאה"], ["0525554433"]))).toBeNull();
  });
  it("order number (MC-2026-K3X9ZQ1A): from its start, or the part read off a ticket (this and last year)", () => {
    const now = new Date("2026-11-30T10:00:00Z");
    expect(search.orderNumberPrefixes("#mc-2026-k3", now)).toEqual(["MC-2026-K3"]);
    expect(search.orderNumberPrefixes("MC-2026", now)).toEqual(["MC-2026"]);
    expect(search.orderNumberPrefixes("k3x9", now)).toEqual(["MC-2026-K3X9", "MC-2025-K3X9"]);
    expect(search.orderNumberPrefixes("K3", now)).toEqual([]);
    expect(search.orderNumberPrefixes("סלאם", now)).toEqual([]);
    expect(search.orderNumberPrefixes("latte au lait", now)).toEqual([]);
  });
  it("at most 5 per group, groups in a fixed order", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, group: "products" as const, title: "t", segment: "products", texts: [`latte ${i}`] }));
    const pages = { id: "pg", group: "pages" as const, title: "Latte page", segment: "", texts: ["latte page"] };
    const groups = search.searchAdmin("latte", [...many, pages], "Admin");
    expect(groups.map((g) => g.id)).toEqual(["pages", "products"]);
    expect(groups[1]!.items).toHaveLength(5);
    expect(groups[1]!.total).toBe(8);
  });
  it("pages are found by any of their three names", () => {
    const items = pageItems("Admin", tHe);
    const groups = search.searchAdmin("orders", items, "Admin");
    expect(groups[0]!.items[0]!.segment).toBe("orders");
    expect(groups[0]!.items[0]!.title).toBe(tHe("admin.orders"));
  });
});

describe("each result opens itself", () => {
  it("links: product / category editor, order, customer card, club member, raw material", () => {
    const items = buildSearchItems(
      { products: products as never, categories: categories as never, customers: customers as never, members: members as never, ingredients: ingredients as never, loading: false },
      orders as never,
      "Admin",
      "he",
      tHe
    );
    const link = (group: string, id: string) => {
      const it = items.find((i) => i.group === group && i.id === id)!;
      return { segment: it.segment, query: it.query };
    };
    expect(link("products", "p1")).toEqual({ segment: "products", query: { edit: "p1" } });
    expect(link("categories", "c1")).toEqual({ segment: "categories", query: { edit: "c1" } });
    expect(link("orders", "o1")).toEqual({ segment: "orders", query: { order: "o1" } });
    expect(link("customers", "u1")).toEqual({ segment: "customers", query: { customer: "u1" } });
    expect(link("members", "m1")).toEqual({ segment: "club", query: { tab: "members", member: "m1" } });
    expect(link("inventory", "i1")).toEqual({ segment: "costing", query: { hub: "inventory", tab: "products", item: "i1", q: "אבקת קקאו" } });
  });

  it("the pages read those links once and take them out of the address", () => {
    window.history.replaceState(null, "", "/admin/products?edit=p1&q=%D7%9C%D7%90%D7%98%D7%94&keep=1");
    const { result } = renderHook(() => useDeepLinkParams(["q", "edit"]));
    expect(result.current).toEqual({ edit: "p1", q: "לאטה" });
    expect(window.location.search).toBe("?keep=1");
    expect(read("src/features/admin/products-admin.tsx")).toContain('useDeepLinkParams(["q", "edit", "category", "status"])');
    expect(read("src/features/admin/categories-admin.tsx")).toContain('useDeepLinkParams(["edit"])');
    expect(read("src/features/admin/customers-admin.tsx")).toContain('useDeepLinkParams(["q", "customer"])');
    expect(read("src/features/admin/orders-admin.tsx")).toContain('useDeepLinkParams(["q"])');
    const costing = read("src/features/admin/costing/costing-admin.tsx");
    expect(costing).toContain('if (hubParam === "inventory") {');
    expect(costing).toContain("initialSearch={inventoryLink?.q}");
    expect(read("src/features/admin/inventory/inventory-hub.tsx")).toContain('useState(props.initialSearch ?? "")');
  });

  it("“All results” pages: products, customers, orders, inventory", () => {
    expect(Object.keys(search.ALL_RESULTS_SEGMENT).sort()).toEqual(["customers", "inventory", "orders", "products"]);
    expect(read("src/features/admin/customers-admin.tsx")).toContain("data-customers-search");
  });
});

describe("the search box", () => {
  const type = async (value: string) => {
    const input = document.querySelector("[data-admin-search=desktop] input") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value } });
    return input;
  };

  it("reads nothing until it is opened; then once, only what the role may see", async () => {
    role = "Employee";
    render(<AdminSearch />);
    expect(getProducts).not.toHaveBeenCalled();
    await type("לא");
    await waitFor(() => expect(getProducts).toHaveBeenCalledTimes(1));
    expect(getCats).toHaveBeenCalledTimes(1);
    expect(getCust).not.toHaveBeenCalled();
    expect(adminFetch).not.toHaveBeenCalled();
    expect(subscribeIngredients).not.toHaveBeenCalled();
  });

  it("as you type: groups with results; ↓ + Enter opens the product's editor", async () => {
    render(<AdminSearch />);
    const input = await type("לאטה");
    await screen.findByText("לאטה");
    const groups = [...document.querySelectorAll("[data-admin-search-group]")].map((g) => g.getAttribute("data-admin-search-group"));
    expect(groups).toContain("products");
    expect(input.getAttribute("role")).toBe("combobox");
    // The Ctrl K badge has no dir of its own (dir="ltr" put it onto the 🔍 in Hebrew / Arabic).
    expect(document.querySelector("[data-admin-search=desktop] kbd")!.hasAttribute("dir")).toBe(false);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/admin/products?edit=p2");
  });

  it("order number (part read off a ticket) → the order; customer by phone → the card; “All results” fills ?q=", async () => {
    render(<AdminSearch />);
    await type("K3X9");
    await screen.findByText("#MC-2026-K3X9ZQ1A · סלאם");
    expect(findOrders).toHaveBeenCalledWith(`MC-${new Date().getFullYear()}-K3X9`);
    fireEvent.click(screen.getByText("#MC-2026-K3X9ZQ1A · סלאם"));
    expect(push).toHaveBeenLastCalledWith("/admin/orders?order=o1");

    await type("4433");
    await screen.findByText("לאה כהן");
    fireEvent.click(screen.getByText("לאה כהן"));
    expect(push).toHaveBeenLastCalledWith("/admin/customers?customer=u1");

    await type("לאטה");
    await screen.findByText("לאטה");
    fireEvent.click(screen.getByText(/כל התוצאות במוצרים/));
    expect(push).toHaveBeenLastCalledWith(`/admin/products?q=${encodeURIComponent("לאטה")}`);
  });

  it("nothing found: a clear message with the search; Esc closes", async () => {
    render(<AdminSearch />);
    const input = await type("zzzzqq");
    await screen.findByText('לא נמצא "zzzzqq"');
    fireEvent.keyDown(input, { key: "Escape" });
    expect(document.querySelector("[data-admin-search-panel]")).toBeNull();
    expect(input.value).toBe("");
  });

  it("Ctrl+K and “/” open it; “/” inside another field does nothing", async () => {
    render(<><AdminSearch /><input data-other /></>);
    const input = document.querySelector("[data-admin-search=desktop] input") as HTMLInputElement;
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
    });
    expect(document.activeElement).toBe(input);
    input.blur();
    const other = document.querySelector("[data-other]") as HTMLInputElement;
    other.focus();
    fireEvent.keyDown(other, { key: "/" });
    expect(document.activeElement).toBe(other);
  });

  it("phone: the 🔍 button opens a full screen with “← Back”", async () => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
    render(<AdminSearch />);
    fireEvent.click(document.querySelector("[data-admin-search-open]")!);
    const sheet = document.querySelector("[data-admin-search=mobile]")!;
    expect(sheet.className).toContain("fixed inset-0");
    expect(sheet.getAttribute("role")).toBe("dialog");
    // On <body>: inside the header (backdrop-blur) a fixed layer was only as tall as the header.
    expect(sheet.parentElement).toBe(document.body);
    fireEvent.click(sheet.querySelector("[data-back-button]")!);
    expect(document.querySelector("[data-admin-search=mobile]")).toBeNull();
  });

  it("Arabic: group titles and results in Arabic", async () => {
    locale = "ar";
    render(<AdminSearch />);
    await type("Latte");
    await screen.findByText("لاتيه");
    expect(screen.getAllByText("المنتجات").length).toBeGreaterThan(0);
  });
});

describe("read only", () => {
  it("no search file writes anything", () => {
    for (const file of [
      "src/lib/admin-search/search.ts",
      "src/features/admin/search/admin-search.tsx",
      "src/features/admin/search/search-items.ts",
      "src/features/admin/search/use-admin-search-data.ts",
    ]) {
      expect(read(file), file).not.toMatch(/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\b/);
    }
    // Orders: one small read by number (range + limit), never the whole collection.
    const orderService = read("src/services/orderService.ts");
    expect(orderService).toMatch(/export async function findOrdersByNumberPrefix[\s\S]{0,500}orderBy\("orderNumber"\),\s*startAt\(p\),\s*endAt\(`\$\{p\}\\uf8ff`\),\s*limit\(max\)/);
  });

  it("texts in Hebrew, Arabic and English", () => {
    const keys = ["admin.search.keysHint", "admin.search.clear", "admin.search.startTyping", "admin.search.loading", "admin.search.noResults", "admin.search.noResultsHint", "admin.search.allResults", "admin.customers.searchPlaceholder", ...search.SEARCH_GROUP_ORDER.map((g) => `admin.search.group.${g}`)];
    for (const l of ["he", "ar", "en"] as const) for (const key of keys) expect(ADMIN_TRANSLATIONS[l][key], `${l} ${key}`).toBeTruthy();
  });
});
