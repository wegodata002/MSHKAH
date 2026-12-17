import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Layers } from "lucide-react";
import type { Order } from "@/types";

/**
 * fix/admin-clickable-cards: every summary card that stands for a list opens it (a link with its
 * filters, or a filter on the same page), looks clickable (chevron, hover), and a card with nothing
 * behind it has no hover at all. The dashboard's new order, the "not paid" card, linked recent
 * orders, and the filters read from the address.
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED[locale][key] ?? ADMIN_TRANSLATIONS[locale][key] ?? fallback ?? key;
  return { useT: () => t, useOptionalT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});

// The dashboard's data (no Firebase in tests).
let orders: Order[] = [];
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => "/admin", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/useProducts", () => ({
  useProducts: () => ({ products: [{ id: "p1", name_he: "קפה" }], loading: false }),
  useAllCategories: () => ({ categories: [], loading: false }),
}));
vi.mock("@/hooks/useCustomers", () => ({ useCustomers: () => ({ customers: [{ id: "c1" }, { id: "c2" }], loading: false }) }));
vi.mock("@/hooks/useOrders", () => ({ useOrders: () => ({ orders, loading: false }) }));
vi.mock("@/hooks/useAdminPath", () => ({ useAdminPath: () => (segment: string) => `/admin/${segment}` }));
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ user: { role: "admin" }, loading: false }) }));
vi.mock("@/services/orderService", () => ({ subscribeToPaymentFacts: () => () => undefined }));
vi.mock("@/features/admin/qr-links-admin", () => ({ QrLinksGrid: () => <div data-section="qr" /> }));
vi.mock("@/features/admin/finance-dashboard-widget", () => ({ FinanceDashboardWidget: () => <div data-section="finance" /> }));
vi.mock("@/features/admin/breakeven/breakeven-widget", () => ({ BreakEvenDashboardWidget: () => <div data-section="breakeven" /> }));
vi.mock("@/features/admin/reports/dashboard-reports-widget", () => ({ DashboardReportsWidget: () => <div data-section="reports" /> }));
vi.mock("recharts", async () => {
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { AreaChart: Box, Area: Box, XAxis: Box, YAxis: Box, Tooltip: Box, ResponsiveContainer: Box, BarChart: Box, Bar: Box };
});

const { ordersQuery, readOrdersLink } = await import("@/lib/orders/orders-link");
const { matchesPaymentFilter, ORDER_PAYMENT_FILTERS } = await import("@/lib/orders/list-filters");
const { AdminKpiCard, KpiTile } = await import("@/features/admin/components/admin-kpi-card");
const { adminKpiCard, adminKpiCardClickable, adminFilterChip } = await import("@/features/admin/components/admin-styles");
const { AdminDashboard } = await import("@/features/admin/admin-dashboard");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");

beforeEach(() => {
  locale = "he";
  push.mockReset();
});
afterEach(() => cleanup());

function order(partial: Partial<Order> & { id: string }): Order {
  return {
    orderNumber: `MC-2026-${partial.id.toUpperCase()}`,
    customerId: "c",
    customerName: "דנה",
    items: [{ productId: "p1", productName: "קפה", quantity: 1, price: partial.total ?? 19 }],
    total: 19,
    status: "received",
    paymentStatus: "pending",
    createdAt: new Date().toISOString(),
    ...partial,
  } as Order;
}

describe("links into Admin → Orders", () => {
  it("writes only what it sets", () => {
    expect(ordersQuery({ tab: "active" })).toBe("?tab=active");
    expect(ordersQuery({ tab: "all", payment: "paid", date: "today" })).toBe("?tab=all&payment=paid&date=today");
    expect(ordersQuery({ tab: "all", payment: "unpaid", date: "month" })).toBe("?tab=all&payment=unpaid&date=month");
    expect(ordersQuery({ status: "all", payment: "all", type: "all" })).toBe("");
    // A chart day, and a range.
    expect(ordersQuery({ tab: "all", date: { from: "2026-12-14" } })).toBe("?tab=all&from=2026-12-14");
    expect(ordersQuery({ date: { from: "2026-12-01", to: "2026-12-16" } })).toBe("?from=2026-12-01&to=2026-12-16");
    expect(ordersQuery({ date: { from: "2026-12-16", to: "2026-12-16" } })).toBe("?from=2026-12-16");
  });

  it("reads them back; unknown values are ignored", () => {
    const today = "2026-12-16";
    expect(readOrdersLink({ tab: "all", payment: "unpaidCard", date: "today", status: "ready", type: "pickup" }, today)).toEqual({
      tab: "all",
      payment: "unpaidCard",
      date: { kind: "today" },
      status: "ready",
      type: "pickup",
    });
    expect(readOrdersLink({ date: "month" }, today).date).toEqual({ kind: "range", from: "2026-12-01", to: "2026-12-16" });
    expect(readOrdersLink({ date: "month" }, "2026-12-01").date).toEqual({ kind: "range", from: "2026-12-01", to: "" });
    expect(readOrdersLink({ from: "2026-12-14" }, today).date).toEqual({ kind: "range", from: "2026-12-14", to: "" });
    expect(readOrdersLink({ from: "2026-12-10", to: "2026-12-12" }, today).date).toEqual({ kind: "range", from: "2026-12-10", to: "2026-12-12" });
    expect(readOrdersLink({ tab: "x", payment: "free", date: "someday", status: "lost", type: "boat", from: "club" }, today)).toEqual({});
  });

  it("every dashboard link round-trips", () => {
    for (const link of [
      { tab: "active" as const, date: "all" as const },
      { tab: "all" as const, payment: "paid" as const, date: "today" as const },
      { tab: "all" as const, payment: "unpaid" as const, date: "today" as const },
      { tab: "all" as const, date: "today" as const },
    ]) {
      const values = Object.fromEntries(new URLSearchParams(ordersQuery(link).slice(1)));
      const back = readOrdersLink(values, "2026-12-16");
      expect(back.tab).toBe(link.tab);
      if ("payment" in link) expect(back.payment).toBe(link.payment);
      expect(back.date).toEqual({ kind: link.date });
    }
  });
});

describe("'not paid' filters on the orders list", () => {
  const cash = order({ id: "cash", paymentMethod: "cash" });
  const card = order({ id: "card", paymentMethod: "card", paymentProvider: "HYP" });
  const failedCard = order({ id: "failed", paymentMethod: "card", paymentProvider: "HYP", paymentStatus: "failed" });
  const cancelled = order({ id: "cancelled", status: "cancelled", paymentMethod: "cash" });

  it("are in the filter list", () => {
    expect(ORDER_PAYMENT_FILTERS).toEqual(expect.arrayContaining(["unpaid", "unpaidCash", "unpaidCard"]));
  });

  it("all unpaid, cash to collect, card not finished; never a cancelled order or a paid one", () => {
    expect(matchesPaymentFilter("pending", "unpaid", cash)).toBe(true);
    expect(matchesPaymentFilter("pending", "unpaid", card)).toBe(true);
    expect(matchesPaymentFilter("failed", "unpaid", failedCard)).toBe(true);
    expect(matchesPaymentFilter("pending", "unpaidCash", cash)).toBe(true);
    expect(matchesPaymentFilter("pending", "unpaidCash", card)).toBe(false);
    expect(matchesPaymentFilter("pending", "unpaidCard", card)).toBe(true);
    expect(matchesPaymentFilter("failed", "unpaidCard", failedCard)).toBe(true);
    expect(matchesPaymentFilter("pending", "unpaidCard", cash)).toBe(false);
    expect(matchesPaymentFilter("pending", "unpaid", cancelled)).toBe(false);
    expect(matchesPaymentFilter("cash", "unpaid", order({ id: "paid", paymentStatus: "paid" }))).toBe(false);
    expect(matchesPaymentFilter("pending", "unpaid")).toBe(false);
  });
});

describe("a card looks clickable only when it is", () => {
  it("a plain card has no hover and no chevron", () => {
    expect(adminKpiCard).not.toMatch(/hover:/);
    expect(adminKpiCardClickable).toMatch(/hover:-translate-y/);
    expect(adminKpiCardClickable).toMatch(/cursor-pointer/);
    const { container } = render(<AdminKpiCard label="Info" value={3} icon={Layers} />);
    const card = container.querySelector("[data-clickable]")!;
    expect(card.tagName).toBe("DIV");
    expect(card.getAttribute("data-clickable")).toBe("no");
    expect(card.className).not.toMatch(/hover:/);
    expect(container.querySelector("[data-kpi-chevron]")).toBeNull();
  });

  it("with href: a link, with the chevron", () => {
    const { container } = render(<AdminKpiCard label="Go" value={3} icon={Layers} href="/admin/orders?tab=active" />);
    const link = container.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/admin/orders?tab=active");
    expect(link.getAttribute("data-clickable")).toBe("yes");
    expect(container.querySelector("[data-kpi-chevron]")).not.toBeNull();
    // The chevron points forward: flipped in Hebrew / Arabic.
    expect(container.querySelector("[data-kpi-chevron]")!.getAttribute("class")).toMatch(/rtl:-scale-x-100/);
  });

  it("with onClick: a button that shows when its filter is on", () => {
    const onClick = vi.fn();
    const { rerender } = render(<AdminKpiCard label="Filter" value={3} icon={Layers} onClick={onClick} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByRole("button").getAttribute("aria-pressed")).toBeNull();
    rerender(<AdminKpiCard label="Filter" value={3} icon={Layers} onClick={onClick} active />);
    expect(screen.getByRole("button").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button").getAttribute("data-active")).toBe("yes");
  });

  it("small tiles inside a panel follow the same rule", () => {
    const { container } = render(
      <div>
        <KpiTile label="a" value={1} data-tile="plain" />
        <KpiTile label="b" value={2} href="/x" data-tile="link" />
      </div>
    );
    const plain = container.querySelector('[data-tile="plain"]')!;
    const link = container.querySelector('[data-tile="link"]')!;
    expect(plain.getAttribute("data-clickable")).toBe("no");
    expect(plain.className).not.toMatch(/hover:/);
    expect(link.tagName).toBe("A");
    expect(link.querySelector("[data-kpi-chevron]")).not.toBeNull();
  });

  it("filter chips: one on/off look, dark too", () => {
    expect(adminFilterChip(true)).toMatch(/bg-turquoise/);
    expect(adminFilterChip(false)).toMatch(/hover:border-turquoise/);
    expect(adminFilterChip(false)).toMatch(/dark:bg-white\/5/);
  });
});

describe("the dashboard", () => {
  it("cards in the new order, each opening its list", () => {
    orders = [];
    const { container } = render(<AdminDashboard />);
    const cards = [...container.querySelectorAll("[data-kpi]")];
    expect(cards.map((c) => c.getAttribute("data-kpi"))).toEqual([
      "active",
      "today-paid",
      "unpaid",
      "orders-today",
      "month-paid",
      "customers",
      "products",
    ]);
    const href = (key: string) => container.querySelector(`[data-kpi="${key}"]`)!.getAttribute("href");
    expect(href("active")).toBe("/admin/orders?tab=active&date=all");
    expect(href("today-paid")).toBe("/admin/orders?tab=all&payment=paid&date=today");
    expect(href("unpaid")).toBe("/admin/orders?tab=all&payment=unpaid&date=today");
    expect(href("orders-today")).toBe("/admin/orders?tab=all&date=today");
    expect(href("month-paid")).toBe("/admin/orders?tab=all&payment=paid&date=month");
    expect(href("customers")).toBe("/admin/customers");
    expect(href("products")).toBe("/admin/products");
    for (const card of cards) expect(card.getAttribute("data-clickable")).toBe("yes");
  });

  it("'not paid': today big, this month under it", () => {
    // A site card order counts here once it is work (prepared anyway); unfinished ones are apart (own page).
    orders = [order({ id: "a", total: 19, paymentMethod: "card", paymentProvider: "HYP", preparedUnpaid: true }), order({ id: "b", total: 96, paymentMethod: "cash" })];
    const { container } = render(<AdminDashboard />);
    const card = container.querySelector('[data-kpi="unpaid"]')!;
    expect(card.textContent).toContain("115");
    expect(card.querySelector("[data-kpi-hint]")!.textContent).toBe("2 הזמנות היום");
    expect(card.querySelector("[data-kpi-month]")!.textContent).toMatch(/^החודש: .*115.* · 2$/);
  });

  it("sections: cards, recent orders, break-even, purchases, reports, charts, QR last", () => {
    orders = [];
    const { container } = render(<AdminDashboard />);
    const html = container.innerHTML;
    const at = (needle: string) => html.indexOf(needle);
    expect(at('data-kpi="products"')).toBeLessThan(at(ADMIN_TRANSLATIONS.he["admin.dashboard.recentOrders"]));
    expect(at(ADMIN_TRANSLATIONS.he["admin.dashboard.recentOrders"])).toBeLessThan(at('data-section="breakeven"'));
    expect(at('data-section="breakeven"')).toBeLessThan(at('data-section="finance"'));
    expect(at('data-section="finance"')).toBeLessThan(at('data-section="reports"'));
    expect(at('data-section="reports"')).toBeLessThan(at(ADMIN_TRANSLATIONS.he["admin.dashboard.salesChart"]));
    expect(at(ADMIN_TRANSLATIONS.he["admin.dashboard.salesChart"])).toBeLessThan(at('data-section="qr"'));
  });

  it("recent orders: 8 rows, each a link to its order, 'not paid' marked", () => {
    orders = Array.from({ length: 10 }, (_, i) =>
      order({ id: `o${i}`, paymentStatus: i % 2 === 0 ? "paid" : "pending", paymentMethod: "cash" })
    );
    const { container } = render(<AdminDashboard />);
    const rows = [...container.querySelectorAll("[data-recent-order]")];
    expect(rows).toHaveLength(8);
    expect(rows[0]!.getAttribute("href")).toBe("/admin/orders?order=o0");
    expect(within(rows[0] as HTMLElement).queryByText("לא שולם")).toBeNull();
    expect(rows[1]!.querySelector("[data-unpaid-badge]")!.textContent).toBe("לא שולם");
  });
});

describe("texts in three languages", () => {
  const KEYS = [
    "admin.orders.tab.all",
    "admin.orders.payFilter.unpaid",
    "admin.orders.payFilter.unpaidCash",
    "admin.orders.payFilter.unpaidCard",
    "admin.orders.revenue.pendingCash",
    "admin.orders.revenue.pendingCard",
    "admin.dashboard.unpaidCard",
    "admin.dashboard.unpaidTodayCount",
    "admin.dashboard.unpaidMonthLine",
    "admin.dashboard.notPaidBadge",
    "admin.dashboard.chartDayHint",
    "admin.finance.dashNet",
    "admin.catProducts.openInProducts",
  ];

  it("every new text exists in he / ar / en with the same placeholders", () => {
    for (const key of KEYS) {
      const he = ADMIN_TRANSLATIONS.he[key];
      const ar = ADMIN_TRANSLATIONS.ar[key];
      const en = ADMIN_TRANSLATIONS.en[key];
      expect(he, key).toBeTruthy();
      expect(ar, key).toBeTruthy();
      expect(en, key).toBeTruthy();
      const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
      expect(holes(ar), key).toBe(holes(he));
      expect(holes(en), key).toBe(holes(he));
    }
  });

  it("the purchases card no longer repeats its own title on the first tile", () => {
    expect(ADMIN_TRANSLATIONS.he["admin.finance.dashNet"]).not.toBe(ADMIN_TRANSLATIONS.he["admin.finance.dashTitle"]);
  });

  it("the dashboard in Arabic and English", () => {
    orders = [order({ id: "x", paymentMethod: "cash" })];
    for (const next of ["ar", "en"] as const) {
      locale = next;
      const { container, unmount } = render(<AdminDashboard />);
      expect(container.querySelector('[data-kpi="unpaid"]')!.textContent).toContain(ADMIN_TRANSLATIONS[next]["admin.dashboard.unpaidCard"]);
      expect(container.querySelector("[data-unpaid-badge]")!.textContent).toBe(ADMIN_TRANSLATIONS[next]["admin.dashboard.notPaidBadge"]);
      unmount();
    }
  });
});
