import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@/types";

/**
 * fix/dashboard-revenue: one payment rule for every revenue number (paid, by payment time, no
 * cancelled / test), every unpaid order counted (card payments not finished too), the orders page
 * cards on the list's date, "paid at the counter instead of card" for staff and the admin (logged),
 * a late card payment caught as a duplicate, and break-even on paid orders only.
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED[locale][key] ?? ADMIN_TRANSLATIONS[locale][key] ?? fallback ?? key;
  return { useT: () => t, useOptionalT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});

const { computeOrderDashboard, periodBounds } = await import("@/lib/orders/dashboard");
const { dashboardSales, salesByDay, paidMonthSales } = await import("@/lib/orders/sales-summary");
const { isUnpaidOrder, isUnpaidCardOrder, readPaymentLog } = await import("@/lib/orders/payment-state");
const { decidePickup, staffActions, toStaffOrder } = await import("@/lib/staff/today-orders");
const { decidePaid } = await import("@/lib/waiter/tables");
const { decidePaymentUpdate } = await import("@/lib/payments/hyp/decide");
const { salesInRange, computeBreakEven } = await import("@/lib/breakeven/compute");
const { jerusalemPeriodBounds } = await import("@/lib/orders/time");
const { orderDateBounds } = await import("@/lib/orders/list-filters");
const { PaymentReceivedDialog } = await import("@/features/admin/orders/payment-received-dialog");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");

afterEach(() => cleanup());

// 15/12/2026, 18:00 Israel time.
const NOW = new Date("2026-12-15T18:00:00+02:00");

function order(partial: Partial<Order> & { id: string }): Order {
  return {
    orderNumber: `MC-2026-${partial.id.toUpperCase()}`,
    customerId: "c",
    customerName: "דנה",
    items: [{ productId: "p1", productName: "קפה", quantity: 1, price: partial.total ?? 19 }],
    total: 19,
    status: "received",
    paymentStatus: "pending",
    createdAt: "2026-12-15T10:00:00+02:00",
    ...partial,
  } as Order;
}

// The 15/12 example: a ₪19 pickup paid by card on the site (not finished, handed over anyway — marked
// "prepared anyway" before fix/unfinished-card-orders-page) and a ₪96 table order (cash).
const hypPickup = order({ id: "39y7xxdy", total: 19, orderType: "pickup", status: "delivered", paymentMethod: "card", paymentProvider: "HYP", preparedUnpaid: true });
const table = order({ id: "table96", total: 96, orderType: "dine_in", status: "delivered", paymentMethod: "cash" });

describe("one revenue rule", () => {
  it("the 15/12 example: nothing paid → today's sales ₪0, not paid ₪115 · 2", () => {
    const sales = dashboardSales([hypPickup, table], [], NOW);
    expect(sales.today).toEqual({ amount: 0, count: 0 });
    expect(sales.month).toEqual({ amount: 0, count: 0 });
    expect(sales.unpaidToday).toEqual({ amount: 115, count: 2 });
    expect(sales.unpaidMonth).toEqual({ amount: 115, count: 2 });
    expect(sales.ordersToday).toBe(2);
  });

  it("counts by payment time, net of refunds, without cancelled / test orders", () => {
    const paidToday = order({ id: "a", total: 40, paymentStatus: "paid", paidAt: "2026-12-15T09:00:00+02:00", paidVia: "cash_counter" });
    const paidLastMonth = order({ id: "b", total: 30, paymentStatus: "paid", createdAt: "2026-11-30T20:00:00+02:00", paidAt: "2026-11-30T21:00:00+02:00" });
    const placedEarlierPaidToday = order({ id: "c", total: 25, paymentStatus: "paid", createdAt: "2026-12-14T20:00:00+02:00", paidAt: "2026-12-15T08:00:00+02:00" });
    const cancelled = order({ id: "d", total: 70, status: "cancelled", paymentStatus: "paid", paidAt: "2026-12-15T09:00:00+02:00" });
    const test = order({ id: "e", total: 80, isTestOrder: true, paymentStatus: "paid", paidAt: "2026-12-15T09:00:00+02:00" });
    const refunded = order({ id: "f", total: 50, paymentStatus: "paid", paidAt: "2026-12-03T09:00:00+02:00", paymentProvider: "HYP", paymentMethod: "card" });
    const payments = [{ orderId: "f", status: "paid", amount: 50, refundAmount: 20, provider: "HYP" }];
    const sales = dashboardSales([paidToday, paidLastMonth, placedEarlierPaidToday, cancelled, test, refunded], payments, NOW);
    expect(sales.today).toEqual({ amount: 65, count: 2 });
    expect(sales.month).toEqual({ amount: 95, count: 3 });
    expect(sales.unpaidToday.count).toBe(0);
  });

  it("the month period runs from the 1st (Israel time) to the end of today", () => {
    const bounds = jerusalemPeriodBounds("month", NOW);
    expect(bounds.start.toISOString()).toBe("2026-11-30T22:00:00.000Z");
    expect(bounds.end.toISOString()).toBe("2026-12-15T22:00:00.000Z");
    expect(periodBounds("all", NOW)).toBeNull();
  });

  it("the 7-day chart: money by the day it was paid, orders by the day they were placed", () => {
    const paid = order({ id: "a", total: 40, paymentStatus: "paid", createdAt: "2026-12-14T23:30:00+02:00", paidAt: "2026-12-15T00:10:00+02:00" });
    const days = salesByDay([paid, hypPickup], [], NOW);
    expect(days).toHaveLength(7);
    expect(days[6]).toEqual({ day: "2026-12-15", sales: 40, orders: 1 });
    expect(days[5]).toEqual({ day: "2026-12-14", sales: 0, orders: 1 });
    expect(days[0]!.day).toBe("2026-12-09");
  });

  it("popular products and top categories: from orders paid this month, most sold first", () => {
    const a = order({
      id: "a",
      total: 50,
      paymentStatus: "paid",
      paidAt: "2026-12-10T09:00:00+02:00",
      items: [
        { productId: "latte", productName: "לאטה", quantity: 2, price: 15 },
        { productId: "cake", productName: "עוגה", quantity: 1, price: 20 },
      ],
    });
    const b = order({ id: "b", total: 15, paymentStatus: "paid", paidAt: "2026-12-11T09:00:00+02:00", items: [{ productId: "latte", productName: "לאטה", quantity: 1, price: 15 }] });
    const unpaid = order({ id: "c", total: 90, items: [{ productId: "cake", productName: "עוגה", quantity: 9, price: 10 }] });
    const month = paidMonthSales([a, b, unpaid], [], [{ id: "latte", categoryId: "drinks" }, { id: "cake", categoryId: "sweets" }], NOW);
    expect(month.products.map((p) => [p.productId, p.quantity])).toEqual([["latte", 3], ["cake", 1]]);
    expect(month.categories.map((c) => [c.categoryId, c.quantity, c.amount])).toEqual([["drinks", 3, 45], ["sweets", 1, 20]]);
  });
});

describe("awaiting payment counts every unpaid order", () => {
  it("cash to collect and card payments not finished, split", () => {
    const stats = computeOrderDashboard([hypPickup, table], NOW, { payments: [] });
    expect(stats.pendingRevenue).toBe(115);
    expect(stats.pendingCount).toBe(2);
    expect(stats.pendingCash).toEqual({ amount: 96, count: 1 });
    expect(stats.pendingCard).toEqual({ amount: 19, count: 1 });
    expect(isUnpaidCardOrder(hypPickup)).toBe(true);
    expect(isUnpaidOrder({ ...hypPickup, paymentStatus: "failed" })).toBe(true);
    expect(isUnpaidOrder({ ...hypPickup, status: "cancelled" })).toBe(false);
    expect(isUnpaidOrder({ ...hypPickup, paymentStatus: "paid" })).toBe(false);
  });
});

describe("orders page cards follow the list's date", () => {
  const yesterdayReceived = order({ id: "y1", status: "received", createdAt: "2026-12-14T10:00:00+02:00" });
  const todayReceived = order({ id: "t1", status: "received" });
  const todayDelivered = order({ id: "t2", status: "delivered", deliveredAt: "2026-12-15T11:00:00+02:00" });
  const yesterdayDeliveredToday = order({ id: "y2", status: "delivered", createdAt: "2026-12-14T23:00:00+02:00", deliveredAt: "2026-12-15T00:30:00+02:00" });
  const all = [yesterdayReceived, todayReceived, todayDelivered, yesterdayDeliveredToday];

  it("today: only orders placed today, the stage cards too (as the list after a click)", () => {
    const stats = computeOrderDashboard(all, NOW, { bounds: orderDateBounds({ kind: "today" }, NOW), payments: [] });
    expect(stats.received).toBe(1);
    expect(stats.deliveredToday).toBe(1);
  });

  it("yesterday and every date", () => {
    const yesterday = computeOrderDashboard(all, NOW, { bounds: orderDateBounds({ kind: "yesterday" }, NOW), payments: [] });
    expect(yesterday.received).toBe(1);
    expect(yesterday.deliveredToday).toBe(1);
    const every = computeOrderDashboard(all, NOW, { bounds: null, payments: [] });
    expect(every.received).toBe(2);
    expect(every.deliveredToday).toBe(2);
  });

  it("a picked date range; overdue stays live whatever the date", () => {
    const range = orderDateBounds({ kind: "range", from: "2026-12-14", to: "2026-12-14" }, NOW);
    const stuck = order({ id: "old", status: "preparing", createdAt: "2026-12-10T10:00:00+02:00", preparationStartedAt: "2026-12-10T10:05:00+02:00" });
    const stats = computeOrderDashboard([...all, stuck], NOW, { bounds: range, payments: [] });
    expect(stats.received).toBe(1);
    expect(stats.preparing).toBe(0);
    // Live: every late active order (yesterday's, today's and the one from the 10th), whatever the date.
    expect(stats.overdue).toBe(3);
  });
});

describe("paid at the counter instead of card", () => {
  // A site card order never paid (not prepared anyway): it moves on only with a counter payment.
  const staffInput = { ...hypPickup, preparedUnpaid: undefined, status: "ready" } as never;

  it("staff screen: a card order not finished can be paid at the counter, flagged and logged", () => {
    const view = toStaffOrder(staffInput)!;
    expect(view.awaitingOnlinePayment).toBe(true);
    expect(staffActions(view)).toContain("paid");
    const decision = decidePickup(staffInput, "paid", "רנא", "card");
    expect(decision).toMatchObject({
      ok: true,
      paid: true,
      patch: { paymentStatus: "paid", paidVia: "counter_card", paidInsteadOfCard: true, paidBy: "רנא" },
      log: { action: "paid_instead_of_card", by: "רנא", via: "counter_card", amount: 19 },
    });
  });

  it("picked up while unpaid: cash / card at the counter in the same step, or 'without payment' logged", () => {
    const cash = decidePickup(staffInput, "picked_up", "רנא", "cash");
    expect(cash).toMatchObject({ ok: true, paid: true, patch: { status: "delivered", paymentStatus: "paid", paidVia: "cash_counter" } });
    // A site card order never paid: no hand-over without a payment (not silent, not "without payment").
    expect(decidePickup(staffInput, "picked_up", "רנא")).toMatchObject({ ok: false, code: "UNPAID_SITE_CARD" });
    expect(decidePickup(staffInput, "picked_up", "רנא", "none")).toMatchObject({ ok: false, code: "UNPAID_SITE_CARD" });
    // Cash on pickup handed over unpaid: allowed, logged.
    const cashOrder = { ...order({ id: "c2", total: 19, orderType: "pickup", status: "ready", paymentMethod: "cash" }) } as never;
    const none = decidePickup(cashOrder, "picked_up", "רנא", "none");
    expect(none).toMatchObject({ ok: true, paid: false, log: { action: "delivered_unpaid", by: "רנא", amount: 19 } });
    expect((none as { patch: Record<string, unknown> }).patch.paymentStatus).toBeUndefined();
  });

  it("cash order paid at the counter is a plain payment (not 'instead of card')", () => {
    const cash = decidePickup({ ...order({ id: "c1", orderType: "pickup", status: "ready", paymentMethod: "cash" }) } as never, "paid", "רנא", "cash");
    expect(cash).toMatchObject({ ok: true, log: { action: "paid" } });
    expect((cash as { patch: Record<string, unknown> }).patch.paidInsteadOfCard).toBeUndefined();
  });

  it("waiter at the table: a table card order can be paid at the table instead", () => {
    const tableCard = { ...order({ id: "tc", orderType: "dine_in", paymentMethod: "card", paymentProvider: "HYP" }) } as never;
    expect(decidePaid(tableCard, "cash", "סמר")).toMatchObject({
      ok: true,
      patch: { paidVia: "waiter_cash", paidInsteadOfCard: true },
      log: { action: "paid_instead_of_card", via: "waiter_cash" },
    });
  });

  it("the payment log reads back oldest first and skips bad rows", () => {
    const iso = (v: unknown) => (typeof v === "string" ? v : null);
    expect(
      readPaymentLog(
        [
          { action: "delivered_unpaid", at: "2026-12-15T12:00:00.000Z", by: "רנא" },
          { action: "nope", at: "2026-12-15T11:00:00.000Z" },
          { action: "paid_instead_of_card", at: "2026-12-15T13:00:00.000Z", by: "admin@x", via: "counter_card", amount: 19 },
          { action: "paid", by: "x" },
        ],
        iso
      ).map((r) => r.action)
    ).toEqual(["delivered_unpaid", "paid_instead_of_card"]);
  });
});

describe("a late card payment is a duplicate, not a second 'paid'", () => {
  const base = {
    payment: { id: "pay-1", orderId: "o1", amount: 19, status: "pending" },
    verified: true,
    resultCCode: "0",
    returnedAmount: "19.00",
    returnedOrder: "pay-1",
    transactionId: "4089",
  };

  it("paid at the counter, then the card goes through → mark_duplicate", () => {
    expect(
      decidePaymentUpdate({ ...base, order: { id: "o1", total: 19, status: "delivered", paymentStatus: "paid", paidVia: "cash_counter" } })
    ).toEqual({ action: "mark_duplicate" });
  });

  it("paid at the counter and the card failed / not verified / wrong amount → nothing to record", () => {
    const counterPaid = { id: "o1", total: 19, status: "delivered", paymentStatus: "paid", paidVia: "counter_card" };
    expect(decidePaymentUpdate({ ...base, order: counterPaid, resultCCode: "6" })).toEqual({ action: "already_processed", outcome: "paid" });
    expect(decidePaymentUpdate({ ...base, order: counterPaid, verified: false })).toEqual({ action: "already_processed", outcome: "paid" });
    expect(decidePaymentUpdate({ ...base, order: counterPaid, returnedAmount: "5.00" })).toEqual({ action: "already_processed", outcome: "paid" });
  });

  it("paid by an earlier card attempt (no counter payment) → already processed, as before", () => {
    expect(decidePaymentUpdate({ ...base, order: { id: "o1", total: 19, status: "received", paymentStatus: "paid" } })).toEqual({
      action: "already_processed",
      outcome: "paid",
    });
    expect(decidePaymentUpdate({ ...base, order: { id: "o1", total: 19, status: "received", paymentStatus: "pending" } })).toEqual({ action: "mark_paid" });
  });
});

describe("break-even counts paid orders only", () => {
  it("unpaid orders are left out; card fees follow how it was really paid", () => {
    const paid = order({ id: "a", total: 40, status: "delivered", paymentStatus: "paid", paidAt: "2026-12-10T09:00:00+02:00", paymentMethod: "card", paymentProvider: "HYP" });
    const unpaid = order({ id: "b", total: 96, status: "delivered", createdAt: "2026-12-10T09:00:00+02:00" });
    const cashInstead = order({ id: "c", total: 19, status: "delivered", paymentStatus: "paid", paidAt: "2026-12-10T10:00:00+02:00", paymentMethod: "card", paidVia: "cash_counter" });
    const sales = salesInRange([paid, unpaid, cashInstead], "2026-12-01", "2026-12-31");
    expect(sales.revenue).toBe(59);
    expect(sales.orders).toBe(2);
    const result = computeBreakEven({
      settings: { operatingDays: 26, vatBasis: "including", vatRate: 0.18, alertGap: 500 },
      fixed: [],
      variable: [],
      orders: [paid, unpaid, cashInstead],
      recipes: [],
      ingredients: [],
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(result.revenue).toBe(59);
  });
});

describe("delivered while unpaid: three answers", () => {
  it.each(["he", "ar", "en"] as const)("%s: cash / card at the counter / without payment, with the card note", (lang) => {
    locale = lang;
    const onAnswer = vi.fn();
    render(<PaymentReceivedDialog order={hypPickup} onAnswer={onAnswer} onClose={() => undefined} />);
    expect(screen.getByText(ADMIN_TRANSLATIONS[lang]["admin.orders.paymentReceived.cardNote"]!)).toBeTruthy();
    fireEvent.click(screen.getByText(ADMIN_TRANSLATIONS[lang]["admin.orders.paymentReceived.card"]!));
    fireEvent.click(screen.getByText(ADMIN_TRANSLATIONS[lang]["admin.orders.paymentReceived.none"]!));
    fireEvent.click(screen.getByText(ADMIN_TRANSLATIONS[lang]["admin.orders.paymentReceived.cash"]!));
    expect(onAnswer.mock.calls.map((c) => c[0])).toEqual(["card", "none", "cash"]);
    locale = "he";
  });

  it("a cash order: no card note", () => {
    render(<PaymentReceivedDialog order={table} onAnswer={() => undefined} onClose={() => undefined} />);
    expect(screen.queryByText(ADMIN_TRANSLATIONS.he["admin.orders.paymentReceived.cardNote"]!)).toBeNull();
  });
});

describe("texts in three languages", () => {
  const adminKeys = [
    "admin.orders.paymentReceived.cash",
    "admin.orders.paymentReceived.card",
    "admin.orders.paymentReceived.none",
    "admin.orders.paymentReceived.cardNote",
    "admin.orders.cardNotFinished",
    "admin.orders.markPaidInstead.cash",
    "admin.orders.markPaidInstead.card",
    "admin.orders.markCardPaid",
    "admin.orders.statsFollowDate",
    "admin.orders.revenue.pendingSplit",
    "admin.payment.paidInsteadOfCard",
    "admin.payment.duplicateBadge",
    "admin.payment.duplicateCard",
    "admin.payment.log",
    "admin.payment.logAction.paid",
    "admin.payment.logAction.paid_instead_of_card",
    "admin.payment.logAction.delivered_unpaid",
    "admin.payment.logAction.duplicate_card",
    "admin.payment.via.cash_counter",
    "admin.payment.via.counter_card",
    "admin.payment.via.waiter_cash",
    "admin.payment.via.waiter_card",
    "admin.payment.via.courier_cash",
    "admin.payment.via.courier_card",
    "admin.dashboard.monthRevenuePaid",
    "admin.dashboard.todaySalesPaid",
    "admin.dashboard.unpaidLine",
  ];
  const staffKeys = [
    "staffApp.payInsteadOfCard",
    "staffApp.cardNotFinished",
    "staffApp.pickedUpUnpaid",
    "staffApp.action.paidInsteadOfCard",
    "staffApp.pay.none",
    "staffApp.pay.confirmNone",
  ];
  it.each(["he", "ar", "en"] as const)("%s has every new text", (lang) => {
    for (const key of adminKeys) expect(ADMIN_TRANSLATIONS[lang][key], key).toBeTruthy();
    for (const key of staffKeys) expect(UI_TRANSLATIONS_SEED[lang][key], key).toBeTruthy();
  });
});
