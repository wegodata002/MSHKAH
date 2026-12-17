import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * feat/staff-app (part A): one staff screen for a device that joined with the staff QR — tabs for
 * tables, today's orders and a new order; today's orders of every type with filters and counts;
 * table: served / paid, pickup: ready → picked up and paid (cash or card at the counter), delivery:
 * view only; one sound for all tabs; the customer's phone as its last 4 digits only.
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string) => UI_TRANSLATIONS_SEED[locale][key] ?? ADMIN_TRANSLATIONS[locale][key] ?? key;
  return { useT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});
vi.mock("@/lib/loyalty/order-hook", () => ({ awardLoyaltyPointsForOrder: vi.fn(async () => ({ ok: true, status: "awarded" })) }));

const lib = await import("@/lib/staff/today-orders");
const store = await import("@/lib/staff/admin/today-orders");
const { awardLoyaltyPointsForOrder } = await import("@/lib/loyalty/order-hook");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const he = UI_TRANSLATIONS_SEED.he;

const NOW = "2026-12-01T10:00:00.000Z";
const base = { orderNumber: "MC-2026-K3X9ZQ1A", total: 46, createdAt: NOW, items: [{ productName: "קפוצ׳ינו", quantity: 2 }] };
const pickup = (extra: Partial<import("@/lib/staff/today-orders").StaffOrderInput> = {}) =>
  ({ id: "pickup00001", ...base, orderType: "pickup", status: "pending", customerName: "ראמי", customerPhone: "050-123-4433", pickupTime: "13:05", paymentMethod: "cash", ...extra }) as const;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  locale = "he";
});

describe("today's orders as the staff see them", () => {
  it("short number off the ticket, phone as its last 4 digits (pickup only)", () => {
    expect(lib.shortOrderNumber("MC-2026-K3X9ZQ1A")).toBe("K3X9");
    expect(lib.phoneLast4("050-123-4433")).toBe("4433");
    expect(lib.phoneLast4("12")).toBe("");
    const p = lib.toStaffOrder(pickup())!;
    expect(p.phoneLast4).toBe("4433");
    expect(JSON.stringify(p)).not.toContain("0501234433");
    expect(JSON.stringify(p)).not.toContain("050-123");
    const d = lib.toStaffOrder({ ...pickup(), orderType: "delivery", deliveryZoneName: "מרכז" })!;
    expect(d.phoneLast4).toBe("");
    expect(d.zoneName).toBe("מרכז");
  });

  it("every type; test orders and unknown types are left out", () => {
    expect(lib.toStaffOrder({ ...pickup(), orderType: "dine_in", tableId: "inside-4" })!.tableId).toBe("inside-4");
    expect(lib.toStaffOrder(pickup({ isTestOrder: true }))).toBeNull();
    expect(lib.toStaffOrder(pickup({ orderType: "catering" }))).toBeNull();
  });

  it("stages: new, preparing, ready, out for delivery, done, cancelled", () => {
    const stage = (o: Parameters<typeof lib.staffStage>[0]) => lib.staffStage(o);
    expect(stage({ status: "pending" })).toBe("new");
    expect(stage({ status: "preparing" })).toBe("preparing");
    expect(stage({ status: "ready", orderType: "pickup" })).toBe("ready");
    expect(stage({ status: "ready", orderType: "delivery", outForDeliveryAt: NOW })).toBe("out");
    expect(stage({ status: "delivered" })).toBe("done");
    expect(stage({ status: "cancelled" })).toBe("cancelled");
  });

  it("actions: table served & paid / served / paid; pickup picked up from any stage, ready, paid; delivery out / delivered", () => {
    const a = (o: Partial<import("@/lib/staff/today-orders").StaffOrder>) =>
      lib.staffActions({ type: "pickup", stage: "new", paid: false, awaitingOnlinePayment: false, ...o });
    // fix/staff-one-tap-status: one tap first.
    expect(a({ type: "dine_in", stage: "ready" })).toEqual(["served_paid", "served", "paid"]);
    expect(a({ type: "dine_in", stage: "ready", paid: true })).toEqual(["served"]);
    expect(a({ type: "dine_in", stage: "done" })).toEqual(["paid"]);
    expect(a({ type: "dine_in", stage: "done", paid: true })).toEqual([]);
    expect(a({ stage: "new" })).toEqual(["picked_up", "ready", "paid"]);
    expect(a({ stage: "preparing", paid: true })).toEqual(["picked_up", "ready"]);
    expect(a({ stage: "ready" })).toEqual(["picked_up", "paid"]);
    expect(a({ stage: "done" })).toEqual(["paid"]);
    // fix/dashboard-revenue: a card payment not finished on the site can be paid at the counter instead.
    expect(a({ stage: "ready", awaitingOnlinePayment: true })).toEqual(["picked_up", "paid"]);
    expect(a({ stage: "cancelled" })).toEqual([]);
    for (const stage of ["new", "preparing", "ready"] as const) expect(a({ type: "delivery", stage })).toEqual(["out", "delivered"]);
    expect(a({ type: "delivery", stage: "out" })).toEqual(["delivered"]);
    expect(a({ type: "delivery", stage: "done" })).toEqual([]);
    expect(a({ type: "delivery", stage: "cancelled" })).toEqual([]);
  });

  it("paid at the counter by card shows as card; a card order not paid yet is 'waiting for online payment'", () => {
    expect(lib.toStaffOrder(pickup({ paymentStatus: "paid", paidVia: "counter_card" }))!.paidWith).toBe("card");
    expect(lib.toStaffOrder(pickup({ paymentStatus: "paid", paidVia: "cash_counter" }))!.paidWith).toBe("cash");
    expect(lib.toStaffOrder(pickup({ paymentStatus: "paid", paymentProvider: "HYP", paymentMethod: "card" }))!.paidWith).toBe("online");
    const waiting = lib.toStaffOrder(pickup({ paymentProvider: "HYP", paymentMethod: "card" }))!;
    expect(waiting.awaitingOnlinePayment).toBe(true);
    expect(waiting.actions).toContain("paid"); // "paid at the counter instead of card"
  });

  it("filters and counts: by type within the stage, by stage within the type", () => {
    const orders = [
      lib.toStaffOrder(pickup({ id: "a0000001" }))!,
      lib.toStaffOrder(pickup({ id: "a0000002", status: "ready" }))!,
      lib.toStaffOrder({ ...pickup({ id: "a0000003" }), orderType: "dine_in", tableId: "inside-1", status: "preparing" })!,
      lib.toStaffOrder({ ...pickup({ id: "a0000004" }), orderType: "delivery", status: "ready", outForDeliveryAt: NOW })!,
      lib.toStaffOrder(pickup({ id: "a0000005", status: "cancelled" }))!,
    ];
    const all = lib.staffOrderCounts(orders, "all", "all");
    expect(all.byType).toEqual({ all: 5, dine_in: 1, pickup: 3, delivery: 1 });
    expect(all.byStage).toEqual({ all: 5, new: 1, preparing: 1, ready: 2, done: 1 });
    expect(lib.staffOrderCounts(orders, "pickup", "ready").byType.all).toBe(2);
    expect(lib.staffOrderCounts(orders, "pickup", "all").byStage).toEqual({ all: 3, new: 1, preparing: 0, ready: 1, done: 1 });
    expect(lib.filterStaffOrders(orders, "pickup", "ready").map((o) => o.id)).toEqual(["a0000002"]);
  });

  it("open work first, newest first", () => {
    const sorted = lib.sortStaffOrders([
      lib.toStaffOrder(pickup({ id: "old00001", createdAt: "2026-12-01T08:00:00Z" }))!,
      lib.toStaffOrder(pickup({ id: "done0001", status: "delivered", createdAt: "2026-12-01T09:59:00Z" }))!,
      lib.toStaffOrder(pickup({ id: "new00001", createdAt: "2026-12-01T09:00:00Z" }))!,
    ]);
    expect(sorted.map((o) => o.id)).toEqual(["new00001", "old00001", "done0001"]);
  });

  it("alerts: only orders that are new since the last check, not sent here, not finished", () => {
    const o = (id: string, extra = {}) => lib.toStaffOrder(pickup({ id, ...extra }))!;
    expect(lib.newStaffOrders(null, [o("x0000001")])).toEqual([]);
    const fresh = lib.newStaffOrders(new Set(["x0000001"]), [o("x0000001"), o("x0000002"), o("x0000003", { status: "delivered" }), o("x0000004", { orderNumber: "MC-2026-SENT0001" })], new Set(["MC-2026-SENT0001"]));
    expect(fresh.map((x) => x.id)).toEqual(["x0000002"]);
  });
});

describe("pickup actions (server decides)", () => {
  it("ready, then picked up; picked up straight from the kitchen fills in the ready time", () => {
    expect(lib.decidePickup(pickup(), "ready", "אייפד בר")).toMatchObject({ ok: true, patch: { status: "ready", readyAt: "now", readyBy: "אייפד בר" } });
    expect(lib.decidePickup(pickup({ paymentStatus: "paid" }), "picked_up", "אייפד בר")).toEqual({
      ok: true,
      paid: false,
      patch: { status: "delivered", deliveredAt: "now", completedAt: "now", pickedUpBy: "אייפד בר", readyAt: "now" },
    });
    expect(lib.decidePickup(pickup({ status: "ready", readyAt: NOW }), "picked_up", "אייפד בר")).toEqual({
      ok: true,
      paid: false,
      patch: { status: "delivered", deliveredAt: "now", completedAt: "now", pickedUpBy: "אייפד בר" },
    });
    expect(lib.decidePickup(pickup({ status: "delivered" }), "picked_up", "x")).toEqual({ ok: false, code: "ALREADY_DONE" });
    expect(lib.decidePickup(pickup({ status: "ready" }), "ready", "x")).toEqual({ ok: false, code: "ALREADY_DONE" });
  });

  it("paid: cash at the counter → cash_counter, card at the counter → counter_card (a new kind)", () => {
    expect(lib.decidePickup(pickup(), "paid", "אייפד בר", "cash")).toMatchObject({ ok: true, paid: true, patch: { paymentStatus: "paid", paidVia: "cash_counter", paidBy: "אייפד בר", paidAt: "now" } });
    expect(lib.decidePickup(pickup(), "paid", "אייפד בר", "card")).toMatchObject({ ok: true, patch: { paidVia: "counter_card" } });
  });

  it("refused: not a pickup order, cancelled, already paid, card paid on the site", () => {
    expect(lib.decidePickup({ ...pickup(), orderType: "delivery" }, "ready", "x")).toEqual({ ok: false, code: "NOT_PICKUP_ORDER" });
    expect(lib.decidePickup({ ...pickup(), orderType: "dine_in" }, "paid", "x")).toEqual({ ok: false, code: "NOT_PICKUP_ORDER" });
    expect(lib.decidePickup(pickup({ status: "cancelled" }), "paid", "x")).toEqual({ ok: false, code: "CANCELLED" });
    expect(lib.decidePickup(pickup({ paymentStatus: "paid" }), "paid", "x")).toEqual({ ok: false, code: "ALREADY_PAID" });
    // A card order not paid on the site: paid at the counter instead (flagged), no longer refused.
    expect(lib.decidePickup(pickup({ paymentProvider: "HYP" }), "paid", "x")).toMatchObject({ ok: true, patch: { paidInsteadOfCard: true } });
  });
});

describe("server: today's orders and pickup actions", () => {
  it("today starts at midnight in Jerusalem (winter +2)", () => {
    expect(store.startOfJerusalemDay(new Date("2026-12-01T10:00:00Z")).toISOString()).toBe("2026-11-30T22:00:00.000Z");
    expect(store.startOfJerusalemDay(new Date("2026-11-30T23:30:00Z")).toISOString()).toBe("2026-11-30T22:00:00.000Z");
  });

  it("one range read on createdAt with a limit — no new index, nothing written", async () => {
    const calls: unknown[][] = [];
    const docs = [
      { id: "aaaa00001", data: () => ({ ...pickup(), createdAt: { toDate: () => new Date(NOW) } }) },
      { id: "aaaa00002", data: () => ({ ...pickup(), isTestOrder: true }) },
    ];
    const query = {
      where: (...args: unknown[]) => (calls.push(["where", ...args]), query),
      limit: (n: number) => (calls.push(["limit", n]), query),
      get: async () => ({ docs }),
    };
    const db = { collection: (name: string) => (calls.push(["collection", name]), query) } as unknown as import("firebase-admin/firestore").Firestore;
    const list = await store.listTodayStaffOrders(db, new Date(NOW));
    expect(list.map((o) => o.id)).toEqual(["aaaa00001"]);
    expect(calls[0]).toEqual(["collection", "orders"]);
    expect(calls[1]?.[0]).toBe("where");
    expect(calls[1]?.[1]).toBe("createdAt");
    expect(calls[1]?.[2]).toBe(">=");
    expect(calls[2]).toEqual(["limit", store.TODAY_ORDERS_LIMIT]);
    expect(calls.filter((c) => c[0] === "where")).toHaveLength(1);
    const src = read("src/lib/staff/admin/today-orders.ts");
    const fn = src.slice(src.indexOf("export async function listTodayStaffOrders"), src.indexOf("function toWrite"));
    expect(fn).not.toMatch(/orderBy|\.update\(|\.set\(|\.add\(/);
  });

  function fakeDb(order: Record<string, unknown> | null) {
    const updates: Record<string, unknown>[] = [];
    const ref = { id: "pickup00001" };
    const db = {
      collection: () => ({ doc: () => ref }),
      runTransaction: async (fn: (tx: unknown) => unknown) =>
        fn({
          get: async () => ({ exists: order !== null, id: "pickup00001", data: () => order }),
          update: (_ref: unknown, patch: Record<string, unknown>) => updates.push(patch),
        }),
    } as unknown as import("firebase-admin/firestore").Firestore;
    return { db, updates };
  }

  it("writes the decided patch in a transaction, with the server's time; points follow a payment only", async () => {
    vi.mocked(awardLoyaltyPointsForOrder).mockClear();
    const ready = fakeDb(pickup());
    expect(await store.actOnPickup(ready.db, { orderId: "pickup00001", action: "ready", actor: "אייפד בר" })).toEqual({ ok: true });
    expect(ready.updates[0]).toMatchObject({ status: "ready", readyBy: "אייפד בר" });
    expect(String(ready.updates[0]!.readyAt?.constructor?.name)).toMatch(/Transform|FieldValue|ServerTimestamp/);
    expect(awardLoyaltyPointsForOrder).not.toHaveBeenCalled();

    const paid = fakeDb(pickup());
    expect(await store.actOnPickup(paid.db, { orderId: "pickup00001", action: "paid", actor: "אייפד בר", paidWith: "card" })).toEqual({ ok: true });
    expect(paid.updates[0]).toMatchObject({ paymentStatus: "paid", paidVia: "counter_card" });
    expect(awardLoyaltyPointsForOrder).toHaveBeenCalledWith("pickup00001", paid.db);

    const missing = fakeDb(null);
    expect(await store.actOnPickup(missing.db, { orderId: "pickup00001", action: "ready", actor: "x" })).toEqual({ ok: false, code: "ORDER_NOT_FOUND" });
    const refused = fakeDb({ ...pickup(), orderType: "delivery" });
    expect(await store.actOnPickup(refused.db, { orderId: "pickup00001", action: "ready", actor: "x" })).toEqual({ ok: false, code: "NOT_PICKUP_ORDER" });
    expect(refused.updates).toEqual([]);
  });

  it("the route: a joined device only (staff QR cookie); pickup actions, and delivery out / delivered only", () => {
    const route = read("src/app/api/staff/orders/route.ts");
    expect(route.match(/readWaiterContext\(db, request\)/g)).toHaveLength(2);
    expect(route).toContain('(action === "picked_up" && (counterOrNone || paidWith === "none"))');
    expect(route).toContain('(action === "paid" && (paidWith === "cash" || paidWith === "card"))');
    expect(route).toContain('(action === "out" || action === "delivered")');
    expect(route).toContain("applyStaffDeliveryAction(db");
    expect(route.match(/actor: actorFor\(ctx\)/g)).toHaveLength(2);
    const code = route.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/cancel|price|courierId/i);
    expect(route).toContain("no-store");
  });
});

describe("Today's orders tab", { timeout: 20_000 }, () => {
  type Call = { url: string; body?: unknown };
  let calls: Call[] = [];
  const ORDERS = () => [
    lib.toStaffOrder({ ...pickup({ id: "table0001", orderNumber: "MC-2026-TAB1XXXX" }), orderType: "dine_in", tableId: "inside-4", status: "ready", customerName: "דנה" })!,
    lib.toStaffOrder(pickup({ id: "pickup0001", orderNumber: "MC-2026-PIC1XXXX" }))!,
    lib.toStaffOrder({ ...pickup({ id: "deliv0001", orderNumber: "MC-2026-DEL1XXXX", customerName: "סמאח" }), orderType: "delivery", status: "ready", outForDeliveryAt: NOW, courierName: "סאמר", deliveryZoneName: "מרכז" })!,
  ];
  let orders = ORDERS();
  beforeEach(() => {
    calls = [];
    orders = ORDERS();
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
    const onNewCount = vi.fn();
    const utils = render(<TodayOrders alerts={alerts} sentHere={{ current: new Set() }} onSignedOut={vi.fn()} onNewCount={onNewCount} />);
    await screen.findByText(he["staffApp.tab.orders"]);
    return { ...utils, alerts, onNewCount };
  }

  it("lists every type with counts; the badge counts orders not started yet", async () => {
    const { container, onNewCount } = await renderTab();
    expect(container.querySelectorAll("[data-staff-order]")).toHaveLength(3);
    expect(container.querySelector('[data-filter="type-all"]')!.textContent).toContain("3");
    expect(container.querySelector('[data-filter="type-pickup"]')!.textContent).toContain("1");
    expect(onNewCount).toHaveBeenLastCalledWith(1);
    fireEvent.click(container.querySelector('[data-filter="type-pickup"]')!);
    expect(container.querySelectorAll("[data-staff-order]")).toHaveLength(1);
    fireEvent.click(container.querySelector('[data-filter="stage-done"]')!);
    expect(container.querySelector("[data-no-orders]")).not.toBeNull();
  });

  it("pickup: name and …4433 only; 'Ready' goes to the orders route", async () => {
    const { container } = await renderTab();
    const card = container.querySelector('[data-staff-order="MC-2026-PIC1XXXX"]') as HTMLElement;
    expect(card.querySelector("[data-phone-last4]")!.textContent).toContain("…4433");
    expect(card.textContent).not.toMatch(/050|123-4433/);
    fireEvent.click(card.querySelector('[data-action="ready"]')!);
    await waitFor(() => expect(calls.some((c) => c.url === "/api/staff/orders" && (c.body as { action?: string })?.action === "ready")).toBe(true));
    expect(calls.find((c) => c.url === "/api/staff/orders" && c.body)!.body).toEqual({ action: "ready", orderId: "pickup0001" });
  });

  it("pickup 'Paid' → cash or card at the counter", async () => {
    const { container } = await renderTab();
    const card = container.querySelector('[data-staff-order="MC-2026-PIC1XXXX"]') as HTMLElement;
    fireEvent.click(card.querySelector('[data-action="paid"]')!);
    const sheet = container.ownerDocument.querySelector("[data-pay-sheet]") as HTMLElement;
    expect(within(sheet).getByText(new RegExp(he["staffApp.payPickup"]))).toBeTruthy();
    fireEvent.click(sheet.querySelector('[data-paid-with="card"]')!);
    fireEvent.click(sheet.querySelector("[data-confirm-paid]")!);
    await waitFor(() => expect(calls.some((c) => (c.body as { paidWith?: string })?.paidWith === "card")).toBe(true));
    expect(calls.find((c) => c.body)!).toEqual({ url: "/api/staff/orders", body: { action: "paid", orderId: "pickup0001", paidWith: "card" } });
  });

  it("table 'Served' goes to the tables route (same rules as the tables tab)", async () => {
    const { container } = await renderTab();
    const card = container.querySelector('[data-staff-order="MC-2026-TAB1XXXX"]') as HTMLElement;
    expect(card.textContent).toContain("שולחן 4 · פנים");
    fireEvent.click(card.querySelector('[data-action="served"]')!);
    await waitFor(() => expect(calls.find((c) => c.body)).toEqual({ url: "/api/staff/tables", body: { action: "served", orderId: "table0001" } }));
  });

  it("delivery on the way: 'Delivered' only (also with a courier), the courier shown", async () => {
    const { container } = await renderTab();
    const card = container.querySelector('[data-staff-order="MC-2026-DEL1XXXX"]') as HTMLElement;
    expect([...card.querySelectorAll("[data-action]")].map((b) => b.getAttribute("data-action"))).toEqual(["delivered"]);
    expect(card.querySelector("[data-delivery-info]")!.textContent).toContain("סאמר");
    expect(card.querySelector("[data-phone-last4]")).toBeNull();
  });

  it("a new pickup or delivery order beeps (a new table order beeps in the tables tab)", async () => {
    const { alerts, container } = await renderTab();
    orders = [
      ...ORDERS(),
      lib.toStaffOrder(pickup({ id: "pickup0002", orderNumber: "MC-2026-PIC2XXXX" }))!,
      lib.toStaffOrder({ ...pickup({ id: "table0002", orderNumber: "MC-2026-TAB2XXXX" }), orderType: "dine_in", tableId: "inside-5" })!,
    ];
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(container.querySelectorAll("[data-staff-order]")).toHaveLength(5));
    expect(alerts.notify).toHaveBeenCalledTimes(1);
    expect(alerts.notify).toHaveBeenCalledWith(1);
    expect(container.querySelector('[data-staff-order="MC-2026-PIC2XXXX"]')!.getAttribute("data-flash")).toBe("yes");
  });

  it("Arabic and English", async () => {
    for (const l of ["ar", "en"] as const) {
      locale = l;
      const { TodayOrders } = await import("@/features/staff/today-orders");
      render(<TodayOrders alerts={{ notify: vi.fn(), soundReady: true, enableSound: vi.fn(), visible: true, unseen: 0 }} sentHere={{ current: new Set() }} onSignedOut={vi.fn()} onNewCount={vi.fn()} />);
      await screen.findByText(UI_TRANSLATIONS_SEED[l]["staffApp.tab.orders"]);
      expect(screen.getAllByText(UI_TRANSLATIONS_SEED[l]["staffApp.action.ready"]).length).toBeGreaterThan(0);
      cleanup();
    }
  });
});

describe("the staff screen shell", () => {
  it("three tabs; one sound for all; every tab stays mounted; the tab is kept on the device", () => {
    const app = read("src/features/staff/staff-app.tsx");
    expect(app.match(/useWorkAlerts\(\)/g)).toHaveLength(1);
    expect(app).toContain("<WaiterTables onSignedOut={onSignedOut} alerts={alerts} sentHere={sentHere} />");
    expect(app).toContain("<TodayOrders onSignedOut={onSignedOut} alerts={alerts} sentHere={sentHere} onNewCount={setNewCount} />");
    expect(app).toContain('hidden={tab !== "tables"}');
    expect(app).toContain('hidden={tab !== "orders"}');
    expect(app).toContain('STAFF_TAB_KEY = "mishkat-staff-tab"');
    expect(app).toContain('role="tablist"');
    expect(read("src/features/staff/staff-screen.tsx")).toContain("device={state.device}");
    // Couriers keep their own screen with the personal code.
    expect(read("src/features/staff/staff-screen.tsx")).toContain("<CourierDeliveries");
  });

  it("no Firestore from the staff device: everything through the server routes", () => {
    for (const f of ["src/features/staff/staff-app.tsx", "src/features/staff/today-orders.tsx"]) {
      expect(read(f), f).not.toMatch(/firebase\/firestore|getDb\(|onSnapshot|updateDoc/);
    }
  });
});

describe("admin: paid at the counter", () => {
  it("the order card names cash / card at the counter", () => {
    const card = read("src/features/admin/orders/order-card.tsx");
    expect(card).toContain('order.paidVia === "counter_card" ? "admin.payment.paidCounterCard" : "admin.payment.paidCounterCash"');
    expect(read("src/types/index.ts")).toContain('"cash_counter" | "counter_card"');
    expect(read("src/types/firestore.ts")).toContain('"cash_counter" | "counter_card"');
  });
});

describe("texts in three languages", () => {
  it.each(["he", "ar", "en"] as const)("%s", (l) => {
    const src = read("src/features/staff/staff-app.tsx") + read("src/features/staff/today-orders.tsx");
    const keys = new Set([...src.matchAll(/"(staffApp\.[a-zA-Z_.]+)"/g)].map((m) => m[1]!).filter((k) => !k.endsWith(".")));
    for (const s of ["new", "preparing", "ready", "out", "done", "cancelled"]) keys.add(`staffApp.stage.${s}`);
    for (const s of ["all", "new", "preparing", "ready", "done"]) keys.add(`staffApp.stageFilter.${s}`);
    for (const s of ["all", "dine_in", "pickup", "delivery"]) keys.add(`staffApp.filter.${s}`);
    for (const s of ["tables", "orders", "new"]) keys.add(`staffApp.tab.${s}`);
    for (const s of ["served", "paid", "ready", "picked_up"]) keys.add(`staffApp.action.${s}`);
    for (const s of ["online", "cash", "card"]) keys.add(`staffApp.paid.${s}`);
    expect(keys.size).toBeGreaterThan(35);
    for (const key of keys) expect(UI_TRANSLATIONS_SEED[l][key], `${l} ${key}`).toBeTruthy();
    for (const key of ["admin.payment.paidCounterCash", "admin.payment.paidCounterCard"]) expect(ADMIN_TRANSLATIONS[l][key], key).toBeTruthy();
  });
});
