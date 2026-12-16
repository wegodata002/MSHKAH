import { OPERATIONAL_STATUSES, type OperationalOrderStatus } from "@/lib/orders/status";
import {
  ORDER_PAYMENT_FILTERS,
  isDay,
  type OrderDateFilter,
  type OrderKindFilter,
  type OrderPaymentFilter,
} from "@/lib/orders/list-filters";

/**
 * Links into Admin → Orders with its filters (from the dashboard cards, the revenue lines, the
 * recent orders, a chart day…): `?tab=&status=&payment=&date=&from=&to=&type=`. The page reads
 * them once and takes them out of the address (a refresh does not bring them back).
 */

export type OrdersTab = "active" | "history" | "all";
export type OrdersStatusFilter = OperationalOrderStatus | "all" | "overdue";
/** "month" = from the 1st of this month to today; a day = "YYYY-MM-DD" (with `to` for a range). */
export type OrdersDateLink = "today" | "yesterday" | "week" | "month" | "all" | { from: string; to?: string };

export type OrdersLink = {
  tab?: OrdersTab;
  status?: OrdersStatusFilter;
  payment?: OrderPaymentFilter;
  date?: OrdersDateLink;
  type?: OrderKindFilter;
};

export const ORDERS_LINK_KEYS = ["tab", "status", "payment", "date", "from", "to", "type"] as const;

const TABS: readonly OrdersTab[] = ["active", "history", "all"];
const STATUSES: readonly string[] = ["all", "overdue", ...OPERATIONAL_STATUSES];
const TYPES: readonly OrderKindFilter[] = ["all", "dine_in", "pickup", "delivery"];
const DATES = ["today", "yesterday", "week", "month", "all"] as const;

/** "?tab=all&payment=unpaid&date=all" (empty when there is nothing to set). */
export function ordersQuery(link: OrdersLink): string {
  const params = new URLSearchParams();
  if (link.tab) params.set("tab", link.tab);
  if (link.status && link.status !== "all") params.set("status", link.status);
  if (link.payment && link.payment !== "all") params.set("payment", link.payment);
  if (link.date) {
    if (typeof link.date === "string") params.set("date", link.date);
    else {
      params.set("from", link.date.from);
      if (link.date.to && link.date.to !== link.date.from) params.set("to", link.date.to);
    }
  }
  if (link.type && link.type !== "all") params.set("type", link.type);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export type ReadOrdersLink = {
  tab?: OrdersTab;
  status?: OrdersStatusFilter;
  payment?: OrderPaymentFilter;
  date?: OrderDateFilter;
  type?: OrderKindFilter;
};

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;

/** The filters a link sets (unknown values are ignored). `today` = "YYYY-MM-DD" in Israel. */
export function readOrdersLink(values: Partial<Record<(typeof ORDERS_LINK_KEYS)[number], string>>, today: string): ReadOrdersLink {
  const out: ReadOrdersLink = {};
  if (values.tab && (TABS as readonly string[]).includes(values.tab)) out.tab = values.tab as OrdersTab;
  if (values.status && STATUSES.includes(values.status)) out.status = values.status as OrdersStatusFilter;
  if (values.payment && (ORDER_PAYMENT_FILTERS as readonly string[]).includes(values.payment)) {
    out.payment = values.payment as OrderPaymentFilter;
  }
  if (values.type && (TYPES as readonly string[]).includes(values.type)) out.type = values.type as OrderKindFilter;
  if (values.from && isDay(values.from)) {
    const to = values.to && isDay(values.to) ? values.to : "";
    out.date = { kind: "range", from: values.from, to: to === values.from ? "" : to };
  } else if (values.date && (DATES as readonly string[]).includes(values.date)) {
    const date = values.date as (typeof DATES)[number];
    if (date === "month") {
      const from = monthStart(today);
      out.date = { kind: "range", from, to: from === today ? "" : today };
    } else out.date = { kind: date };
  }
  return out;
}
