import type { Order } from "@/types";
import { jerusalemDayBounds, jerusalemPeriodBounds, parseTimestamp } from "@/lib/orders/time";

/**
 * Admin → Orders list filters: the date (by when the order was placed, Israel time) and
 * where the order came from (table / pickup / delivery, and who entered it).
 */

/** "YYYY-MM-DD" days; `to` empty = the single day `from`. */
export type OrderDateFilter =
  | { kind: "today" }
  | { kind: "yesterday" }
  | { kind: "week" }
  | { kind: "all" }
  | { kind: "range"; from: string; to: string };

export type OrderKind = "dine_in" | "pickup" | "delivery";
export type OrderKindFilter = OrderKind | "all";
export type OrderEnteredBy = "customer" | "staff";
export type OrderEnteredByFilter = OrderEnteredBy | "all";

export const ORDER_KINDS: OrderKind[] = ["dine_in", "pickup", "delivery"];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: string | null | undefined): value is string {
  if (!value || !DAY_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Today in Israel, "YYYY-MM-DD". */
export function jerusalemToday(now = new Date()): string {
  return jerusalemDayBounds(now).day;
}

/** Start / end (exclusive) of an Israel calendar day. */
export function jerusalemBoundsOfDay(day: string): { start: Date; end: Date } {
  const [y, m, d] = day.split("-").map(Number);
  // Noon UTC is the same calendar day in Israel (UTC+2 / +3).
  const { start, end } = jerusalemDayBounds(new Date(Date.UTC(y, m - 1, d, 12)));
  return { start, end };
}

/** The day before / after ("2026-12-01", -1 → "2026-11-30"). */
export function shiftDay(day: string, by: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + by));
  return date.toISOString().slice(0, 10);
}

/** The range in order (from ≤ to); `to` empty or invalid = one day. */
export function normalizeRange(from: string, to: string): { from: string; to: string } | null {
  if (!isDay(from)) return isDay(to) ? { from: to, to } : null;
  if (!isDay(to)) return { from, to: from };
  return from <= to ? { from, to } : { from: to, to: from };
}

/** Bounds of the filter (end exclusive); null = every date. */
export function orderDateBounds(filter: OrderDateFilter, now = new Date()): { start: Date; end: Date } | null {
  switch (filter.kind) {
    case "all":
      return null;
    case "today":
      return jerusalemPeriodBounds("today", now);
    case "yesterday":
      return jerusalemPeriodBounds("yesterday", now);
    case "week":
      return jerusalemPeriodBounds("7d", now);
    case "range": {
      const range = normalizeRange(filter.from, filter.to);
      if (!range) return null;
      return { start: jerusalemBoundsOfDay(range.from).start, end: jerusalemBoundsOfDay(range.to).end };
    }
  }
}

export function matchesOrderDate(
  order: Pick<Order, "createdAt">,
  bounds: { start: Date; end: Date } | null
): boolean {
  if (!bounds) return true;
  const ms = parseTimestamp(order.createdAt);
  return ms != null && ms >= bounds.start.getTime() && ms < bounds.end.getTime();
}

/** Table / pickup / delivery. Older orders without a type count as pickup. */
export function orderKind(order: Pick<Order, "orderType">): OrderKind {
  return order.orderType === "dine_in" || order.orderType === "delivery" ? order.orderType : "pickup";
}

/** Entered by staff (waiter / counter screen) or by the customer on the site (incl. a table QR). */
export function orderEnteredBy(order: Pick<Order, "source">): OrderEnteredBy {
  return order.source === "waiter" ? "staff" : "customer";
}

export function matchesOrderKind(order: Pick<Order, "orderType">, filter: OrderKindFilter): boolean {
  return filter === "all" || orderKind(order) === filter;
}

export function matchesEnteredBy(order: Pick<Order, "source">, filter: OrderEnteredByFilter): boolean {
  return filter === "all" || orderEnteredBy(order) === filter;
}

/** How many orders of each kind (and in all), for the chips. */
export function countByKind(orders: Pick<Order, "orderType">[]): Record<OrderKindFilter, number> {
  const counts: Record<OrderKindFilter, number> = { all: orders.length, dine_in: 0, pickup: 0, delivery: 0 };
  for (const order of orders) counts[orderKind(order)] += 1;
  return counts;
}
