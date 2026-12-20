import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import type { Order } from "@/types";

/**
 * fix/unfinished-card-orders-page: a site card order never paid is on no regular screen — not the
 * side menu, Orders (any tab), the dashboard, counts / revenue, the staff / waiter / courier screens,
 * the kitchen or the printer. Only Admin → Reports → "Unfinished payment attempts" (system Admin):
 * paid at the counter (cash / card, a second tap confirms) or cancel. "Prepare anyway" is gone; the
 * servers refuse to move one on without a payment. Paid (HYP or at the counter) → an ordinary order.
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED[locale][key] ?? ADMIN_TRANSLATIONS[locale][key] ?? fallback ?? key;
  return { useT: () => t, useOptionalT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});

// No Firebase in tests: the live list, the dashboard's orders and the writes are stand-ins.
let attempts: Order[] = [];
let allOrders: Order[] = [];
const markOrderCounterPaid = vi.fn(async () => ({ success: true }));
const updateOrderStatus = vi.fn(async () => ({ success: true }));
const clientAdminFetch = vi.fn(async () => ({ ok: true }));
vi.mock("@/hooks/useUnfinishedSitePayments", () => ({ useUnfinishedSitePayments: () => ({ orders: attempts, loading: false, error: null }) }));
vi.mock("@/hooks/useOrders", () => ({ useOrders: () => ({ orders: allOrders, loading: false }) }));
vi.mock("@/services/orderService", () => ({
  markOrderCounterPaid: (...args: unknown[]) => markOrderCounterPaid(...(args as [])),
  subscribeToPaymentFacts: () => () => undefined,
  subscribeToOrdersPaidSince: () => () => undefined,
}));
vi.mock("@/services", () => ({ updateOrderStatus: (...args: unknown[]) => updateOrderStatus(...(args as [])) }));
vi.mock("@/lib/auth/client-admin-fetch", () => ({ clientAdminFetch: (...args: unknown[]) => clientAdminFetch(...(args as [])) }));
vi.mock("@/features/admin/orders/order-names", () => ({
  OrderNamesProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useOrderNames: () => ({ product: (i: { productName: string }) => i.productName, group: () => "", option: () => "", bundle: () => "" }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/admin", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/useProducts", () => ({
  useProducts: () => ({ products: [], loading: false }),
  useAllCategories: () => ({ categories: [], loading: false }),
}));
vi.mock("@/hooks/useCustomers", () => ({ useCustomers: () => ({ customers: [], loading: false }) }));
vi.mock("@/hooks/useAdminPath", () => ({
  useAdminPath: () => (segment: string) => `/admin/${segment}`,
  useAdminSurface: () => "dev",
}));
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ user: { role: "Admin", email: "manager@x" }, loading: false }) }));
vi.mock("@/features/admin/qr-links-admin", () => ({ QrLinksGrid: () => <div /> }));
vi.mock("@/features/admin/finance-dashboard-widget", () => ({ FinanceDashboardWidget: () => <div /> }));
vi.mock("@/features/admin/breakeven/breakeven-widget", () => ({ BreakEvenDashboardWidget: () => <div /> }));
vi.mock("@/features/admin/reports/dashboard-reports-widget", () => ({ DashboardReportsWidget: () => <div /> }));
vi.mock("recharts", async () => {
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { AreaChart: Box, Area: Box, XAxis: Box, YAxis: Box, Tooltip: Box, ResponsiveContainer: Box, BarChart: Box, Bar: Box };
});

const { isUnfinishedSitePayment, withoutUnfinishedSitePayments } = await import("@/lib/orders/payment-state");
const { computeOrderDashboard } = await import("@/lib/orders/dashboard");
const { dashboardSales, salesByDay } = await import("@/lib/orders/sales-summary");
const { decidePickup, staffWorkOrders, toStaffOrder } = await import("@/lib/staff/today-orders");
const { decideServed } = await import("@/lib/waiter/tables");
const { decideCourierAction } = await import("@/lib/couriers/deliveries");
const { ADMIN_NAV_GROUPS } = await import("@/features/admin/admin-nav-config");
const { buildSearchItems } = await import("@/features/admin/search/search-items");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const { UnfinishedPayments, CANCELLED_SHOWN } = await import("@/features/admin/reports/unfinished-payments");
const { AdminDashboard } = await import("@/features/admin/admin-dashboard");

const NOW = new Date("2026-12-17T12:00:00+02:00");

function order(partial: Partial<Order> & { id: string }): Order {
  return {
    orderNumber: `MC-2026-${partial.id.toUpperCase()}`,
    customerId: "c",
    customerName: "דנה",
    customerPhone: "0501234567",
    items: [{ productId: "p1", productName: "קפה", quantity: 1, price: 45 }],
    total: 45,
    status: "pending",
    paymentStatus: "pending",
    orderType: "pickup",
    createdAt: "2026-12-17T11:00:00+02:00",
    ...partial,
  } as Order;
}

// The customer chose card on the site and did not finish paying.
const unfinished = order({ id: "site1", paymentMethod: "card", paymentProvider: "HYP" });
const failed = order({ id: "site2", total: 30, paymentMethod: "card", paymentProvider: "HYP", paymentStatus: "failed" });
const cancelledAttempt = order({ id: "site9", total: 60, paymentMethod: "card", paymentProvider: "HYP", status: "cancelled" });
// Ordinary orders: cash to collect at pickup.
const cash = order({ id: "cash1", total: 20, paymentMethod: "cash" });

beforeEach(() => {
  locale = "he";
  attempts = [];
  allOrders = [];
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe("the rule", () => {
  it("site card, never paid (pending / failed), any status; paid → ordinary", () => {
    expect(isUnfinishedSitePayment(unfinished)).toBe(true);
    expect(isUnfinishedSitePayment(failed)).toBe(true);
    expect(isUnfinishedSitePayment({ ...unfinished, status: "preparing" })).toBe(true);
    expect(isUnfinishedSitePayment(cancelledAttempt)).toBe(true);
    expect(isUnfinishedSitePayment({ ...unfinished, paymentStatus: "paid" })).toBe(false);
    expect(isUnfinishedSitePayment(cash)).toBe(false);
  });

  it("a verified payment record counts as paid even if the order still says pending", () => {
    const fact = { orderId: "site1", status: "paid", amount: 45, paidAt: "2026-12-17T11:01:00+02:00", provider: "HYP" };
    expect(withoutUnfinishedSitePayments([unfinished, failed, cash], [fact]).map((o) => o.id)).toEqual(["site1", "cash1"]);
    expect(dashboardSales([unfinished, cash], [fact], NOW).ordersToday).toBe(2);
  });
});

describe("left out of every regular screen and number", () => {
  it("dashboard numbers: not in 'not paid', 'orders today' or the chart", () => {
    const sales = dashboardSales([unfinished, failed, cancelledAttempt, cash], [], NOW);
    expect(sales.unpaidToday).toEqual({ amount: 20, count: 1 });
    expect(sales.ordersToday).toBe(1);
    expect(Object.keys(sales)).not.toContain("unfinishedCard");
    expect(salesByDay([unfinished, cash], [], NOW)[6]).toMatchObject({ day: "2026-12-17", orders: 1 });
  });

  it("orders page cards: not in the stages nor in 'awaiting payment'", () => {
    const stats = computeOrderDashboard([unfinished, failed, { ...unfinished, id: "x", status: "preparing" }, cash], NOW, { bounds: null, payments: [] });
    expect(stats.received).toBe(1);
    expect(stats.preparing).toBe(0);
    expect(stats.pendingCount).toBe(1);
    expect(stats.pendingCard).toEqual({ amount: 0, count: 0 });
  });

  it("staff screen: never shown; once paid it shows", () => {
    const list = [unfinished, cash].map((o) => toStaffOrder(o as never)!);
    expect(staffWorkOrders(list).map((o) => o.id)).toEqual(["cash1"]);
    expect(staffWorkOrders([toStaffOrder({ ...unfinished, paymentStatus: "paid" } as never)!])).toHaveLength(1);
  });

  it("no link and no count in the side menu; the separate page is gone", () => {
    const segments = ADMIN_NAV_GROUPS.flatMap((g) => g.items.map((i) => i.segment as string));
    expect(segments).not.toContain("unfinished-orders");
    expect(existsSync("src/app/admin/unfinished-orders/page.tsx")).toBe(false);
    expect(readFileSync("src/features/admin/admin-sidebar.tsx", "utf8")).not.toContain("data-nav-count");
  });

  it("not found by the admin search", () => {
    const t = (k: string) => k;
    const data = { products: [], categories: [], customers: [], members: [], ingredients: [], loading: false } as never;
    const ids = buildSearchItems(data, [unfinished, cancelledAttempt, cash], "Admin", "he", t)
      .filter((i) => i.group === "orders")
      .map((i) => i.id);
    expect(ids).toEqual(["cash1"]);
  });

  it("dashboard screen: no red line, not in recent orders", () => {
    allOrders = [unfinished, cash];
    render(<AdminDashboard />);
    expect(document.querySelector("[data-unfinished-line]")).toBeNull();
    expect(document.querySelector("[data-recent-order='site1']")).toBeNull();
    expect(document.querySelector("[data-recent-order='cash1']")).not.toBeNull();
  });
});

describe("'prepare anyway' is gone; the servers refuse to move one on without payment", () => {
  it("staff: ready / picked up only with a counter payment", () => {
    expect(decidePickup(unfinished as never, "ready", "רנא")).toMatchObject({ ok: false, code: "UNPAID_SITE_CARD" });
    expect(decidePickup({ ...unfinished, status: "ready" } as never, "picked_up", "רנא", "none")).toMatchObject({ ok: false, code: "UNPAID_SITE_CARD" });
    expect(decidePickup(unfinished as never, "ready", "רנא", "cash")).toMatchObject({ ok: true });
  });

  it("waiter: not served before it is paid", () => {
    const table = { ...unfinished, orderType: "dine_in" };
    expect(decideServed(table as never, "רנא")).toMatchObject({ ok: false, code: "UNPAID_SITE_CARD" });
    expect(decideServed({ ...table, paymentStatus: "paid" } as never, "רנא")).toMatchObject({ ok: true });
  });

  it("courier: no leaving with it, no delivering it", () => {
    const delivery = { ...unfinished, orderType: "delivery" };
    expect(decideCourierAction(delivery as never, "out", null, "סאמר")).toMatchObject({ ok: false, code: "UNPAID_SITE_CARD" });
    expect(decideCourierAction(delivery as never, "delivered", "cash", "סאמר")).toMatchObject({ ok: false, code: "UNPAID_SITE_CARD" });
    expect(decideCourierAction({ ...delivery, paymentStatus: "paid" } as never, "out", null, "סאמר")).toMatchObject({ ok: true });
  });

  it("admin status change refuses preparing / ready / delivered (cancel stays allowed)", () => {
    const service = readFileSync("src/services/orderService.ts", "utf8");
    expect(service).toContain('stored === "preparing" || stored === "ready" || stored === "delivered") && isUnfinishedSitePayment(current)');
    expect(service).not.toContain("markOrderPreparedUnpaid");
    expect(existsSync("src/components/orders/unpaid-card-dialog.tsx")).toBe(false);
  });
});

describe("Reports → 'Unfinished payment attempts'", () => {
  it("its own page under the reports, opened from the top of the reports page (system Admin only)", () => {
    const page = readFileSync("src/features/admin/reports/reports-admin.tsx", "utf8");
    expect(page).toContain("<UnfinishedPaymentsBanner />");
    expect(page.indexOf("<UnfinishedPaymentsBanner />")).toBeLessThan(page.indexOf("<AdminKpiCard"));
    expect(page).not.toContain("<UnfinishedPayments />");
    expect(readFileSync("src/app/admin/reports/unfinished-payments/page.tsx", "utf8")).toContain("<UnfinishedPayments />");
    const reports = ADMIN_NAV_GROUPS.flatMap((g) => g.items).find((i) => i.segment === "reports");
    expect(reports?.adminOnly).toBe(true);
  });

  it("lists when, amount, customer and items; open ones first, cancelled folded", () => {
    attempts = [unfinished, failed, cancelledAttempt];
    render(<UnfinishedPayments />);
    expect(screen.getByText(ADMIN_TRANSLATIONS.he["admin.unfinished.title"]!)).toBeTruthy();
    const card = document.querySelector("[data-unfinished-order='site1']")!;
    expect(card.textContent).toContain("#MC-2026-SITE1");
    expect(card.textContent).toContain("₪45.00");
    expect(card.textContent).toContain("דנה");
    expect(card.textContent).toContain("0501234567");
    expect(card.textContent).toContain("17/12/2026");
    expect(card.textContent).toContain("קפה");
    expect(document.querySelector("[data-unfinished-order='site2']")?.textContent).toContain("התשלום נכשל");
    // Only paid at the counter (cash / card) and cancel — no "prepare anyway".
    expect([...card.querySelectorAll("[data-unfinished-action]")].map((b) => b.getAttribute("data-unfinished-action"))).toEqual(["cash", "card", "cancel"]);
    expect(document.querySelector("[data-unfinished-order='site9']")).toBeNull();
    expect(document.querySelector("[data-unfinished-cancelled-order='site9']")).not.toBeNull();
    expect(document.querySelector("[data-unfinished-cancelled-order='site9'] [data-unfinished-action]")).toBeNull();
    expect(CANCELLED_SHOWN).toBeGreaterThan(0);
  });

  it("none open: says so", () => {
    render(<UnfinishedPayments />);
    expect(document.querySelector("[data-unfinished-empty]")?.textContent).toBe("אין ניסיונות תשלום פתוחים");
  });

  it("paid at the counter: a second tap confirms, records it, prints it", async () => {
    attempts = [unfinished];
    render(<UnfinishedPayments />);
    const cardButton = () => document.querySelector<HTMLButtonElement>("[data-unfinished-order='site1'] [data-unfinished-action='card']")!;
    fireEvent.click(cardButton());
    expect(markOrderCounterPaid).not.toHaveBeenCalled();
    expect(cardButton().textContent).toBe("ללחוץ שוב לאישור");
    await act(async () => {
      fireEvent.click(cardButton());
    });
    expect(markOrderCounterPaid).toHaveBeenCalledWith("site1", "manager@x", "card");
    expect(clientAdminFetch).toHaveBeenCalledWith("/api/admin/orders/print-new", { orderId: "site1" });
    expect(clientAdminFetch).toHaveBeenCalledWith("/api/admin/club/award-order", { orderId: "site1" });
  });

  it("cancel: asks for a reason, then cancels it", async () => {
    attempts = [unfinished];
    render(<UnfinishedPayments />);
    fireEvent.click(document.querySelector("[data-unfinished-action='cancel']")!);
    const confirm = screen.getAllByRole("button").find((b) => b.textContent?.trim() === ADMIN_TRANSLATIONS.he["admin.orders.cancel"]);
    expect(confirm).toBeTruthy();
    await act(async () => {
      fireEvent.click(confirm!);
    });
    expect(updateOrderStatus).toHaveBeenCalledWith("site1", "cancelled", expect.objectContaining({ cancelledBy: "manager@x" }));
  });

  it("every text in Hebrew, Arabic and English", () => {
    const keys = Object.keys(ADMIN_TRANSLATIONS.he).filter((k) => k.startsWith("admin.unfinished."));
    expect(keys.length).toBeGreaterThanOrEqual(12);
    for (const l of ["ar", "en"] as const) for (const key of keys) expect(ADMIN_TRANSLATIONS[l][key], `${l} ${key}`).toBeTruthy();
    attempts = [unfinished];
    for (const l of ["ar", "en"] as const) {
      locale = l;
      render(<UnfinishedPayments />);
      expect(screen.getByText(ADMIN_TRANSLATIONS[l]["admin.unfinished.title"]!)).toBeTruthy();
      cleanup();
    }
  });
});

describe("Arabic side menu", () => {
  it("'Catalog' is الكتالوج", () => {
    expect(ADMIN_TRANSLATIONS.ar["admin.nav.group.catalog"]).toBe("الكتالوج");
  });
});
