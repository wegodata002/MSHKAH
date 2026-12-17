import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@/types";

/**
 * fix/unfinished-card-orders-page: a site card order the customer did not finish paying lives only on
 * Admin → "Unfinished orders" (its own link under Sales, with a count). Not in Orders (any tab), the
 * counts / cards, the staff screen or the waiter tables; the dashboard shows one red line to it. On the
 * page: paid at the counter (cash / card), prepare anyway (logged) or cancel (→ History).
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED[locale][key] ?? ADMIN_TRANSLATIONS[locale][key] ?? fallback ?? key;
  return { useT: () => t, useOptionalT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});

// No Firebase in tests: the page's live list, the dashboard's orders and the writes are stand-ins.
let awaiting: Order[] = [];
let allOrders: Order[] = [];
const markOrderCounterPaid = vi.fn(async () => ({ success: true }));
const markOrderPreparedUnpaid = vi.fn(async () => ({ success: true }));
const updateOrderStatus = vi.fn(async () => ({ success: true }));
const clientAdminFetch = vi.fn(async () => ({ ok: true }));
vi.mock("@/hooks/useAwaitingSitePayment", () => ({ useAwaitingSitePayment: () => ({ orders: awaiting, loading: false, error: null }) }));
vi.mock("@/hooks/useOrders", () => ({ useOrders: () => ({ orders: allOrders, loading: false }) }));
vi.mock("@/services/orderService", () => ({
  markOrderCounterPaid: (...args: unknown[]) => markOrderCounterPaid(...(args as [])),
  markOrderPreparedUnpaid: (...args: unknown[]) => markOrderPreparedUnpaid(...(args as [])),
  subscribeToPaymentFacts: () => () => undefined,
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

const { isAwaitingSitePayment } = await import("@/lib/orders/payment-state");
const { computeOrderDashboard } = await import("@/lib/orders/dashboard");
const { dashboardSales, salesByDay } = await import("@/lib/orders/sales-summary");
const { staffWorkOrders, toStaffOrder } = await import("@/lib/staff/today-orders");
const { ADMIN_NAV_GROUPS, getAdminPageTitleKey } = await import("@/features/admin/admin-nav-config");
const { adminPath } = await import("@/lib/domains/host-routing");
const { buildSearchItems } = await import("@/features/admin/search/search-items");
const { RECEIVED_STORED_VALUES } = await import("@/lib/orders/status");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const { UnfinishedOrders } = await import("@/features/admin/unfinished-orders");
const { AdminSidebar } = await import("@/features/admin/admin-sidebar");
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
// Real work still to collect: cash at pickup, and a card order prepared anyway.
const cash = order({ id: "cash1", total: 20, paymentMethod: "cash" });
const preparedAnyway = order({ id: "site3", total: 12, paymentMethod: "card", paymentProvider: "HYP", preparedUnpaid: true });

beforeEach(() => {
  locale = "he";
  awaiting = [];
  allOrders = [];
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe("one rule: which orders are unfinished", () => {
  it("received + site card + not paid (pending / failed) + not prepared anyway", () => {
    expect(isAwaitingSitePayment(unfinished)).toBe(true);
    expect(isAwaitingSitePayment(failed)).toBe(true);
    expect(isAwaitingSitePayment(preparedAnyway)).toBe(false);
    expect(isAwaitingSitePayment(cash)).toBe(false);
    expect(isAwaitingSitePayment({ ...unfinished, paymentStatus: "paid" })).toBe(false);
    // Cancelled: an ordinary cancelled order in History.
    expect(isAwaitingSitePayment({ ...unfinished, status: "cancelled" })).toBe(false);
  });

  it("the live read asks only for stored 'received' values (one `in` filter)", () => {
    expect(RECEIVED_STORED_VALUES).toContain("pending");
    expect(RECEIVED_STORED_VALUES).toContain("received");
    expect(RECEIVED_STORED_VALUES.length).toBeLessThanOrEqual(30);
  });
});

describe("left out of every count and card", () => {
  it("dashboard: 'not paid' and 'orders today' without it; counted apart", () => {
    const sales = dashboardSales([unfinished, failed, cash, preparedAnyway], [], NOW);
    expect(sales.unpaidToday).toEqual({ amount: 32, count: 2 });
    expect(sales.unpaidMonth).toEqual({ amount: 32, count: 2 });
    expect(sales.ordersToday).toBe(2);
    expect(sales.unfinishedCard).toEqual({ amount: 75, count: 2 });
  });

  it("the 7-day chart does not count it", () => {
    const days = salesByDay([unfinished, cash], [], NOW);
    expect(days[6]).toMatchObject({ day: "2026-12-17", orders: 1 });
  });

  it("orders page cards: not in the stages nor in 'awaiting payment'", () => {
    const stats = computeOrderDashboard([unfinished, failed, cash, preparedAnyway], NOW, { bounds: null, payments: [] });
    expect(stats.received).toBe(2);
    expect(stats.pendingCount).toBe(2);
    expect(stats.pendingCard).toEqual({ amount: 12, count: 1 });
    expect(stats.pendingCash).toEqual({ amount: 20, count: 1 });
  });

  it("staff screen: never shown (the server filters with the same rule)", () => {
    const list = [unfinished, cash, preparedAnyway].map((o) => toStaffOrder(o as never)!);
    expect(staffWorkOrders(list).map((o) => o.id)).toEqual(["cash1", "site3"]);
    // Paid on the site later: it shows like any order.
    expect(staffWorkOrders([toStaffOrder({ ...unfinished, paymentStatus: "paid" } as never)!])).toHaveLength(1);
  });
});

describe("its own page and link", () => {
  it("a link under Sales, right after Orders, with a live count; page title", () => {
    const sales = ADMIN_NAV_GROUPS.find((g) => g.labelKey === "admin.nav.group.sales")!;
    const index = sales.items.findIndex((i) => i.segment === "unfinished-orders");
    expect(sales.items[index - 1]?.segment).toBe("orders");
    expect(sales.items[index]).toMatchObject({ labelKey: "admin.unfinished.title", count: "awaitingSitePayment" });
    expect(sales.items[index]?.adminOnly).toBeUndefined();
    expect(adminPath("unfinished-orders", "dev")).toBe("/admin/unfinished-orders");
    expect(adminPath("unfinished-orders", "portal")).toBe("/unfinished-orders");
    expect(getAdminPageTitleKey("/admin/unfinished-orders")).toBe("admin.unfinished.title");
    expect(getAdminPageTitleKey("/admin/orders")).toBe("admin.orders.title");
  });

  it("every text in Hebrew, Arabic and English", () => {
    const keys = Object.keys(ADMIN_TRANSLATIONS.he).filter((k) => k.startsWith("admin.unfinished."));
    expect(keys.length).toBeGreaterThanOrEqual(14);
    for (const l of ["ar", "en"] as const) {
      for (const key of keys) expect(ADMIN_TRANSLATIONS[l][key], `${l} ${key}`).toBeTruthy();
    }
    expect(ADMIN_TRANSLATIONS.he["admin.unfinished.hint"]).toBe("הלקוח בחר אשראי באתר ולא השלים את התשלום. לא להכין.");
  });

  it("the admin search opens it on its page", () => {
    const t = (k: string) => k;
    const data = { products: [], categories: [], customers: [], members: [], ingredients: [], loading: false } as never;
    const items = buildSearchItems(data, [unfinished, cash], "Admin", "he", t).filter((i) => i.group === "orders");
    expect(items.find((i) => i.id === "site1")).toMatchObject({ segment: "unfinished-orders", query: { order: "site1" } });
    expect(items.find((i) => i.id === "cash1")).toMatchObject({ segment: "orders" });
  });

  it("side menu: a red count beside the link, none at 0", () => {
    awaiting = [unfinished, failed];
    render(<AdminSidebar />);
    expect(document.querySelector("[data-nav-count='unfinished-orders']")?.textContent).toBe("2");
    cleanup();
    awaiting = [];
    render(<AdminSidebar />);
    expect(document.querySelector("[data-nav-count]")).toBeNull();
  });
});

describe("the page", () => {
  it("explains, lists the order with time, total and customer", () => {
    awaiting = [unfinished, failed];
    render(<UnfinishedOrders />);
    expect(screen.getByText("הלקוח בחר אשראי באתר ולא השלים את התשלום. לא להכין.")).toBeTruthy();
    expect(document.querySelector("[data-unfinished-list]")?.getAttribute("data-unfinished-list")).toBe("2");
    const card = document.querySelector("[data-unfinished-order='site1']")!;
    expect(card.textContent).toContain("#MC-2026-SITE1");
    expect(card.textContent).toContain("₪45.00");
    expect(card.textContent).toContain("דנה");
    expect(card.textContent).toContain("0501234567");
    expect(card.textContent).toContain("17/12/2026");
    // A failed payment says so.
    expect(document.querySelector("[data-unfinished-order='site2']")?.textContent).toContain("התשלום נכשל");
  });

  it("empty: says there are none", () => {
    render(<UnfinishedOrders />);
    expect(document.querySelector("[data-unfinished-empty]")?.textContent).toBe("אין הזמנות שלא הושלמו");
  });

  it("paid at the counter: a second tap confirms, records it, prints it", async () => {
    awaiting = [unfinished];
    render(<UnfinishedOrders />);
    const cashButton = () => document.querySelector<HTMLButtonElement>("[data-unfinished-order='site1'] [data-unfinished-action='cash']")!;
    fireEvent.click(cashButton());
    expect(markOrderCounterPaid).not.toHaveBeenCalled();
    expect(cashButton().textContent).toBe("ללחוץ שוב לאישור");
    await act(async () => {
      fireEvent.click(cashButton());
    });
    expect(markOrderCounterPaid).toHaveBeenCalledWith("site1", "manager@x", "cash");
    expect(clientAdminFetch).toHaveBeenCalledWith("/api/admin/orders/print-new", { orderId: "site1" });
    expect(clientAdminFetch).toHaveBeenCalledWith("/api/admin/club/award-order", { orderId: "site1" });
  });

  it("prepare anyway: logged (who), printed, no payment", async () => {
    awaiting = [unfinished];
    render(<UnfinishedOrders />);
    const prepare = () => document.querySelector<HTMLButtonElement>("[data-unfinished-action='prepare']")!;
    fireEvent.click(prepare());
    await act(async () => {
      fireEvent.click(prepare());
    });
    expect(markOrderPreparedUnpaid).toHaveBeenCalledWith(unfinished, "manager@x");
    expect(markOrderCounterPaid).not.toHaveBeenCalled();
    expect(clientAdminFetch).toHaveBeenCalledWith("/api/admin/orders/print-new", { orderId: "site1" });
  });

  it("cancel: asks for a reason, then the order is cancelled (→ History)", async () => {
    awaiting = [unfinished];
    render(<UnfinishedOrders />);
    fireEvent.click(document.querySelector("[data-unfinished-action='cancel']")!);
    const confirm = screen.getAllByRole("button").find((b) => b.textContent?.trim() === ADMIN_TRANSLATIONS.he["admin.orders.cancel"]);
    expect(confirm).toBeTruthy();
    await act(async () => {
      fireEvent.click(confirm!);
    });
    expect(updateOrderStatus).toHaveBeenCalledWith("site1", "cancelled", expect.objectContaining({ cancelledBy: "manager@x" }));
  });

  it("Arabic and English", () => {
    awaiting = [unfinished];
    for (const l of ["ar", "en"] as const) {
      locale = l;
      render(<UnfinishedOrders />);
      expect(screen.getByText(ADMIN_TRANSLATIONS[l]["admin.unfinished.hint"]!)).toBeTruthy();
      cleanup();
    }
  });
});

describe("dashboard", () => {
  it("one red line to the page; not in recent orders nor in 'not paid'", () => {
    allOrders = [unfinished, cash];
    render(<AdminDashboard />);
    const line = document.querySelector("[data-unfinished-line]")!;
    expect(line.getAttribute("href")).toBe("/admin/unfinished-orders");
    expect(line.textContent).toContain("אשראי שלא הושלם: 1");
    expect(document.querySelector("[data-recent-order='site1']")).toBeNull();
    expect(document.querySelector("[data-recent-order='cash1']")).not.toBeNull();
  });

  it("no line when there are none", () => {
    allOrders = [cash];
    render(<AdminDashboard />);
    expect(document.querySelector("[data-unfinished-line]")).toBeNull();
  });
});
