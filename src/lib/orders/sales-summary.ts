import type { Order, Product } from "@/types";
import { isTestOrder, operationalStatusOf } from "@/lib/orders/status";
import { jerusalemDayBounds } from "@/lib/orders/time";
import { paidRevenue, periodBounds, within, type VerifiedPayment } from "@/lib/orders/dashboard";
import { isAwaitingSitePayment, isUnpaidOrder } from "@/lib/orders/payment-state";

/**
 * Admin → Dashboard numbers, all by the same payment rule as the orders page's "Revenue · paid"
 * (lib/orders/dashboard → paidRevenue): by when it was paid, Israel time, without cancelled / test
 * orders, net of refunds. "Not paid" is counted apart, by when the order was placed.
 */

const round = (value: number) => Math.round(value * 100) / 100;

export type MoneyCount = { amount: number; count: number };

export type DashboardSales = {
  today: MoneyCount;
  month: MoneyCount;
  unpaidToday: MoneyCount;
  unpaidMonth: MoneyCount;
  /** Orders placed today (not cancelled, not test). */
  ordersToday: number;
  /**
   * Site card orders the customer did not finish paying (any date): left out of everything above,
   * shown apart (Admin → "Unfinished orders").
   */
  unfinishedCard: MoneyCount;
};

export function dashboardSales(allOrders: Order[], payments: VerifiedPayment[], now = new Date()): DashboardSales {
  const unfinished = allOrders.filter((o) => isAwaitingSitePayment(o));
  const orders = allOrders.filter((o) => !isAwaitingSitePayment(o));
  const today = periodBounds("today", now);
  const month = periodBounds("month", now);
  const paidOnRecord = new Set(payments.filter((p) => p.status === "paid").map((p) => p.orderId));
  const sum = (list: Order[], amount: (o: Order) => number): MoneyCount => ({
    amount: round(list.reduce((s, o) => s + amount(o), 0)),
    count: list.length,
  });

  const paid = orders.flatMap((order) => {
    const p = paidRevenue(order, payments);
    return p && p.net > 0 ? [{ order, ...p }] : [];
  });
  const paidIn = (bounds: ReturnType<typeof periodBounds>) => paid.filter((p) => within(p.paidAt, bounds));
  const paidToday = paidIn(today);
  const paidMonth = paidIn(month);

  const unpaid = orders.filter((o) => isUnpaidOrder(o) && !paidOnRecord.has(o.id));
  const unpaidIn = (bounds: ReturnType<typeof periodBounds>) => unpaid.filter((o) => within(o.createdAt, bounds));

  return {
    today: { amount: round(paidToday.reduce((s, p) => s + p.net, 0)), count: paidToday.length },
    month: { amount: round(paidMonth.reduce((s, p) => s + p.net, 0)), count: paidMonth.length },
    unpaidToday: sum(unpaidIn(today), (o) => Number(o.total) || 0),
    unpaidMonth: sum(unpaidIn(month), (o) => Number(o.total) || 0),
    ordersToday: orders.filter(
      (o) => !isTestOrder(o) && operationalStatusOf(o) !== "cancelled" && within(o.createdAt, today)
    ).length,
    unfinishedCard: sum(unfinished, (o) => Number(o.total) || 0),
  };
}

/** "YYYY-MM-DD" of a moment, Israel time. */
function jerusalemDayOf(value: string | Date): string | null {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return jerusalemDayBounds(date).day;
}

export type DayPoint = { day: string; sales: number; orders: number };

/**
 * The last `days` days (Israel time, oldest first): money paid that day, and orders placed that day
 * (not cancelled, not test).
 */
export function salesByDay(orders: Order[], payments: VerifiedPayment[], now = new Date(), days = 7): DayPoint[] {
  const todayStart = jerusalemDayBounds(now).start.getTime();
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    // Noon of each day avoids a summer-time shift moving it to the next / previous day.
    keys.push(jerusalemDayBounds(new Date(todayStart - i * 86_400_000 + 12 * 3_600_000)).day);
  }
  const points = new Map(keys.map((day) => [day, { day, sales: 0, orders: 0 }]));
  for (const order of orders) {
    const paid = paidRevenue(order, payments);
    if (paid && paid.net > 0) {
      const point = points.get(jerusalemDayOf(paid.paidAt) ?? "");
      if (point) point.sales = round(point.sales + paid.net);
    }
    if (!isTestOrder(order) && operationalStatusOf(order) !== "cancelled" && !isAwaitingSitePayment(order)) {
      const point = points.get(jerusalemDayOf(order.createdAt) ?? "");
      if (point) point.orders += 1;
    }
  }
  return keys.map((day) => points.get(day)!);
}

export type ProductSales = { productId: string; name: string; quantity: number; amount: number };
export type CategorySales = { categoryId: string; quantity: number; amount: number };

/**
 * What sold this month (Israel time), from the orders paid this month: products by quantity, and
 * categories by quantity (a product's category from the catalog; unknown products are left out of
 * the categories). Most first.
 */
export function paidMonthSales(
  orders: Order[],
  payments: VerifiedPayment[],
  products: Pick<Product, "id" | "categoryId">[],
  now = new Date()
): { products: ProductSales[]; categories: CategorySales[] } {
  const month = periodBounds("month", now);
  const categoryOf = new Map(products.map((p) => [p.id, p.categoryId]));
  const byProduct = new Map<string, ProductSales>();
  const byCategory = new Map<string, CategorySales>();
  for (const order of orders) {
    const paid = paidRevenue(order, payments);
    if (!paid || paid.net <= 0 || !within(paid.paidAt, month)) continue;
    for (const item of order.items ?? []) {
      const quantity = Number(item.quantity) || 0;
      if (!item.productId || quantity <= 0) continue;
      const amount = round((Number(item.price) || 0) * quantity);
      const row = byProduct.get(item.productId) ?? { productId: item.productId, name: item.productName ?? "", quantity: 0, amount: 0 };
      row.quantity += quantity;
      row.amount = round(row.amount + amount);
      byProduct.set(item.productId, row);
      const categoryId = categoryOf.get(item.productId);
      if (!categoryId) continue;
      const cat = byCategory.get(categoryId) ?? { categoryId, quantity: 0, amount: 0 };
      cat.quantity += quantity;
      cat.amount = round(cat.amount + amount);
      byCategory.set(categoryId, cat);
    }
  }
  const most = <T extends { quantity: number; amount: number }>(a: T, b: T) => b.quantity - a.quantity || b.amount - a.amount;
  return { products: [...byProduct.values()].sort(most), categories: [...byCategory.values()].sort(most) };
}
