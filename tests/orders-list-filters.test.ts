import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Order } from "@/types";
import { mapOrder } from "@/lib/mappers";
import {
  countByKind,
  isDay,
  jerusalemBoundsOfDay,
  jerusalemToday,
  matchesPaymentFilter,
  orderPaymentKind,
  paidDocsByOrder,
  matchesEnteredBy,
  matchesOrderDate,
  matchesOrderKind,
  normalizeRange,
  orderDateBounds,
  orderEnteredBy,
  orderKind,
  shiftDay,
} from "@/lib/orders/list-filters";

/**
 * Admin → Orders: date filter (today / yesterday / 7 days / pick a day or a range, Israel time, by
 * when the order was placed) and where the order came from (table / pickup / delivery chips, and
 * who entered it: the customer on the site or staff).
 */

const at = (iso: string) => ({ createdAt: iso }) as Pick<Order, "createdAt">;
// 2026-12-15 10:00 Israel (UTC+2 in winter).
const NOW = new Date("2026-12-15T08:00:00.000Z");

describe("days", () => {
  it("checks, shifts and orders days", () => {
    expect(isDay("2026-12-01")).toBe(true);
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("")).toBe(false);
    expect(shiftDay("2026-12-01", -1)).toBe("2026-11-30");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(normalizeRange("2026-12-10", "")).toEqual({ from: "2026-12-10", to: "2026-12-10" });
    expect(normalizeRange("2026-12-12", "2026-12-10")).toEqual({ from: "2026-12-10", to: "2026-12-12" });
    expect(normalizeRange("", "")).toBeNull();
  });

  it("today is the Israel calendar day (just after midnight in Israel = still the previous day in UTC)", () => {
    expect(jerusalemToday(new Date("2026-12-14T22:30:00.000Z"))).toBe("2026-12-15");
  });

  it("a day runs midnight to midnight, Israel time (winter and summer)", () => {
    const winter = jerusalemBoundsOfDay("2026-12-14");
    expect(winter.start.toISOString()).toBe("2026-12-13T22:00:00.000Z");
    expect(winter.end.toISOString()).toBe("2026-12-14T22:00:00.000Z");
    const summer = jerusalemBoundsOfDay("2026-07-01");
    expect(summer.start.toISOString()).toBe("2026-06-30T21:00:00.000Z");
  });
});

describe("date filter", () => {
  it("today / yesterday / 7 days / all", () => {
    const today = orderDateBounds({ kind: "today" }, NOW);
    const yesterday = orderDateBounds({ kind: "yesterday" }, NOW);
    const week = orderDateBounds({ kind: "week" }, NOW);
    // 00:30 on the 15th in Israel is today, not yesterday.
    expect(matchesOrderDate(at("2026-12-14T22:30:00.000Z"), today)).toBe(true);
    expect(matchesOrderDate(at("2026-12-14T22:30:00.000Z"), yesterday)).toBe(false);
    expect(matchesOrderDate(at("2026-12-14T21:30:00.000Z"), yesterday)).toBe(true);
    expect(matchesOrderDate(at("2026-12-09T08:00:00.000Z"), week)).toBe(true);
    expect(matchesOrderDate(at("2026-12-08T08:00:00.000Z"), week)).toBe(false);
    expect(orderDateBounds({ kind: "all" }, NOW)).toBeNull();
    expect(matchesOrderDate(at("2020-01-01T00:00:00.000Z"), null)).toBe(true);
  });

  it("one picked day, and a range (from–to, either order)", () => {
    const day = orderDateBounds({ kind: "range", from: "2026-12-10", to: "" }, NOW);
    expect(matchesOrderDate(at("2026-12-10T20:00:00.000Z"), day)).toBe(true);
    expect(matchesOrderDate(at("2026-12-10T22:30:00.000Z"), day)).toBe(false); // 00:30 on the 11th
    const range = orderDateBounds({ kind: "range", from: "2026-12-12", to: "2026-12-10" }, NOW);
    expect(matchesOrderDate(at("2026-12-09T23:00:00.000Z"), range)).toBe(true); // 01:00 on the 10th
    expect(matchesOrderDate(at("2026-12-12T21:59:00.000Z"), range)).toBe(true);
    expect(matchesOrderDate(at("2026-12-12T22:00:00.000Z"), range)).toBe(false);
  });

  it("an order without a valid time is left out of a dated filter", () => {
    expect(matchesOrderDate(at(""), orderDateBounds({ kind: "today" }, NOW))).toBe(false);
  });
});

describe("where the order came from", () => {
  const waiterTable = { orderType: "dine_in", source: "waiter" } as const;
  const qrTable = { orderType: "dine_in" } as const;
  const counterPickup = { orderType: "pickup", source: "waiter" } as const;
  const sitePickup = { orderType: "pickup" } as const;
  const delivery = { orderType: "delivery" } as const;
  const legacy = {} as Pick<Order, "orderType" | "source">;

  it("kinds: older orders without a type are pickup", () => {
    expect(orderKind(qrTable)).toBe("dine_in");
    expect(orderKind(delivery)).toBe("delivery");
    expect(orderKind(legacy)).toBe("pickup");
    expect(matchesOrderKind(legacy, "pickup")).toBe(true);
    expect(matchesOrderKind(delivery, "all")).toBe(true);
  });

  it("a table QR order is a table order entered by the customer on the site", () => {
    expect(orderKind(qrTable)).toBe("dine_in");
    expect(orderEnteredBy(qrTable)).toBe("customer");
    expect(orderEnteredBy(waiterTable)).toBe("staff");
    expect(orderEnteredBy(counterPickup)).toBe("staff");
    expect(matchesEnteredBy(sitePickup, "customer")).toBe(true);
    expect(matchesEnteredBy(sitePickup, "staff")).toBe(false);
    expect(matchesEnteredBy(waiterTable, "all")).toBe(true);
  });

  it("counts each kind for the chips", () => {
    expect(countByKind([waiterTable, qrTable, counterPickup, sitePickup, delivery, legacy])).toEqual({
      all: 6,
      dine_in: 2,
      pickup: 3,
      delivery: 1,
    });
  });

  it("the admin reads who entered the order (source) from the saved order", () => {
    const base = {
      id: "o1",
      orderNumber: "1001",
      customerId: "guest",
      customerName: "x",
      items: [],
      status: "pending",
      subtotal: 10,
      discount: 0,
      delivery: 0,
      total: 10,
      paymentMethod: "cash",
      notes: "",
      createdAt: { toDate: () => NOW, seconds: NOW.getTime() / 1000, nanoseconds: 0 },
    } as unknown as Parameters<typeof mapOrder>[0];
    expect(mapOrder({ ...base, source: "waiter" } as typeof base).source).toBe("waiter");
    expect(mapOrder(base).source).toBeUndefined();
  });
});

describe("how it was paid", () => {
  type P = Parameters<typeof orderPaymentKind>[0];
  const hyp: P = { paymentStatus: "paid", paymentMethod: "card", paymentProvider: "HYP" };
  const waiterCash: P = { paymentStatus: "paid", paymentMethod: "cash", paidVia: "waiter_cash" };
  const counterCard: P = { paymentStatus: "paid", paymentMethod: "cash", paidVia: "counter_card" };
  const oldCashPaid: P = { paymentStatus: "paid", paymentMethod: "cash" };
  const unpaid: P = { paymentStatus: "pending", paymentMethod: "cash" };

  it("splits like the revenue card: site card, counter, waiter, courier; otherwise the payment state", () => {
    expect(orderPaymentKind(hyp)).toBe("online");
    expect(orderPaymentKind(waiterCash)).toBe("waiterCash");
    expect(orderPaymentKind(counterCard)).toBe("counterCard");
    expect(orderPaymentKind({ paymentStatus: "paid", paidVia: "courier_cash" })).toBe("courierCash");
    expect(orderPaymentKind(oldCashPaid)).toBe("counterCash");
    expect(orderPaymentKind(unpaid)).toBe("pending");
    expect(orderPaymentKind({ paymentStatus: "failed", paymentProvider: "HYP" })).toBe("failed");
    expect(orderPaymentKind({ ...hyp, paymentStatus: "refunded" })).toBe("refunded");
  });

  it("a verified site payment record counts as card on the site", () => {
    const docs = paidDocsByOrder([
      { orderId: "a", status: "paid", provider: "HYP" },
      { orderId: "b", status: "failed", provider: "HYP" },
    ]);
    expect(orderPaymentKind({ paymentStatus: "pending" }, docs.get("a"))).toBe("online");
    expect(orderPaymentKind({ paymentStatus: "pending" }, docs.get("b"))).toBe("pending");
  });

  it("the filter: all, paid (any method), one method, or a state", () => {
    expect(matchesPaymentFilter("online", "all")).toBe(true);
    expect(matchesPaymentFilter("online", "paid")).toBe(true);
    expect(matchesPaymentFilter("pending", "paid")).toBe(false);
    expect(matchesPaymentFilter("waiterCash", "waiterCash")).toBe(true);
    expect(matchesPaymentFilter("waiterCash", "counterCash")).toBe(false);
    expect(matchesPaymentFilter("pending", "pending")).toBe(true);
  });
});

describe("orders page", () => {
  const page = readFileSync(resolve(__dirname, "../src/features/admin/orders-admin.tsx"), "utf8");
  const tr = readFileSync(resolve(__dirname, "../src/data/admin-translations.ts"), "utf8");

  it("has yesterday and pick-a-date, the kind chips and the entered-by filter", () => {
    const bar = readFileSync(resolve(__dirname, "../src/features/admin/orders/orders-filter-bar.tsx"), "utf8");
    const picker = readFileSync(resolve(__dirname, "../src/features/admin/orders/order-date-picker.tsx"), "utf8");
    expect(page).toContain("<OrdersFilterBar");
    expect(bar).toContain("data-orders-kind-chips");
    expect(bar).toContain("data-orders-entered-by");
    expect(bar).toContain("data-orders-payment");
    expect(bar).toContain("PAYMENT_BUCKETS");
    expect(picker).toContain('"yesterday"');
    expect(picker).toContain("data-orders-range-from");
    expect(readFileSync(resolve(__dirname, "../src/features/admin/orders/order-card.tsx"), "utf8")).toContain("data-paid-with");
  });

  it("every new text is in Hebrew, Arabic and English", () => {
    for (const key of [
      "admin.orders.otherDatesActive",
      "admin.orders.date.pick",
      "admin.orders.date.from",
      "admin.orders.date.to",
      "admin.orders.date.prevDay",
      "admin.orders.date.nextDay",
      "admin.orders.date.clear",
      "admin.orders.date.hint",
      "admin.orders.filter.enteredBy",
      "admin.orders.enteredBy.all",
      "admin.orders.enteredBy.customer",
      "admin.orders.enteredBy.staff",
      "admin.orders.kind.all",
      "admin.orders.kind.dine_in",
      "admin.orders.kind.pickup",
      "admin.orders.kind.delivery",
      "admin.orders.payFilter.paidAll",
      "admin.orders.paidWith",
    ]) {
      expect(tr.split(`"${key}":`).length - 1, key).toBe(3);
    }
  });
});
