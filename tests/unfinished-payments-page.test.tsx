import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@/types";

/**
 * fix/unfinished-payments-easy: the unfinished payment attempts on their own page under the reports —
 * opened from the dashboard and the top of the reports — with search, dates, "paid in another order"
 * and a bulk cancel (a list and a confirm first; the server checks each again and logs it).
 */

let locale: "he" | "ar" | "en" = "he";
let role = "Admin";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string) => ADMIN_TRANSLATIONS[locale][key] ?? UI_TRANSLATIONS_SEED[locale][key] ?? key;
  return { useT: () => t, useOptionalT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});
let attempts: Order[] = [];
let paidSince: Order[] = [];
let facts: { orderId: string; status: string }[] = [];
const sinceAsked: string[] = [];
vi.mock("@/hooks/useUnfinishedSitePayments", () => ({ useUnfinishedSitePayments: () => ({ orders: attempts, loading: false, error: null }) }));
vi.mock("@/services/orderService", () => ({
  markOrderCounterPaid: vi.fn(),
  subscribeToPaymentFacts: (on: (p: unknown) => void) => (on(facts), () => undefined),
  subscribeToOrdersPaidSince: (since: string, on: (o: Order[]) => void) => (sinceAsked.push(since), on(paidSince), () => undefined),
}));
vi.mock("@/services", () => ({ updateOrderStatus: vi.fn() }));
const adminFetch = vi.fn();
vi.mock("@/lib/auth/client-admin-fetch", () => ({ clientAdminFetch: (...args: unknown[]) => adminFetch(...args) }));
vi.mock("@/features/admin/orders/order-names", () => ({
  useOrderNames: () => ({ product: (i: { productName: string }) => i.productName, group: () => "", option: () => "", bundle: () => "" }),
}));
vi.mock("@/hooks/useAdminPath", () => ({ useAdminPath: () => (segment: string) => `/admin/${segment}` }));
vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ user: { role, email: "manager@x" }, loading: false }) }));
const authFetch = vi.fn(async () => ({ json: async () => ({ exceptions: [], kpis: {} }) }));
vi.mock("@/lib/auth/auth-fetch", () => ({ useAuthFetch: () => authFetch }));
const release = vi.fn(async () => undefined);
vi.mock("@/lib/loyalty/admin/cancelled-order", () => ({ releaseCancelledOrderBenefits: (...args: unknown[]) => release(...(args as [])) }));

const lib = await import("@/lib/orders/unfinished-payments");
const { UnfinishedPayments, CANCELLED_SHOWN } = await import("@/features/admin/reports/unfinished-payments");
const { DashboardReportsWidget } = await import("@/features/admin/reports/dashboard-reports-widget");
const { UnfinishedPaymentsBanner } = await import("@/features/admin/reports/unfinished-payments-tile");
const { cancelUnfinishedAttempts } = await import("@/lib/orders/admin/cancel-unfinished");
const { ADMIN_NAV_GROUPS, getAdminPageTitleKey } = await import("@/features/admin/admin-nav-config");

const NOW = new Date("2026-12-20T12:00:00+02:00");

function order(id: string, partial: Partial<Order> = {}): Order {
  return {
    id,
    orderNumber: `MC-2026-${id.toUpperCase()}`,
    customerId: "c",
    customerName: "דנה",
    customerPhone: "0501234567",
    items: [{ productId: "p1", productName: "קפה", quantity: 1, price: 45 }],
    total: 45,
    status: "pending",
    paymentStatus: "pending",
    paymentMethod: "card",
    paymentProvider: "HYP",
    orderType: "pickup",
    createdAt: "2026-12-18T11:00:00+02:00",
    ...partial,
  } as Order;
}
const paid = (id: string, partial: Partial<Order> = {}) => order(id, { paymentStatus: "paid", paidAt: "2026-12-18T11:20:00+02:00", total: 110, ...partial });

const taha1 = order("tahaaaa1", { customerName: "مجمد طه", customerPhone: "052-555 1234", createdAt: "2026-12-18T11:10:00+02:00" });
const taha2 = order("tahaaaa2", { customerName: "مجمد طه", customerPhone: "+972525551234" });
const dana = order("danaaaa1", { createdAt: "2026-12-19T15:00:00+02:00" });
const fresh = order("freshhh1", { createdAt: "2026-12-20T11:45:00+02:00" });
const tahaPaid = paid("vwyv9g0h", { customerName: "مجمد طه", customerPhone: "0525551234" });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  locale = "he";
  role = "Admin";
  attempts = [];
  paidSince = [];
  facts = [];
  sinceAsked.length = 0;
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("paid in another order", () => {
  it("phones compare by digits, with or without 972; useless ones never match", () => {
    for (const p of ["052-555 1234", "+972525551234", "00972 52 5551234", "972-0525551234"]) expect(lib.phoneKey(p)).toBe("525551234");
    for (const p of [undefined, "", "0501", "0000000000", "1111111111"]) expect(lib.phoneKey(p)).toBeNull();
  });

  it("same phone, paid after the attempt: the first such order", () => {
    const later = paid("later001", { customerPhone: "0525551234", paidAt: "2026-12-19T10:00:00+02:00" });
    const found = lib.paidElsewhereByAttempt([taha1, taha2, dana], [later, tahaPaid]);
    expect([...found].map(([id, o]) => [id, o.id])).toEqual([["tahaaaa1", "vwyv9g0h"], ["tahaaaa2", "vwyv9g0h"]]);
  });

  it("not when paid before it, cancelled, refunded, a test, unpaid, or another phone", () => {
    const no: Partial<Order>[] = [
      { paidAt: "2026-12-18T11:05:00+02:00" },
      { status: "cancelled" },
      { paymentStatus: "refunded" },
      { isTestOrder: true },
      { paymentStatus: "pending" },
      { customerPhone: "0525551235" },
      { paidAt: null },
    ];
    for (const partial of no) expect(lib.isPaidAfterAttempt(taha1, { ...tahaPaid, ...partial }), JSON.stringify(partial)).toBe(false);
  });
});

describe("what a bulk cancel covers", () => {
  const before = (day: string) => ({ kind: "before", day }) as const;
  const ctx = { now: NOW.getTime() };

  it("before a day: Israel time, that day not included", () => {
    const midnight = order("midnight", { createdAt: "2026-12-19T00:00:00+02:00" });
    const justBefore = order("justbefo", { createdAt: "2026-12-18T23:59:59+02:00" });
    expect(lib.bulkCancelRefusal(midnight, before("2026-12-19"), ctx)).toBe("NOT_IN_RULE");
    expect(lib.bulkCancelRefusal(justBefore, before("2026-12-19"), ctx)).toBeNull();
  });

  it("never a paid one, a fresh one, one already prepared, a cancelled one or an ordinary order", () => {
    const tomorrow = before("2026-12-21");
    expect(lib.bulkCancelRefusal(fresh, tomorrow, ctx)).toBe("TOO_RECENT");
    expect(lib.bulkCancelRefusal({ ...dana, paymentStatus: "paid" }, tomorrow, ctx)).toBe("NOT_UNFINISHED");
    expect(lib.bulkCancelRefusal(dana, tomorrow, { ...ctx, hasPaidRecord: true })).toBe("NOT_UNFINISHED");
    expect(lib.bulkCancelRefusal({ ...dana, paymentMethod: "cash", paymentProvider: undefined }, tomorrow, ctx)).toBe("NOT_UNFINISHED");
    expect(lib.bulkCancelRefusal({ ...dana, status: "delivered" }, tomorrow, ctx)).toBe("ALREADY_WORKED_ON");
    expect(lib.bulkCancelRefusal({ ...dana, status: "cancelled" }, tomorrow, ctx)).toBe("ALREADY_CANCELLED");
    expect(lib.bulkCancelRefusal(dana, { kind: "paidElsewhere" }, ctx)).toBe("NOT_IN_RULE");
    expect(lib.bulkCancelRefusal(taha1, { kind: "paidElsewhere" }, { ...ctx, paidOrder: tahaPaid })).toBeNull();
  });
});

describe("the server", () => {
  function fakeDb(orders: Record<string, Order>, records: { orderId: string; status: string }[] = []) {
    const updates: Record<string, Record<string, unknown>> = {};
    const logs: Record<string, unknown>[] = [];
    const db = {
      collection: (name: string) =>
        name === "orderBulkCancels"
          ? { doc: () => ({ id: "bulk0001", set: async (data: Record<string, unknown>) => void logs.push(data) }) }
          : name === "payments"
            ? { where: (_f: string, _o: string, ids: string[]) => ({ get: async () => ({ docs: records.filter((r) => ids.includes(r.orderId)).map((r) => ({ data: () => r })) }) }) }
            : { doc: (id: string) => ({ id }) },
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          get: async (ref: { id: string }) => {
            if (ref.id === "broken01") throw new Error("boom");
            return { exists: ref.id in orders, data: () => orders[ref.id] };
          },
          update: (ref: { id: string }, data: Record<string, unknown>) => void (updates[ref.id] = data),
        }),
    };
    return { db: db as unknown as import("firebase-admin/firestore").Firestore, updates, logs };
  }
  const actor = { uid: "u1", email: "owner@x.com", name: "בעלים" };

  it("cancels what still fits, skips the rest, gives benefits back, and logs once", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fake = fakeDb(
      { danaaaa1: { ...dana, couponCode: "CLUB1" } as Order, paidnow1: paid("paidnow1"), lagging1: order("lagging1"), freshhh1: fresh },
      [{ orderId: "lagging1", status: "paid" }]
    );
    const result = await cancelUnfinishedAttempts(fake.db, {
      rule: { kind: "before", day: "2026-12-21" },
      items: ["danaaaa1", "paidnow1", "lagging1", "freshhh1", "missing1", "broken01"].map((id) => ({ id })),
      actor,
      now: NOW.getTime(),
    });
    error.mockRestore();
    expect(result).toMatchObject({ ok: true, cancelled: 1, cancelledTotal: 45 });
    expect(result.skipped).toEqual([
      { id: "paidnow1", code: "NOT_UNFINISHED" },
      { id: "lagging1", code: "NOT_UNFINISHED" },
      { id: "freshhh1", code: "TOO_RECENT" },
      { id: "missing1", code: "ORDER_NOT_FOUND" },
      { id: "broken01", code: "FAILED" },
    ]);
    expect(Object.keys(fake.updates)).toEqual(["danaaaa1"]);
    expect(fake.updates.danaaaa1).toMatchObject({ status: "cancelled", cancelledBy: "owner@x.com", cancelReason: "unfinished_before_date", cancelledInBulk: "bulk0001" });
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(expect.anything(), "danaaaa1", "CLUB1");
    expect(fake.logs).toHaveLength(1);
    expect(fake.logs[0]).toMatchObject({ byEmail: "owner@x.com", rule: "before", beforeDay: "2026-12-21", requested: 6, cancelledCount: 1, cancelled: [{ id: "danaaaa1" }] });
  });

  it("'paid in another order' is checked against the stored paid order", async () => {
    const fake = fakeDb({ tahaaaa1: taha1, tahaaaa2: taha2, vwyv9g0h: tahaPaid, danaaaa1: dana });
    const result = await cancelUnfinishedAttempts(fake.db, {
      rule: { kind: "paidElsewhere" },
      items: [{ id: "tahaaaa1", paidOrderId: "vwyv9g0h" }, { id: "tahaaaa2" }, { id: "danaaaa1", paidOrderId: "vwyv9g0h" }],
      actor,
      now: NOW.getTime(),
    });
    expect(Object.keys(fake.updates)).toEqual(["tahaaaa1"]);
    expect(result.skipped.map((s) => s.code)).toEqual(["NOT_IN_RULE", "NOT_IN_RULE"]);
    expect(fake.logs[0]).toMatchObject({ cancelled: [{ id: "tahaaaa1", paidOrderId: "vwyv9g0h", paidOrderNumber: "MC-2026-VWYV9G0H" }] });
  });

  it("the route is for the admin only, and one cancel still emails as before", () => {
    expect(readFileSync("src/app/api/admin/orders/cancel-unfinished/route.ts", "utf8")).toContain("requireAdminOnly(request)");
    const single = readFileSync("src/lib/email/notifications/order-cancelled.ts", "utf8");
    expect(single).toContain("releaseCancelledOrderBenefits(");
    expect(single).toContain("sendOrderCancelledNotificationEmail(");
  });
});

describe("finding the page", () => {
  it("dashboard tile and reports banner: the number, a neutral colour, a link; still not in the side menu", () => {
    attempts = [dana, taha1, order("gone0001", { status: "cancelled" }), order("lagging1")];
    facts = [{ orderId: "lagging1", status: "paid" }];
    render(
      <>
        <DashboardReportsWidget unfinishedCount={18} />
        <UnfinishedPaymentsBanner />
      </>
    );
    const tile = document.querySelector("[data-unfinished-tile]")!;
    const banner = document.querySelector("[data-unfinished-banner]")!;
    for (const link of [tile, banner]) {
      expect(link.getAttribute("href")).toBe("/admin/reports/unfinished-payments");
      expect(link.textContent).toContain("ניסיונות תשלום שלא הושלמו");
      expect(link.innerHTML).not.toMatch(/red-/);
    }
    expect(tile.querySelector("[data-unfinished-count]")?.textContent).toBe("18");
    expect(banner.querySelector("[data-unfinished-count]")?.textContent).toBe("2");
    expect(getAdminPageTitleKey("/reports/unfinished-payments")).toBe("admin.unfinished.title");
    expect(ADMIN_NAV_GROUPS.flatMap((g) => g.items.map((i) => i.labelKey))).not.toContain("admin.unfinished.title");
  });

  it("the page itself is for the system Admin only", () => {
    role = "Manager";
    attempts = [dana];
    render(<UnfinishedPayments />);
    expect(document.querySelector("[data-unfinished-no-access]")).not.toBeNull();
    expect(document.querySelector("[data-unfinished-order]")).toBeNull();
  });
});

describe("the page", () => {
  const ids = () => [...document.querySelectorAll("[data-unfinished-order]")].map((e) => e.getAttribute("data-unfinished-order"));
  const type = (value: string) => fireEvent.change(document.querySelector("[data-unfinished-search]")!, { target: { value } });

  it("search by name, phone or order number; clear brings all back", () => {
    attempts = [dana, taha1, taha2];
    render(<UnfinishedPayments />);
    type("طه");
    expect(ids()).toEqual(["tahaaaa1", "tahaaaa2"]);
    type("0525551234");
    expect(ids()).toEqual(["tahaaaa1", "tahaaaa2"]);
    type("#MC-2026-DANA");
    expect(ids()).toEqual(["danaaaa1"]);
    expect(document.querySelector("[data-unfinished-showing]")?.textContent).toContain("מוצגים 1 מתוך 3");
    type("zzzz");
    expect(document.querySelector("[data-unfinished-no-match]")).not.toBeNull();
    fireEvent.click(document.querySelector("[data-unfinished-clear]")!);
    expect(ids()).toEqual(["danaaaa1", "tahaaaa1", "tahaaaa2"]);
  });

  it("by date", () => {
    attempts = [fresh, dana, taha1];
    render(<UnfinishedPayments />);
    fireEvent.click(document.querySelector("[data-orders-date]")!);
    fireEvent.click(screen.getAllByRole("button").find((b) => b.textContent === "אתמול")!);
    expect(ids()).toEqual(["danaaaa1"]);
  });

  it("marks who paid in another order, with a link to it", () => {
    attempts = [dana, taha1, taha2];
    paidSince = [tahaPaid];
    render(<UnfinishedPayments />);
    expect(sinceAsked[0]).toBe(taha2.createdAt);
    const note = document.querySelector("[data-unfinished-order='tahaaaa1'] [data-paid-elsewhere]")!;
    expect(note.getAttribute("href")).toBe("/admin/orders?order=vwyv9g0h");
    expect(note.textContent).toContain("הלקוח שילם בהזמנה אחרת");
    expect(note.textContent).toContain("₪110.00");
    expect(document.querySelector("[data-unfinished-order='danaaaa1'] [data-paid-elsewhere]")).toBeNull();
  });

  it("bulk cancel, paid in another order: the list, then one confirm", async () => {
    attempts = [dana, taha1, taha2];
    paidSince = [tahaPaid];
    adminFetch.mockResolvedValue({ ok: true, data: { ok: true, cancelled: 2, skipped: [] } });
    render(<UnfinishedPayments />);
    fireEvent.click(document.querySelector("[data-bulk-open='paidElsewhere']")!);
    expect([...document.querySelectorAll("[data-bulk-item]")].map((e) => e.getAttribute("data-bulk-item"))).toEqual(["tahaaaa1", "tahaaaa2"]);
    expect(adminFetch).not.toHaveBeenCalled();
    await act(async () => void fireEvent.click(document.querySelector("[data-bulk-confirm]")!));
    expect(adminFetch).toHaveBeenCalledWith("/api/admin/orders/cancel-unfinished", {
      rule: { kind: "paidElsewhere" },
      items: [{ id: "tahaaaa1", paidOrderId: "vwyv9g0h" }, { id: "tahaaaa2", paidOrderId: "vwyv9g0h" }],
    });
    expect(document.body.textContent).toContain("בוטלו 2 ניסיונות · נרשם ביומן");
  });

  it("bulk cancel before a date: follows the date, also outside the page filter; says what is left out", async () => {
    attempts = [fresh, dana, taha1];
    adminFetch.mockResolvedValue({ ok: false, status: 500 });
    render(<UnfinishedPayments />);
    type("דנה");
    fireEvent.click(document.querySelector("[data-bulk-open='before']")!);
    const items = () => [...document.querySelectorAll("[data-bulk-item]")].map((e) => e.getAttribute("data-bulk-item"));
    expect(items()).toEqual(["danaaaa1", "tahaaaa1"]); // today by default: everything before today
    fireEvent.change(document.querySelector("[data-bulk-day]")!, { target: { value: "2026-12-19" } });
    expect(items()).toEqual(["tahaaaa1"]);
    fireEvent.change(document.querySelector("[data-bulk-day]")!, { target: { value: "2026-12-21" } });
    expect(document.querySelector("[data-bulk-left-out]")?.textContent).toContain("1 מחצי השעה האחרונה");
    fireEvent.change(document.querySelector("[data-bulk-day]")!, { target: { value: "" } });
    expect(document.querySelector<HTMLButtonElement>("[data-bulk-confirm]")!.disabled).toBe(true);
    fireEvent.change(document.querySelector("[data-bulk-day]")!, { target: { value: "2026-12-19" } });
    await act(async () => void fireEvent.click(document.querySelector("[data-bulk-confirm]")!));
    expect(document.querySelector("[data-bulk-error]")).not.toBeNull();
  });

  it("cancelled: folded, who / why in the manager's language, and the real number even past the limit", () => {
    attempts = Array.from({ length: CANCELLED_SHOWN + 2 }, (_, i) =>
      order(`gone${i}`, { status: "cancelled", cancelledBy: "owner@x.com", cancelReason: "unfinished_before_date", cancelledAt: "2026-12-19T10:00:00+02:00" })
    );
    locale = "en";
    render(<UnfinishedPayments />);
    const folded = document.querySelector<HTMLDetailsElement>("[data-unfinished-cancelled]")!;
    expect(folded.open).toBe(false);
    expect(folded.querySelector("summary")?.textContent).toBe(`Cancelled (${CANCELLED_SHOWN + 2})`);
    expect(folded.querySelectorAll("[data-unfinished-cancelled-order]")).toHaveLength(CANCELLED_SHOWN);
    expect(folded.querySelector("[data-unfinished-cancelled-by]")?.textContent).toContain("Bulk cancel by date");
    expect(folded.querySelector("[data-unfinished-cancelled-more]")).not.toBeNull();
  });
});
