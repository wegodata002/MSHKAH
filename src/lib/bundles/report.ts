import { money } from "@/lib/sales/sale-price";
import { countsAsSale } from "@/lib/catalog/popularity";
import { jerusalemDayBounds } from "@/lib/orders/time";

/**
 * Bundle sales report (Admin → Offers → Bundles → Sales report, Admin only): how many of each
 * bundle were sold in a date range. Pure: the route reads the orders and passes them in.
 *
 * Counted as sold: the same orders as "most popular" (countsAsSale): paid, or delivered; never a
 * cancelled, test, failed or refunded order. Each bundle in an order is one line on its products
 * (same `bundle.lineId`, the bundle's quantity on each product line).
 */

export const MAX_REPORT_DAYS = 92;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-01".."2026-12-02" (Israel days, both included) → [start, end) in UTC; null when invalid or longer than 92 days. */
export function reportRange(from: string, to: string): { start: Date; end: Date; days: number } | null {
  if (!DAY.test(from) || !DAY.test(to)) return null;
  const noon = (day: string) => {
    const [y, m, d] = day.split("-").map(Number) as [number, number, number];
    const date = new Date(Date.UTC(y, m - 1, d, 12));
    // "2026-02-31" rolls over: not a real day.
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
  };
  const a = noon(from);
  const b = noon(to);
  if (!a || !b || a.getTime() > b.getTime()) return null;
  const days = Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
  if (days > MAX_REPORT_DAYS) return null;
  return { start: jerusalemDayBounds(a).start, end: jerusalemDayBounds(b).end, days };
}

/** An order as the report reads it (only these fields are read from the database). */
export type ReportOrder = {
  status?: unknown;
  paymentStatus?: unknown;
  isTestOrder?: unknown;
  items?: ReadonlyArray<{
    quantity?: unknown;
    price?: unknown;
    basePrice?: unknown;
    bundle?: { lineId?: unknown; bundleId?: unknown; name?: unknown; price?: unknown; regularPrice?: unknown } | null;
  }> | null;
};

export type BundleReportRow = {
  bundleId: string;
  /** The name saved on the last order (for a bundle deleted since). */
  savedName: string;
  /** Bundles sold. */
  sold: number;
  /** Orders with this bundle. */
  orders: number;
  /** Bundle price × sold. */
  revenue: number;
  /** Add-ons paid on top (size, milk, …). */
  addons: number;
  /** What customers saved vs. the products bought separately. */
  saved: number;
};

export type BundleReport = {
  rows: BundleReportRow[];
  /** `orders` here: orders with at least one bundle (not the sum of the rows). */
  totals: Omit<BundleReportRow, "bundleId" | "savedName">;
  /** All the orders counted as sold in the range (with or without bundles). */
  ordersCounted: number;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v));

export function bundleSalesReport(orders: readonly ReportOrder[]): BundleReport {
  const byId = new Map<string, BundleReportRow>();
  let ordersCounted = 0;
  let ordersWithBundles = 0;
  for (const order of orders) {
    if (!countsAsSale(order as Parameters<typeof countsAsSale>[0])) continue;
    ordersCounted += 1;
    // One entry per bundle in this order (its lineId), with the add-ons of all its products.
    const lines = new Map<string, { bundleId: string; name: string; qty: number; price: number; regular: number; addons: number }>();
    for (const item of order.items ?? []) {
      const b = item?.bundle;
      if (!b || typeof b.bundleId !== "string" || !b.bundleId || typeof b.lineId !== "string" || !b.lineId) continue;
      const qty = Math.floor(num(item.quantity));
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const key = b.lineId;
      const line = lines.get(key) ?? {
        bundleId: b.bundleId,
        name: typeof b.name === "string" ? b.name : "",
        qty,
        price: Number.isFinite(num(b.price)) ? num(b.price) : 0,
        regular: Number.isFinite(num(b.regularPrice)) ? num(b.regularPrice) : 0,
        addons: 0,
      };
      const extra = num(item.price) - num(item.basePrice);
      if (Number.isFinite(extra) && extra > 0) line.addons += extra * qty;
      lines.set(key, line);
    }
    if (lines.size > 0) ordersWithBundles += 1;
    const seen = new Set<string>();
    for (const line of lines.values()) {
      const row = byId.get(line.bundleId) ?? { bundleId: line.bundleId, savedName: "", sold: 0, orders: 0, revenue: 0, addons: 0, saved: 0 };
      if (line.name) row.savedName = line.name;
      row.sold += line.qty;
      row.revenue += line.price * line.qty;
      row.addons += line.addons;
      row.saved += Math.max(0, line.regular - line.price) * line.qty;
      if (!seen.has(line.bundleId)) {
        row.orders += 1;
        seen.add(line.bundleId);
      }
      byId.set(line.bundleId, row);
    }
  }
  const rows = [...byId.values()]
    .map((r) => ({ ...r, revenue: money(r.revenue), addons: money(r.addons), saved: money(r.saved) }))
    .sort((a, b) => b.sold - a.sold || b.revenue - a.revenue || a.bundleId.localeCompare(b.bundleId));
  const totals = rows.reduce(
    (t, r) => ({ sold: t.sold + r.sold, orders: t.orders + r.orders, revenue: money(t.revenue + r.revenue), addons: money(t.addons + r.addons), saved: money(t.saved + r.saved) }),
    { sold: 0, orders: 0, revenue: 0, addons: 0, saved: 0 }
  );
  // An order with two different bundles is one order in the total.
  return { rows, totals: { ...totals, orders: ordersWithBundles }, ordersCounted };
}

export type ReportPreset = "today" | "7d" | "30d" | "month";
export const REPORT_PRESETS: readonly ReportPreset[] = ["today", "7d", "30d", "month"];

/** `today` ("2026-12-02", Israel) → the preset's first and last day (both included). */
export function presetRange(preset: ReportPreset, today: string): { from: string; to: string } {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const day = (offset: number) => new Date(Date.UTC(y, m - 1, d - offset)).toISOString().slice(0, 10);
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: day(6), to: today };
  if (preset === "30d") return { from: day(29), to: today };
  return { from: `${today.slice(0, 7)}-01`, to: today };
}
