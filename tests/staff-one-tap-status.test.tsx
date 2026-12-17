import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@/types";

/**
 * fix/staff-one-tap-status: one tap on the staff screen (table "served & paid", pickup "picked up &
 * paid" from any stage, delivery "out" / "delivered" by the staff), "late" vs "waiting to close", and
 * the reminder on an order ready for 10 minutes (orange frame, one beep).
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string) => UI_TRANSLATIONS_SEED[locale][key] ?? ADMIN_TRANSLATIONS[locale][key] ?? key;
  return { useT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});

const overdue = await import("@/lib/orders/overdue");
const { computeOrderDashboard, matchesOperationalFilter } = await import("@/lib/orders/dashboard");
const staff = await import("@/lib/staff/today-orders");
const { decideServedAndPaid } = await import("@/lib/waiter/tables");
const { decideStaffDeliveryAction } = await import("@/lib/couriers/deliveries");
const { readyTooLong, newReadyReminders, READY_REMINDER_MIN } = await import("@/lib/staff/alerts");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const T0 = Date.parse("2026-12-17T10:00:00.000Z");
const iso = (minutesAgo: number, now = T0) => new Date(now - minutesAgo * 60_000).toISOString();
const order = (extra: Partial<Order>): Order =>
  ({ id: "o1", orderNumber: "MC-2026-S6Q6J3U9", total: 50, items: [], createdAt: iso(120), status: "ready", ...extra }) as Order;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  locale = "he";
});

describe("late vs waiting to close", () => {
  it("kitchen stages stay as before (received 10/20, preparing 20/40)", () => {
    expect(overdue.overdueLevel(order({ status: "pending", receivedAt: iso(12) }), T0)).toBe("warning");
    expect(overdue.overdueLevel(order({ status: "pending", receivedAt: iso(25) }), T0)).toBe("critical");
    expect(overdue.overdueLevel(order({ status: "preparing", preparationStartedAt: iso(25) }), T0)).toBe("warning");
  });

  it("ready pickup waits for its customer: never late, 'waiting to close' after 15 minutes, no email", () => {
    const waiting = order({ orderType: "pickup", readyAt: iso(180) });
    expect(overdue.overdueLevel(order({ orderType: "pickup", readyAt: iso(5) }), T0)).toBe("normal");
    expect(overdue.overdueLevel(waiting, T0)).toBe("waiting");
    expect(overdue.isOverdueOrder(waiting, T0)).toBe(false);
    expect(overdue.isWaitingToClose(waiting, T0)).toBe(true);
    expect(overdue.shouldSendCriticalEmail(order({ orderType: "pickup", readyAt: iso(40) }), T0)).toBe(false);
    expect(overdue.shouldSendEscalationEmail(order({ orderType: "pickup", readyAt: iso(70) }), T0)).toBe(false);
  });

  it("ready table order not served within 10 minutes is late", () => {
    expect(overdue.overdueLevel(order({ orderType: "dine_in", readyAt: iso(8) }), T0)).toBe("normal");
    expect(overdue.overdueLevel(order({ orderType: "dine_in", readyAt: iso(12) }), T0)).toBe("warning");
    expect(overdue.overdueLevel(order({ orderType: "dine_in", readyAt: iso(22) }), T0)).toBe("critical");
  });

  it("delivery: late when not out within 20 minutes; on the way counts from leaving, late after 40", () => {
    // The live case: delivery "ready" since 11:24 and never left → late.
    expect(overdue.overdueLevel(order({ orderType: "delivery", readyAt: iso(15) }), T0)).toBe("normal");
    expect(overdue.overdueLevel(order({ orderType: "delivery", readyAt: iso(25) }), T0)).toBe("warning");
    expect(overdue.overdueLevel(order({ orderType: "delivery", readyAt: iso(180) }), T0)).toBe("critical");
    // Out 30 minutes ago (ready 2 hours ago): not late yet.
    const onTheWay = order({ orderType: "delivery", readyAt: iso(120), outForDeliveryAt: iso(30) });
    expect(overdue.overdueLevel(onTheWay, T0)).toBe("normal");
    expect(Math.round(overdue.stageAgeMs(onTheWay, T0) / 60_000)).toBe(30);
    expect(overdue.overdueLevel(order({ orderType: "delivery", readyAt: iso(120), outForDeliveryAt: iso(45) }), T0)).toBe("warning");
    expect(overdue.overdueLevel(order({ orderType: "delivery", readyAt: iso(120), outForDeliveryAt: iso(65) }), T0)).toBe("critical");
    expect(overdue.escalationDue(order({ orderType: "delivery", readyAt: iso(200), outForDeliveryAt: iso(70) }), T0)).toBe(false);
  });

  it("the dashboard counts 'waiting to close' apart from 'late', and filters by it", () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    try {
      const orders = [
        order({ id: "p1", orderType: "pickup", readyAt: iso(60) }),
        order({ id: "t1", orderType: "dine_in", readyAt: iso(30) }),
        order({ id: "d1", orderType: "delivery", readyAt: iso(5) }),
      ];
      const stats = computeOrderDashboard(orders, new Date(T0));
      expect(stats.overdue).toBe(1);
      expect(stats.waitingToClose).toBe(1);
      expect(orders.filter((o) => matchesOperationalFilter(o, "waiting")).map((o) => o.id)).toEqual(["p1"]);
      expect(orders.filter((o) => matchesOperationalFilter(o, "overdue")).map((o) => o.id)).toEqual(["t1"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("one tap: table served & paid", () => {
  const table = { id: "t1", orderType: "dine_in", status: "ready", readyAt: iso(5), total: 80, paymentMethod: "cash" };

  it("served and paid together, with who", () => {
    expect(decideServedAndPaid(table, "card", "רנא · טאבלט בר")).toMatchObject({
      ok: true,
      paid: true,
      patch: { status: "delivered", deliveredAt: "now", servedBy: "רנא · טאבלט בר", paymentStatus: "paid", paidVia: "waiter_card", paidBy: "רנא · טאבלט בר" },
    });
  });

  it("not paid yet needs cash / card; already paid → served only", () => {
    expect(decideServedAndPaid(table, null, "x")).toEqual({ ok: false, code: "PAYMENT_REQUIRED" });
    const served = decideServedAndPaid({ ...table, paymentStatus: "paid" }, null, "x");
    expect(served).toMatchObject({ ok: true, paid: false, patch: { status: "delivered" } });
    expect(served.ok && "paymentStatus" in served.patch).toBe(false);
  });

  it("refused: cancelled, already served, a site card order never paid", () => {
    expect(decideServedAndPaid({ ...table, status: "cancelled" }, "cash", "x")).toEqual({ ok: false, code: "CANCELLED" });
    expect(decideServedAndPaid({ ...table, status: "delivered" }, "cash", "x")).toEqual({ ok: false, code: "ALREADY_SERVED" });
    expect(decideServedAndPaid({ ...table, paymentProvider: "HYP", paymentMethod: "card", paymentStatus: "pending" }, "cash", "x")).toEqual({
      ok: false,
      code: "UNPAID_SITE_CARD",
    });
  });

  it("the tables route takes served_paid (cash / card optional)", () => {
    const route = read("src/app/api/staff/tables/route.ts");
    expect(route).toContain('body?.action === "served_paid"');
    expect(route).toContain("markServedAndPaid(db");
  });
});

describe("one tap: pickup picked up & paid from any stage", () => {
  const pickup = { id: "p1", orderType: "pickup", status: "pending", total: 30, paymentMethod: "cash" } as const;

  it("from 'new' with cash: delivered, ready time filled, paid at the counter", () => {
    expect(staff.decidePickup(pickup, "picked_up", "אייפד בר", "cash")).toMatchObject({
      ok: true,
      paid: true,
      patch: { status: "delivered", readyAt: "now", pickedUpBy: "אייפד בר", paymentStatus: "paid", paidVia: "cash_counter" },
    });
  });

  it("a site card order never paid still needs a counter payment, and prints once paid", () => {
    const site = { ...pickup, paymentProvider: "HYP", paymentMethod: "card" };
    expect(staff.decidePickup(site, "picked_up", "x")).toEqual({ ok: false, code: "UNPAID_SITE_CARD" });
    expect(staff.decidePickup(site, "picked_up", "x", "card")).toMatchObject({ ok: true, print: true });
  });
});

describe("one tap: delivery out / delivered by the staff", () => {
  const delivery = { id: "d1", orderType: "delivery", status: "ready", readyAt: iso(10), total: 60, paymentMethod: "cash", courierId: "c1" };

  it("out: stamped with who; twice is refused", () => {
    expect(decideStaffDeliveryAction(delivery, "out", null, "טלפון מלצרית 1")).toMatchObject({
      ok: true,
      patch: { outForDeliveryAt: "now", outForDeliveryBy: "טלפון מלצרית 1" },
    });
    expect(decideStaffDeliveryAction({ ...delivery, outForDeliveryAt: iso(5) }, "out", null, "x")).toEqual({ ok: false, code: "ALREADY_OUT" });
  });

  it("delivered: cash to collect needs how it was paid; recorded as paid to the courier, by who tapped", () => {
    expect(decideStaffDeliveryAction(delivery, "delivered", null, "x")).toEqual({ ok: false, code: "PAYMENT_REQUIRED" });
    expect(decideStaffDeliveryAction(delivery, "delivered", "cash", "טלפון מלצרית 1")).toMatchObject({
      ok: true,
      paidAtDoor: "cash",
      patch: { status: "delivered", deliveredBy: "טלפון מלצרית 1", paymentStatus: "paid", paidVia: "courier_cash", paidBy: "טלפון מלצרית 1" },
    });
  });

  it("already paid on the site: delivered in one tap, even straight from the kitchen", () => {
    const paid = { ...delivery, status: "preparing", readyAt: null, paymentStatus: "paid", paymentProvider: "HYP", paymentMethod: "card" };
    expect(decideStaffDeliveryAction(paid, "delivered", null, "x")).toMatchObject({
      ok: true,
      paidAtDoor: null,
      patch: { status: "delivered", readyAt: "now", outForDeliveryAt: "now", outForDeliveryBy: "x", deliveredBy: "x" },
    });
  });

  it("refused: not a delivery, cancelled, delivered, a site card order never paid", () => {
    expect(decideStaffDeliveryAction({ ...delivery, orderType: "pickup" }, "out", null, "x")).toEqual({ ok: false, code: "NOT_DELIVERY" });
    expect(decideStaffDeliveryAction({ ...delivery, status: "cancelled" }, "out", null, "x")).toEqual({ ok: false, code: "CANCELLED" });
    expect(decideStaffDeliveryAction({ ...delivery, status: "delivered" }, "delivered", "cash", "x")).toEqual({ ok: false, code: "ALREADY_DELIVERED" });
    expect(decideStaffDeliveryAction({ ...delivery, paymentProvider: "HYP", paymentMethod: "card" }, "delivered", "cash", "x")).toEqual({
      ok: false,
      code: "UNPAID_SITE_CARD",
    });
  });

  it("the staff view shows the amount to collect", () => {
    expect(staff.toStaffOrder({ ...delivery, id: "d1" })!.collect).toBe(60);
    expect(staff.toStaffOrder({ ...delivery, id: "d1", paymentStatus: "paid" })!.collect).toBeNull();
  });
});

describe("reminder: ready for 10 minutes", () => {
  it("only stage 'ready' (not out / done), from its ready time", () => {
    expect(READY_REMINDER_MIN).toBe(10);
    expect(readyTooLong({ stage: "ready", readyAt: iso(11) }, T0)).toBe(true);
    expect(readyTooLong({ stage: "ready", readyAt: iso(9) }, T0)).toBe(false);
    expect(readyTooLong({ stage: "out", readyAt: iso(30) }, T0)).toBe(false);
    expect(readyTooLong({ stage: "ready", readyAt: null }, T0)).toBe(false);
  });

  it("each order once", () => {
    const list = [
      { id: "a", stage: "ready", readyAt: iso(12) },
      { id: "b", stage: "ready", readyAt: iso(3) },
    ];
    expect(newReadyReminders(new Set(), list, T0)).toEqual(["a"]);
    expect(newReadyReminders(new Set(["a"]), list, T0)).toEqual([]);
  });
});

describe("Today's orders tab: one tap", { timeout: 20_000 }, () => {
  type Call = { url: string; body?: unknown };
  let calls: Call[] = [];
  let orders: import("@/lib/staff/today-orders").StaffOrder[] = [];
  const NOW_ISO = new Date().toISOString();
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const make = () => [
    staff.toStaffOrder({ id: "table0001", orderNumber: "MC-2026-TAB1XXXX", orderType: "dine_in", tableId: "inside-4", status: "ready", readyAt: minutesAgo(12), total: 40, createdAt: NOW_ISO })!,
    staff.toStaffOrder({ id: "pickup0001", orderNumber: "MC-2026-PIC1XXXX", orderType: "pickup", status: "pending", paymentMethod: "cash", total: 30, createdAt: NOW_ISO })!,
    staff.toStaffOrder({ id: "deliv0001", orderNumber: "MC-2026-DEL1XXXX", orderType: "delivery", status: "ready", readyAt: minutesAgo(2), paymentMethod: "cash", total: 60, createdAt: NOW_ISO })!,
  ];
  beforeEach(() => {
    calls = [];
    orders = make();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return { ok: true, status: 200, json: async () => (init?.method === "POST" ? { ok: true } : { ok: true, orders }) } as Response;
      })
    );
  });

  async function renderTab() {
    const { TodayOrders } = await import("@/features/staff/today-orders");
    const alerts = { notify: vi.fn(), soundReady: true, enableSound: vi.fn(), visible: true, unseen: 0 };
    const utils = render(<TodayOrders alerts={alerts} sentHere={{ current: new Set() }} onSignedOut={vi.fn()} onNewCount={vi.fn()} />);
    await screen.findByText(UI_TRANSLATIONS_SEED[locale]["staffApp.tab.orders"]);
    return { ...utils, alerts };
  }
  const card = (c: HTMLElement, n: string) => c.querySelector(`[data-staff-order="${n}"]`) as HTMLElement;
  const confirm = async (c: HTMLElement, paidWith: string) => {
    const sheet = c.ownerDocument.querySelector("[data-pay-sheet]") as HTMLElement;
    fireEvent.click(sheet.querySelector(`[data-paid-with="${paidWith}"]`)!);
    fireEvent.click(sheet.querySelector("[data-confirm-paid]")!);
  };

  it("table ready 12 minutes: orange frame, one beep; 'served & paid' → the tables route", async () => {
    const { container, alerts } = await renderTab();
    const table = card(container, "MC-2026-TAB1XXXX");
    expect(table.getAttribute("data-remind")).toBe("yes");
    expect(table.querySelector("[data-ready-reminder]")!.textContent).toContain("12");
    expect(alerts.notify).toHaveBeenCalledTimes(1);
    expect(card(container, "MC-2026-DEL1XXXX").getAttribute("data-remind")).toBeNull();
    fireEvent.click(table.querySelector('[data-action="served_paid"]')!);
    await confirm(container, "cash");
    await waitFor(() =>
      expect(calls.find((c) => c.body)).toEqual({ url: "/api/staff/tables", body: { action: "served_paid", orderId: "table0001", paidWith: "cash" } })
    );
  });

  it("pickup not started: 'picked up & paid' first", async () => {
    const { container } = await renderTab();
    const pickup = card(container, "MC-2026-PIC1XXXX");
    const first = pickup.querySelector("[data-action]")!;
    expect(first.getAttribute("data-action")).toBe("picked_up");
    expect(first.textContent).toContain(UI_TRANSLATIONS_SEED.he["staffApp.action.pickedUpPaid"]);
    fireEvent.click(first);
    await confirm(container, "card");
    await waitFor(() =>
      expect(calls.find((c) => c.body)).toEqual({ url: "/api/staff/orders", body: { action: "picked_up", orderId: "pickup0001", paidWith: "card" } })
    );
  });

  it("delivery: 'out' in one tap; 'delivered' asks how it was paid at the door", async () => {
    const { container } = await renderTab();
    const delivery = card(container, "MC-2026-DEL1XXXX");
    expect(delivery.querySelector("[data-collect]")!.textContent).toContain("60");
    fireEvent.click(delivery.querySelector('[data-action="out"]')!);
    await waitFor(() => expect(calls.find((c) => c.body)).toEqual({ url: "/api/staff/orders", body: { action: "out", orderId: "deliv0001" } }));
    calls = [];
    fireEvent.click(delivery.querySelector('[data-action="delivered"]')!);
    await confirm(container, "cash");
    await waitFor(() =>
      expect(calls.find((c) => c.body)).toEqual({ url: "/api/staff/orders", body: { action: "delivered", orderId: "deliv0001", paidWith: "cash" } })
    );
  });

  it("Arabic and English: every new word is there", async () => {
    const keys = ["staffApp.action.served_paid", "staffApp.action.pickedUpPaid", "staffApp.action.out", "staffApp.action.delivered", "staffApp.deliveredCollect", "staffApp.readyFor", "staffApp.collect"];
    for (const l of ["he", "ar", "en"] as const) {
      for (const k of keys) expect(UI_TRANSLATIONS_SEED[l][k], `${l} ${k}`).toBeTruthy();
      expect(ADMIN_TRANSLATIONS[l]["admin.orders.waitingToClose"]).toBeTruthy();
    }
    locale = "ar";
    const { container } = await renderTab();
    expect(card(container, "MC-2026-TAB1XXXX").textContent).toContain(UI_TRANSLATIONS_SEED.ar["staffApp.action.served_paid"]);
  });
});
