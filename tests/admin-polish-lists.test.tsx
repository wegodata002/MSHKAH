import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * fix/admin-polish-lists: the inventory table without cuts or overlaps (fixed layout, sticky product
 * column, full screen above everything, one toolbar row + "View" / "Export"), a visible scrollbar,
 * "Show more (N)" in long admin lists, "← Back" on inner admin screens, the unsaved-changes bar and
 * the browser Back warning, and checkout's "Back to menu" without opening the cart (customer-polish).
 */

vi.mock("@/components/providers/locale-provider", async () => {
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  return {
    useT: () => (key: string) => ADMIN_TRANSLATIONS.he[key] ?? UI_TRANSLATIONS_SEED.he[key] ?? key,
    useLocale: () => ({ locale: "he", dir: "rtl" }),
  };
});

const {
  CELL_PADDING_X,
  CHECKBOX_COLUMN_WIDTH,
  NARROW_DEFAULT_HIDDEN,
  columnOuterWidth,
  columnWidth,
  defaultInventoryView,
  inventoryTableWidth,
  parseInventoryView,
  visibleInventoryColumns,
} = await import("@/lib/inventory/inventory-view");
const { useUnsavedChangesGuard } = await import("@/features/admin/components/unsaved-changes-bar");
const { BackButton } = await import("@/components/layout/back-link");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");

const ROOT = process.cwd();
const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("inventory table: no cuts, no overlaps", () => {
  it("the table width counts every column WITH its cell padding (the old sum was ~16px short per column)", () => {
    const prefs = defaultInventoryView();
    const columns = visibleInventoryColumns(prefs);
    const expected = CHECKBOX_COLUMN_WIDTH + columns.reduce((sum, id) => sum + columnWidth(prefs, id) + CELL_PADDING_X, 0);
    expect(inventoryTableWidth(prefs, columns)).toBe(expected);
    expect(columnOuterWidth(prefs, "product")).toBe(columnWidth(prefs, "product") + 16);
  });

  it("fixed layout + <colgroup>: each column is exactly its width; long text ends in “…” with a tooltip", () => {
    const src = read("src/features/admin/inventory/inventory-sheet.tsx");
    expect(src).toContain('className="table-fixed border-separate border-spacing-0 text-sm"');
    expect(src).toContain("style={{ width: inventoryTableWidth(view.prefs, columns) }}");
    expect(src).toContain("<colgroup>");
    expect(src).toContain("style={{ width: columnOuterWidth(view.prefs, id) }}");
    expect(src).toContain('<div className="w-full min-w-0 truncate" title={columnText(id, row)} data-cell={id}>');
    expect(src).toContain('<span className="block w-full truncate" title={columnTitle(id, t)}>');
    // No fixed-width content that could spill over the next column any more.
    expect(src).not.toMatch(/<div className="truncate" style=\{\{ width: columnWidth/);
  });

  it("the sticky product column has an edge (line + shadow) toward the scrolling side, in both directions", () => {
    const src = read("src/features/admin/inventory/inventory-sheet.tsx");
    expect(src.match(/inventory-sticky-edge sticky start-10/g)?.length).toBe(2);
    const css = read("src/app/globals.css");
    expect(css).toMatch(/\.inventory-sticky-edge \{[^}]*box-shadow: 1px 0 0 0 var\(--sticky-edge-line\), 8px 0/);
    expect(css).toMatch(/\.inventory-sticky-edge:dir\(rtl\) \{[^}]*box-shadow: -1px 0 0 0 var\(--sticky-edge-line\), -8px 0/);
    // Striped rows: the opaque sticky cells take the stripe too (no white blocks).
    expect(css).toMatch(/table\[data-admin-table\] tbody tr:nth-child\(even\) > \.sticky \{[^}]*color-mix\(in srgb, var\(--color-beige\) 45%, var\(--color-warm-white\)\)/);
  });

  it("full screen is a layer on <body> above the admin header (inside the animated <main> it was not)", () => {
    const src = read("src/features/admin/inventory/inventory-sheet.tsx");
    expect(src).toContain("return full && portalReady ? createPortal(sheet, document.body) : sheet;");
    expect(src).toContain('full && "fixed inset-0 z-[110] overflow-hidden bg-cream p-3"');
    // The toolbar is opaque (it was 95%: the header showed through behind the buttons).
    expect(src).toContain('data-inventory-toolbar className="sticky top-0 z-30 flex shrink-0 flex-wrap items-center gap-2 bg-cream py-1 md:flex-nowrap"');
    expect(src).not.toContain("bg-cream/95");
    // The admin table styles also reach the table once it is on <body>.
    const css = read("src/app/globals.css");
    expect(css).toMatch(/\[data-admin\] main table thead th,\s*table\[data-admin-table\] thead th \{/);
  });

  it("one toolbar row: search, filters, New product, then “View” and “Export”", () => {
    const src = read("src/features/admin/inventory/inventory-sheet.tsx");
    const toolbar = src.slice(src.indexOf("data-inventory-toolbar"), src.indexOf("{columnsOpen ? ("));
    for (const marker of ["data-inventory-fullscreen-toggle", "data-inventory-search", 'menuId="view"', 'menuId="export"', "onAddProduct"]) {
      expect(toolbar).toContain(marker);
    }
    // Density, row height, columns, reset, normal/wide, quick filters and sort live in "View".
    const viewMenu = toolbar.slice(toolbar.indexOf('menuId="view"'), toolbar.indexOf('menuId="export"'));
    for (const key of ["admin.inventory.view.compact", "admin.inventory.view.shorter", "admin.inventory.view.columns", "admin.inventory.view.reset", "admin.inventory.view.wide", "admin.inventory.sheet.zero", "admin.inventory.sheet.sortName"]) {
      expect(viewMenu).toContain(key);
    }
    expect(toolbar.slice(toolbar.indexOf('menuId="export"'))).toMatch(/admin\.export\.excel[\s\S]*admin\.export\.pdf/);
    // "Quick edit" works on one selected row: it moved to the selection bar.
    expect(toolbar).not.toContain("admin.inventory.view.quick");
    expect(src).toMatch(/disabled=\{selected\.length !== 1\}[\s\S]{0,400}admin\.inventory\.view\.quick/);
  });

  it("narrow screens (< 1280px) start without category, source, supplier, opening and best price", () => {
    expect(NARROW_DEFAULT_HIDDEN).toEqual(["category", "source", "supplier", "opening", "best"]);
    const prefs = defaultInventoryView();
    const wide = visibleInventoryColumns(prefs, false);
    const narrow = visibleInventoryColumns(prefs, true);
    for (const id of NARROW_DEFAULT_HIDDEN) {
      expect(wide).toContain(id);
      expect(narrow).not.toContain(id);
    }
    expect(narrow[0]).toBe("product");
    expect(narrow.at(-1)).toBe("actions");
  });

  it("the narrow choice is kept apart; preferences saved before it get the desktop choice + the narrow defaults", () => {
    const old = parseInventoryView(JSON.stringify({ hidden: ["notes", "unit"] }));
    expect(old.hidden).toEqual(["notes", "unit"]);
    expect(old.hiddenNarrow).toEqual(["notes", "unit", ...NARROW_DEFAULT_HIDDEN]);
    const own = parseInventoryView(JSON.stringify({ hidden: ["notes"], hiddenNarrow: ["best", "product"] }));
    expect(own.hiddenNarrow).toEqual(["best"]);
    expect(read("src/features/admin/inventory/inventory-sheet.tsx")).toContain("view.toggleColumn(id, narrow)");
  });

  it("“Show more (N)”: 50 rows at a time, starting over when the search / a filter / the sort changes", () => {
    const src = read("src/features/admin/inventory/inventory-sheet.tsx");
    expect(src).toContain("export const INVENTORY_PAGE_SIZE = 50;");
    expect(src).toMatch(/useShowMore\(\s*queried,\s*INVENTORY_PAGE_SIZE,\s*`\$\{search\}\|\$\{category\}\|\$\{supplierId\}\|/);
    expect(src.match(/<ShowMoreButton hidden=\{hiddenRows\}/g)?.length).toBe(2);
  });
});

describe("scrollbar", () => {
  it("opaque and clearly visible in light and dark, hover changes it, site and admin", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/:root \{\s*--scrollbar-thumb: #8c7b70;/);
    expect(css).toMatch(/\.dark \{\s*--scrollbar-thumb: #b8aea6;/);
    expect(css).toMatch(/::-webkit-scrollbar-thumb:hover,\s*::-webkit-scrollbar-thumb:active/);
    // The light island (printed-menu wizard) uses the same light colours.
    expect(css).toMatch(/\.theme-light-island \{[^}]*--scrollbar-thumb: #8c7b70;/);
  });
});

describe("“Show more (N)” in long admin lists", () => {
  const lists: Array<[string, string]> = [
    ["src/features/admin/customers-admin.tsx", "moreCustomers"],
    ["src/features/admin/products-admin.tsx", "moreProducts"],
    ["src/features/admin/users-admin.tsx", "moreUsers"],
    ["src/features/admin/staff-admin.tsx", "moreStaff"],
    ["src/features/admin/coupons-admin.tsx", "moreCoupons"],
    ["src/features/admin/sales-admin.tsx", "moreSales"],
    ["src/features/admin/media-library.tsx", "moreFiles"],
  ];

  it.each(lists)("%s renders only the visible rows and the button", (file, name) => {
    const src = read(file);
    expect(src).toMatch(new RegExp(`const ${name} = useShowMore\\(`));
    expect(src).toContain(`${name}.visible.map(`);
    expect(src).toContain(`<ShowMoreButton hidden={${name}.hidden} onClick={${name}.showMore}`);
  });

  it("20 rows in lists, 24 in the media grid; the products drag view always shows all", () => {
    const steps = read("src/features/admin/components/admin-list-steps.ts");
    expect(steps).toContain("export const ADMIN_LIST_STEP = 20;");
    expect(steps).toContain("export const ADMIN_GRID_STEP = 24;");
    expect(read("src/features/admin/media-library.tsx")).toContain("useShowMore(filtered, ADMIN_GRID_STEP, search)");
    expect(read("src/features/admin/products-admin.tsx")).toContain('{view !== "reorder" ? <ShowMoreButton');
  });

  it("club members keep 30 at a time (stats per batch) with the shared “Show more (N)”", () => {
    const src = read("src/features/admin/club-members.tsx");
    expect(src).toContain("<ShowMoreButton hidden={filtered.length - shown} onClick={() => setShown((n) => n + PAGE)} data-members-more />");
  });
});

describe("“← Back” on inner admin screens", () => {
  it("BackButton: arrow to the right in Hebrew / Arabic (flipped in English), “Back”, calls onBack", () => {
    const onBack = vi.fn();
    render(<BackButton onBack={onBack} />);
    const button = screen.getByText("חזרה").closest("button")!;
    expect(button.querySelector("svg")!.getAttribute("class")).toContain("ltr:rotate-180");
    fireEvent.click(button);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("supplier panel, report on screen, member card on the phone, an order opened from the club", () => {
    expect(read("src/features/admin/inventory/supplier-ledger-screen.tsx")).toContain('<BackButton onBack={onClose} className="-ms-1" />');
    expect(read("src/features/admin/reports/report-viewer.tsx")).toContain('<BackButton onBack={onClose} className="-ms-1" />');
    const member = read("src/features/admin/club-members.tsx");
    expect(member).toContain('<BackButton onBack={onClose} className="-ms-1 md:hidden" />');
    expect(member).toContain('className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-beige/50 md:flex"');
    expect(read("src/features/admin/orders-admin.tsx")).toContain('<BackLink href={`${adminPath("club")}?tab=members`} label={t("admin.clubMembers.back")} className="mb-3" />');
  });
});

describe("unsaved changes: bar + warning on leaving", () => {
  it.each([
    ["src/features/admin/club-admin.tsx", "useUnsavedChangesGuard(dirty);"],
    ["src/features/admin/info-pages-admin.tsx", "useUnsavedChangesGuard(anyDirty);"],
    ["src/features/admin/product-builder-admin.tsx", "useUnsavedChangesGuard(dirty);"],
    ["src/features/admin/offers-hub/recommended-offers.tsx", "useUnsavedChangesGuard(changed);"],
    ["src/features/admin/settings-admin.tsx", "useUnsavedChangesGuard(dirty);"],
  ])("%s has the guard and the bar with Save + Cancel", (file, guard) => {
    const src = read(file);
    expect(src).toContain(guard);
    expect(src).toMatch(/<UnsavedChangesBar[\s\S]{0,200}onDiscard=/);
  });

  it("the app-install / update prompt steps aside while the bar is shown (it covered Save / Cancel)", () => {
    expect(read("src/components/pwa/pwa-manager.tsx")).toContain("[body:has([data-unsaved-bar])_&]:hidden");
  });

  it("club settings: the bar's Save stays off while the values are invalid", () => {
    expect(read("src/features/admin/club-admin.tsx")).toContain("saveDisabled={invalid}");
  });

  it("picking another product with unsaved links asks first", () => {
    const src = read("src/features/admin/product-builder-admin.tsx");
    expect(src).toContain('if (dirty && !window.confirm(t("admin.unsaved.switchConfirm"))) return;');
    expect(src).toContain("onClick={() => pickProduct(item.id)}");
  });

  it("browser Back: asks; Cancel stays (marker put back), OK leaves (one more step back)", () => {
    const push = vi.spyOn(window.history, "pushState");
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const confirm = vi.spyOn(window, "confirm");
    const { rerender } = renderHook(({ dirty }) => useUnsavedChangesGuard(dirty), { initialProps: { dirty: false } });
    expect(push).not.toHaveBeenCalled();

    rerender({ dirty: true });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toMatchObject({ __mishkatUnsavedGuard: true });

    // Back pressed → the page's own entry (no marker): ask; "Cancel" → marker back on top.
    confirm.mockReturnValueOnce(false);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: { __NA: true } }));
    });
    expect(confirm).toHaveBeenCalledWith(ADMIN_TRANSLATIONS.he["admin.unsaved.leaveConfirm"]);
    expect(push).toHaveBeenCalledTimes(2);
    expect(back).not.toHaveBeenCalled();

    // "OK" → leave: one more step back.
    confirm.mockReturnValueOnce(true);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: { __NA: true } }));
    });
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("saved / discarded → the extra history entry is dropped (no warning left behind)", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const { rerender } = renderHook(({ dirty }) => useUnsavedChangesGuard(dirty), { initialProps: { dirty: true } });
    expect(window.history.state).toMatchObject({ __mishkatUnsavedGuard: true });
    rerender({ dirty: false });
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("unmount never goes back (a confirmed link is already navigating)", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const { unmount } = renderHook(() => useUnsavedChangesGuard(true));
    unmount();
    expect(back).not.toHaveBeenCalled();
  });
});

describe("texts", () => {
  it("new texts in Hebrew, Arabic and English", () => {
    for (const locale of ["he", "ar", "en"] as const) {
      for (const key of [
        "admin.inventory.view.menu",
        "admin.inventory.view.show",
        "admin.inventory.view.sort",
        "admin.inventory.view.layout",
        "admin.inventory.view.density",
        "admin.inventory.view.export",
        "admin.inventory.view.narrowColumns",
        "admin.unsaved.switchConfirm",
      ]) {
        expect(ADMIN_TRANSLATIONS[locale][key], `${locale} ${key}`).toBeTruthy();
      }
    }
    expect(ADMIN_TRANSLATIONS.ar["admin.inventory.view.menu"]).not.toBe(ADMIN_TRANSLATIONS.he["admin.inventory.view.menu"]);
  });
});
