import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * fix/admin-mark-delivered-close-day: "Mark delivered too?" after "Paid" on a ready table / pickup
 * order, and "Close ready orders" (the admin only): paid ready orders of any day closed as delivered,
 * unpaid ones left open and listed apart, every close logged (who, when, how many).
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string) => ADMIN_TRANSLATIONS[locale][key] ?? UI_TRANSLATIONS_SEED[locale][key] ?? key;
  return { useT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});
const fetchMock = vi.fn();
vi.mock("@/lib/auth/client-admin-fetch", () => ({ clientAdminFetch: (...args: unknown[]) => fetchMock(...args) }));

const lib = await import("@/lib/orders/close-ready");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  locale = "he";
});

const ready = (id: string, extra: Partial<import("@/lib/orders/close-ready").CloseReadyInput> = {}) => ({
  id,
  orderNumber: `MC-2026-${id.toUpperCase()}`,
  orderType: "pickup",
  status: "ready",
  total: 40,
  paymentMethod: "cash",
  readyAt: "2026-12-17T08:00:00.000Z",
  ...extra,
});

describe("close ready orders: the list", () => {
  it("paid ones to close, unpaid ones apart; not ready / test / site card never paid left out", () => {
    const { toClose, unpaid } = lib.splitCloseReady([
      ready("paid0001", { paymentStatus: "paid", paidVia: "cash_counter" }),
      ready("unpaid01"),
      ready("old00001", { paymentStatus: "paid", orderType: "dine_in", readyAt: "2026-12-15T09:00:00.000Z" }),
      ready("notready", { status: "preparing", paymentStatus: "paid" }),
      ready("test0001", { paymentStatus: "paid", isTestOrder: true }),
      ready("sitecard", { paymentProvider: "HYP", paymentMethod: "card", paymentStatus: "pending" }),
    ]);
    expect(toClose.map((o) => o.id)).toEqual(["old00001", "paid0001"]); // older days first
    expect(unpaid.map((o) => o.id)).toEqual(["unpaid01"]);
    expect(toClose[1]).toMatchObject({ type: "pickup", total: 40, paid: true, paidVia: "cash_counter" });
    expect(unpaid[0]).toMatchObject({ paid: false, paidVia: null });
  });

  it("a verified payment record counts as paid (HYP confirmed, the order lagged)", () => {
    const order = ready("lagging1", { paymentProvider: "HYP", paymentMethod: "card", paymentStatus: "pending" });
    const { toClose } = lib.splitCloseReady([order], new Set(["lagging1"]));
    expect(toClose.map((o) => o.id)).toEqual(["lagging1"]);
    expect(toClose[0]!.paidVia).toBe("online");
  });
});

describe("close ready orders: one order (checked again on the server)", () => {
  it("delivered, with who and the close's id", () => {
    expect(lib.decideCloseReady(ready("a1", { paymentStatus: "paid" }), new Set(), "owner@x.com", "close123")).toEqual({
      ok: true,
      patch: { status: "delivered", deliveredAt: "now", completedAt: "now", closedBy: "owner@x.com", closedAt: "now", closedInDayClose: "close123" },
    });
  });

  it("refused: no longer ready, not paid, test order", () => {
    expect(lib.decideCloseReady(ready("a1", { status: "delivered", paymentStatus: "paid" }), new Set(), "x", "c")).toEqual({ ok: false, code: "NOT_READY" });
    expect(lib.decideCloseReady(ready("a1"), new Set(), "x", "c")).toEqual({ ok: false, code: "NOT_PAID" });
    expect(lib.decideCloseReady(ready("a1", { paymentStatus: "paid", isTestOrder: true }), new Set(), "x", "c")).toEqual({ ok: false, code: "TEST_ORDER" });
    expect(lib.decideCloseReady(ready("a1"), new Set(["a1"]), "x", "c").ok).toBe(true);
  });
});

describe("close ready orders: the server", () => {
  function fakeDb(orders: Record<string, Record<string, unknown>>, payments: Record<string, unknown>[] = []) {
    const updates: { id: string; data: Record<string, unknown> }[] = [];
    const logs: Record<string, unknown>[] = [];
    const db = {
      collection(name: string) {
        if (name === "orderDayCloses") return { doc: () => ({ id: "close0001", set: async (data: Record<string, unknown>) => void logs.push(data) }) };
        if (name === "payments") {
          return { where: (_f: string, _op: string, ids: string[]) => ({ get: async () => ({ docs: payments.filter((p) => ids.includes(p.orderId as string)).map((p) => ({ data: () => p })) }) }) };
        }
        return {
          doc: (id: string) => ({ id, path: id }),
          where: () => ({ limit: () => ({ get: async () => ({ docs: Object.entries(orders).map(([id, data]) => ({ id, data: () => data })) }) }) }),
        };
      },
      async runTransaction<T>(fn: (tx: unknown) => Promise<T>) {
        return fn({
          get: async (ref: { id: string }) => ({ id: ref.id, exists: ref.id in orders, data: () => orders[ref.id] }),
          update: (ref: { id: string }, data: Record<string, unknown>) => void updates.push({ id: ref.id, data }),
        });
      },
    };
    return { db: db as unknown as import("firebase-admin/firestore").Firestore, updates, logs };
  }

  it("closes the paid ones, skips the rest, and logs who / how many / which", async () => {
    const store = await import("@/lib/orders/admin/close-ready");
    const fake = fakeDb(
      {
        paid0001: ready("paid0001", { paymentStatus: "paid", total: 30 }),
        card0001: ready("card0001", { paymentProvider: "HYP", paymentMethod: "card", paymentStatus: "pending", total: 25.5 }),
        unpaid01: ready("unpaid01"),
        gone0001: ready("gone0001", { status: "delivered", paymentStatus: "paid" }),
      },
      [{ orderId: "card0001", status: "paid" }]
    );
    const result = await store.closeReadyOrders(fake.db, {
      orderIds: ["paid0001", "card0001", "unpaid01", "gone0001", "missing1"],
      actor: { uid: "u1", email: "owner@x.com", name: "בעלים" },
    });
    expect(result).toMatchObject({ ok: true, closeId: "close0001", closed: 2, closedTotal: 55.5 });
    expect(result.skipped).toEqual([
      { id: "unpaid01", code: "NOT_PAID" },
      { id: "gone0001", code: "NOT_READY" },
      { id: "missing1", code: "ORDER_NOT_FOUND" },
    ]);
    expect(fake.updates.map((u) => u.id)).toEqual(["paid0001", "card0001"]);
    expect(fake.updates[0]!.data).toMatchObject({ status: "delivered", closedBy: "owner@x.com", closedInDayClose: "close0001" });
    expect(fake.logs).toHaveLength(1);
    expect(fake.logs[0]).toMatchObject({ byUid: "u1", byEmail: "owner@x.com", byName: "בעלים", requested: 5, closedCount: 2, closedTotal: 55.5, closedOrderIds: ["paid0001", "card0001"] });
  });

  it("the list from the server: every ready order, any day", async () => {
    const store = await import("@/lib/orders/admin/close-ready");
    const fake = fakeDb({ paid0001: ready("paid0001", { paymentStatus: "paid" }), unpaid01: ready("unpaid01") });
    const preview = await store.listCloseReady(fake.db);
    expect(preview.toClose.map((o) => o.id)).toEqual(["paid0001"]);
    expect(preview.unpaid.map((o) => o.id)).toEqual(["unpaid01"]);
  });

  it("the route: the admin only (role Admin), preview and close", () => {
    const route = read("src/app/api/admin/orders/close-ready/route.ts");
    expect(route).toContain("requireAdminOnly(request)");
    expect(route).toContain('body?.action === "preview"');
    expect(route).toContain('body?.action === "close"');
    expect(route).toContain("CLOSE_READY_LIMIT");
  });
});

describe("Close ready orders dialog", () => {
  const preview = {
    ok: true,
    toClose: lib.splitCloseReady([ready("paid0001", { paymentStatus: "paid", paidVia: "counter_card" })]).toClose,
    unpaid: lib.splitCloseReady([ready("unpaid01", { orderType: "delivery" })]).unpaid,
  };

  it("lists what closes and what stays open, then closes only the paid ones", async () => {
    fetchMock.mockImplementation(async (_path: string, body: { action: string }) =>
      body.action === "preview" ? { ok: true, status: 200, data: preview } : { ok: true, status: 200, data: { ok: true, closed: 1, skipped: [] } }
    );
    const { CloseReadyDialog } = await import("@/features/admin/orders/close-ready-dialog");
    const onClosed = vi.fn();
    render(<CloseReadyDialog open onClose={vi.fn()} onClosed={onClosed} />);
    await screen.findByText(ADMIN_TRANSLATIONS.he["admin.closeReady.toClose"].replace("{count}", "1"));
    expect(screen.getByText(ADMIN_TRANSLATIONS.he["admin.closeReady.unpaid"].replace("{count}", "1"))).toBeTruthy();
    const doc = document.body;
    expect(doc.querySelector('[data-close-ready-item="paid0001"]')!.textContent).toContain("אשראי בקופה");
    expect(doc.querySelector('[data-close-ready-item="unpaid01"]')!.textContent).toContain(ADMIN_TRANSLATIONS.he["admin.closeReady.notPaid"]);
    fireEvent.click(doc.querySelector("[data-close-ready-confirm]")!);
    await waitFor(() => expect(onClosed).toHaveBeenCalledWith({ closed: 1, skipped: 0 }));
    expect(fetchMock).toHaveBeenLastCalledWith("/api/admin/orders/close-ready", { action: "close", orderIds: ["paid0001"] });
  });

  it("nothing paid to close: the confirm button stays off", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, data: { ok: true, toClose: [], unpaid: preview.unpaid } });
    const { CloseReadyDialog } = await import("@/features/admin/orders/close-ready-dialog");
    render(<CloseReadyDialog open onClose={vi.fn()} onClosed={vi.fn()} />);
    await screen.findByText(ADMIN_TRANSLATIONS.he["admin.closeReady.unpaid"].replace("{count}", "1"));
    expect((document.body.querySelector("[data-close-ready-confirm]") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Mark delivered too?", () => {
  it("asked only for a ready table / pickup order", () => {
    expect(lib.shouldAskDeliveredAfterPaid({ orderType: "pickup", status: "ready" })).toBe(true);
    expect(lib.shouldAskDeliveredAfterPaid({ orderType: "dine_in", status: "ready" })).toBe(true);
    expect(lib.shouldAskDeliveredAfterPaid({ orderType: "delivery", status: "ready" })).toBe(false);
    expect(lib.shouldAskDeliveredAfterPaid({ orderType: "pickup", status: "preparing" })).toBe(false);
  });

  it("yes / no", async () => {
    const { DeliveredTooDialog } = await import("@/features/admin/orders/close-ready-dialog");
    const onAnswer = vi.fn();
    const order = { id: "o1", orderNumber: "MC-2026-AAAA1111", orderType: "dine_in", status: "ready" } as import("@/types").Order;
    render(<DeliveredTooDialog order={order} onAnswer={onAnswer} />);
    expect(document.body.querySelector("[data-delivered-too-body]")!.textContent).toContain("MC-2026-AAAA1111");
    fireEvent.click(document.body.querySelector('[data-delivered-too="yes"]')!);
    expect(onAnswer).toHaveBeenCalledWith(true);
  });

  it("the orders page: asked only from the card's 'Paid' (not from 'delivered → how was it paid'); the close button for the admin only", () => {
    const page = read("src/features/admin/orders-admin.tsx");
    expect(page).toContain("recordPayment(order, paidWith, { askDelivered: true })");
    expect(page).toContain("else void recordPayment(order, payment);");
    expect(page).toMatch(/user && isAdminRole\(user\.role\) && \(\s*<Button variant="outline" onClick=\{\(\) => setCloseReadyOpen\(true\)\}/);
  });

  it("every new word in he / ar / en", () => {
    const keys = Object.keys(ADMIN_TRANSLATIONS.he).filter((k) => k.startsWith("admin.closeReady.") || k.startsWith("admin.deliveredToo."));
    expect(keys.length).toBeGreaterThanOrEqual(21);
    for (const l of ["ar", "en"] as const) for (const k of keys) expect(ADMIN_TRANSLATIONS[l][k], `${l} ${k}`).toBeTruthy();
  });
});
