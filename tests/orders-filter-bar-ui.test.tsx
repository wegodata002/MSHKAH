import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrderDateFilter } from "@/lib/orders/list-filters";

/**
 * Admin → Orders filter bar look: one search row, four filters of one size, kind chips with the
 * count in a circle, active filters marked, "Clear all"; the date panel (shortcuts, calendar,
 * from / to, ‹ ›, clear); payment list in groups with icons; the shared Select fits the screen.
 */

vi.mock("@/components/providers/locale-provider", () => ({
  useT: () => (key: string) => key,
  useLocale: () => ({ locale: "he", dir: "rtl" }),
}));

afterEach(cleanup);

const TODAY = "2026-12-15";

async function renderPanel(initial: OrderDateFilter) {
  const { OrderDatePanel } = await import("@/features/admin/orders/order-date-picker");
  const seen: OrderDateFilter[] = [];
  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <OrderDatePanel
        value={value}
        today={TODAY}
        onChange={(next) => {
          seen.push(next);
          setValue(next);
        }}
      />
    );
  }
  render(<Harness />);
  return seen;
}

describe("date panel", () => {
  it("shortcuts: this month is the 1st of the month to today", async () => {
    const seen = await renderPanel({ kind: "today" });
    fireEvent.click(document.querySelector('[data-date-shortcut="month"]')!);
    expect(seen.at(-1)).toEqual({ kind: "range", from: "2026-12-01", to: TODAY });
    fireEvent.click(document.querySelector('[data-date-shortcut="yesterday"]')!);
    expect(seen.at(-1)).toEqual({ kind: "yesterday" });
  });

  it("calendar: one tap = one day, a second later tap = the range end; future days are off", async () => {
    const seen = await renderPanel({ kind: "today" });
    fireEvent.click(document.querySelector('[data-day="2026-12-03"]')!);
    expect(seen.at(-1)).toEqual({ kind: "range", from: "2026-12-03", to: "" });
    fireEvent.click(document.querySelector('[data-day="2026-12-07"]')!);
    expect(seen.at(-1)).toEqual({ kind: "range", from: "2026-12-03", to: "2026-12-07" });
    expect((document.querySelector('[data-day="2026-12-16"]') as HTMLButtonElement).disabled).toBe(true);
    // The range is shown in the From / To boxes.
    expect(document.querySelector("[data-orders-range-from]")?.textContent).toContain("03/12/2026");
    expect(document.querySelector("[data-orders-range-to]")?.textContent).toContain("07/12/2026");
  });

  it("‹ › move the day, never past today; Clear goes back to today", async () => {
    const seen = await renderPanel({ kind: "yesterday" });
    fireEvent.click(screen.getByLabelText("admin.orders.date.prevDay"));
    expect(seen.at(-1)).toEqual({ kind: "range", from: "2026-12-13", to: "" });
    fireEvent.click(document.querySelector("[data-orders-range-clear]")!);
    expect(seen.at(-1)).toEqual({ kind: "today" });
    expect((screen.getByLabelText("admin.orders.date.nextDay") as HTMLButtonElement).disabled).toBe(true);
  });

  it("the month can go back, not past this month", async () => {
    await renderPanel({ kind: "today" });
    expect((screen.getByLabelText("admin.orders.date.nextMonth") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("admin.orders.date.prevMonth"));
    expect(document.querySelector("[data-calendar-month]")?.getAttribute("data-calendar-month")).toBe("2026-11");
    expect(document.querySelector('[data-day="2026-11-30"]')).not.toBeNull();
  });

  it("the date button label", async () => {
    const { dateFilterLabel } = await import("@/features/admin/orders/order-date-picker");
    const t = (k: string) => k;
    expect(dateFilterLabel({ kind: "today" }, TODAY, t)).toBe("admin.orders.today");
    expect(dateFilterLabel({ kind: "range", from: "2026-12-01", to: TODAY }, TODAY, t)).toBe("admin.orders.date.thisMonth");
    expect(dateFilterLabel({ kind: "range", from: "2026-12-10", to: "" }, TODAY, t)).toBe("10/12");
    expect(dateFilterLabel({ kind: "range", from: "2026-12-14", to: "2026-12-10" }, TODAY, t)).toBe("10/12–14/12");
  });
});

describe("filter bar", () => {
  const counts = { all: 6, dine_in: 2, pickup: 3, delivery: 1 };

  async function renderBar(overrides: Partial<Parameters<typeof import("@/features/admin/orders/orders-filter-bar").OrdersFilterBar>[0]> = {}) {
    const { OrdersFilterBar, DEFAULT_ORDER_FILTERS } = await import("@/features/admin/orders/orders-filter-bar");
    const props = {
      filters: DEFAULT_ORDER_FILTERS,
      onChange: vi.fn(),
      searchInput: "",
      onSearchInput: vi.fn(),
      typeFilter: "all" as const,
      onTypeFilter: vi.fn(),
      kindCounts: counts,
      loading: false,
      today: TODAY,
      ...overrides,
    };
    render(<OrdersFilterBar {...props} />);
    return props;
  }

  it("chips show the count in a circle; no 'Clear all' and no active dot at the defaults", async () => {
    const props = await renderBar();
    const chip = document.querySelector('[data-orders-kind="pickup"]')!;
    expect(chip.textContent).toContain("admin.orders.kind.pickup");
    expect(chip.querySelector("span.rounded-full")?.textContent).toBe("3");
    expect(document.querySelector("[data-orders-clear-all]")).toBeNull();
    expect(document.querySelector("[data-filter-active-dot]")).toBeNull();
    fireEvent.click(chip);
    expect(props.onTypeFilter).toHaveBeenCalledWith("pickup");
  });

  it("an active filter is marked and 'Clear all' resets everything", async () => {
    const props = await renderBar({
      filters: { date: { kind: "yesterday" }, status: "all", payment: "online", enteredBy: "all" },
      typeFilter: "dine_in",
      searchInput: "104",
    });
    expect(document.querySelectorAll("[data-filter-active-dot]").length).toBe(2); // date + payment
    fireEvent.click(document.querySelector("[data-orders-clear-all]")!);
    expect(props.onChange).toHaveBeenCalledWith({ date: { kind: "today" }, status: "all", payment: "all", enteredBy: "all" });
    expect(props.onTypeFilter).toHaveBeenCalledWith("all");
    expect(props.onSearchInput).toHaveBeenCalledWith("");
    // Phone: the Filters button shows how many are on.
    expect(document.querySelector("[data-orders-filters-open]")?.textContent).toContain("2");
  });

  it("payment icons: cash, card, on the site", async () => {
    const { paymentIcon } = await import("@/features/admin/orders/orders-filter-bar");
    expect(paymentIcon("counterCash")).toBe(paymentIcon("waiterCash"));
    expect(paymentIcon("counterCard")).toBe(paymentIcon("courierCard"));
    expect(paymentIcon("online")).not.toBe(paymentIcon("counterCard"));
    expect(paymentIcon("online")).not.toBe(paymentIcon("counterCash"));
  });
});

describe("source checks", () => {
  const read = (p: string) => readFileSync(resolve(__dirname, "..", p), "utf8");

  it("payment list: three groups with headings (general / paid by method / status)", () => {
    const bar = read("src/features/admin/orders/orders-filter-bar.tsx");
    for (const key of ["admin.orders.payGroup.general", "admin.orders.payGroup.byMethod", "admin.orders.payGroup.state"]) expect(bar).toContain(key);
    expect(bar).toContain("<SelectLabel>");
    expect(bar).toContain("<Drawer"); // phone: bottom sheet
    expect(bar).toContain("data-orders-filters-apply");
  });

  it("shared Select: fits the room on screen, scrolls inside, RTL-aware check mark", () => {
    const select = read("src/components/ui/select.tsx");
    expect(select).toContain("var(--radix-select-content-available-height)");
    expect(select).toContain("collisionPadding");
    expect(select).toContain("absolute start-2");
    expect(select).not.toContain("absolute left-2");
    expect(select).toContain("SelectLabel");
  });

  it("every new text is in Hebrew, Arabic and English", () => {
    const tr = read("src/data/admin-translations.ts");
    for (const key of [
      "admin.orders.filters.button",
      "admin.orders.filters.title",
      "admin.orders.filters.apply",
      "admin.orders.filters.clearAll",
      "admin.orders.filters.clearSearch",
      "admin.orders.filters.remove",
      "admin.orders.payGroup.general",
      "admin.orders.payGroup.byMethod",
      "admin.orders.payGroup.state",
      "admin.orders.date.thisMonth",
      "admin.orders.date.prevMonth",
      "admin.orders.date.nextMonth",
      "admin.orders.date.calendarHint",
      "admin.orders.date.close",
    ]) {
      expect(tr.split(`"${key}":`).length - 1, key).toBe(3);
    }
  });
});
