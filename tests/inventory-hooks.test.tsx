import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * fix/inventory-hooks: InventorySection returned the Categories panel early, before its hooks (a
 * Rules-of-Hooks break, 15 lint errors). It didn't crash yet only because the one hook above the
 * return read context; any stateful hook there would crash the switch between Products / Ledger /
 * Alerts and Categories ("Rendered fewer hooks than expected"). Now two components.
 */

vi.mock("@/components/providers/locale-provider", async () => {
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { useState } = await import("react");
  const t = (key: string) => ADMIN_TRANSLATIONS.he[key] ?? UI_TRANSLATIONS_SEED.he[key] ?? key;
  // A stateful hook on purpose: the app's useT only reads context (React doesn't count that), which
  // is why the early return didn't crash yet — any stateful hook above it would have. This keeps the
  // structure safe whatever hooks are added later.
  const useT = () => {
    useState(0);
    return t;
  };
  return { useT, useLocale: () => ({ locale: "he", dir: "rtl", t }) };
});
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ user: { role: "Admin" } }) }));
vi.mock("@/hooks/useAdminPath", () => ({ useAdminPath: () => (segment: string) => (segment ? `/admin/${segment}` : "/admin") }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/admin/costing", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/features/admin/inventory/ingredient-categories-panel", () => ({
  IngredientCategoriesPanel: () => <div data-testid="categories-panel" />,
}));

// jsdom has no matchMedia (the table reads the screen width).
window.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  addListener: () => undefined,
  removeListener: () => undefined,
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const { InventorySection } = await import("@/features/admin/inventory/inventory-hub");

const props = {
  ingredients: [],
  suppliers: [],
  offers: [],
  movements: [],
  records: [],
  invoices: [],
  posImports: [],
  zReports: [],
  financeEntries: [],
  maps: [],
  recipes: [],
  products: [],
  itemMaps: [],
  locale: "he" as const,
  settingsVatRate: 18,
  onToast: vi.fn(),
  onAddProduct: vi.fn(),
  onEditProduct: vi.fn(),
};

afterEach(cleanup);

describe("Inventory: switching tabs keeps the same hooks", () => {
  it("Products → Categories → Ledger → Alerts → Categories → Products without an error", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { rerender } = render(<InventorySection {...props} pane="products" />);
    for (const pane of ["categories", "ledger", "alerts", "categories", "products"] as const) {
      expect(() => rerender(<InventorySection {...props} pane={pane} />)).not.toThrow();
      expect(Boolean(screen.queryByTestId("categories-panel"))).toBe(pane === "categories");
    }
    const hookErrors = errors.mock.calls.flat().filter((arg) => /hooks|change in the order of Hooks/i.test(String(arg)));
    expect(hookErrors).toEqual([]);
    errors.mockRestore();
  });

  it("no hook is called after the Categories return", () => {
    const source = readFileSync(resolve(process.cwd(), "src/features/admin/inventory/inventory-hub.tsx"), "utf8");
    const start = source.indexOf("export function InventorySection(");
    const wrapper = source.slice(start, source.indexOf("function InventoryItemsSection(", start));
    expect(wrapper).toContain("return <InventoryItemsSection {...props} />;");
    expect(wrapper).not.toMatch(/\buse[A-Z]\w*\(/);
  });
});
