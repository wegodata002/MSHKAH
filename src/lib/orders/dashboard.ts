import type { Order, PaymentStatus } from "@/types";
import {
  isActiveOrder,
  isTestOrder,
  operationalStatusOf,
  type OperationalOrderStatus,
} from "@/lib/orders/status";
import { jerusalemPeriodBounds, minutesBetween, parseTimestamp, type OrderStatsPeriod } from "@/lib/orders/time";
import { isCardMethod, isUnpaidOrder, withoutUnfinishedSitePayments } from "@/lib/orders/payment-state";
import { isOverdueOrder, isWaitingToClose } from "@/lib/orders/overdue";

export type { OrderStatsPeriod };

export type VerifiedPayment = {
  orderId: string;
  status?: string | null;
  amount?: number | null;
  paidAt?: string | null;
  refundAmount?: number | null;
  provider?: string | null;
};

export type OrderDashboardStats = {
  loaded: number;
  /** received / preparing / ready: orders in that stage right now (live, not period-based). */
  received: number;
  preparing: number;
  ready: number;
  deliveredToday: number;
  overdue: number;
  /** Ready, not late, but waiting long to be closed (a pickup not collected yet, or nobody tapped it). Live. */
  waitingToClose: number;
  /** Verified net revenue for the selected period. Null when payment data has not loaded. */
  todayRevenue: number | null;
  cashRevenue: number | null;
  cardRevenue: number | null;
  /** The same revenue by where it was taken (sums to todayRevenue). Null when payments have not loaded. */
  paymentBreakdown: Record<PaymentBucket, number> | null;
  /** Total of every order not paid yet (cash to collect + card payments not finished), created in the period. */
  pendingRevenue: number;
  /** Number of orders behind pendingRevenue. */
  pendingCount: number;
  /** pendingRevenue split: cash / pay at pickup, and card (site) orders still to collect. */
  pendingCash: { amount: number; count: number };
  pendingCard: { amount: number; count: number };
  averagePrepMinutes: number | null;
};

function uniqueOrders(orders: Order[]): Order[] {
  const seen = new Set<string>();
  return orders.filter((order) => {
    if (!order.id || seen.has(order.id)) return false;
    seen.add(order.id);
    return true;
  });
}

/** Israel-time bounds (end exclusive); null = every date. */
export type StatsBounds = { start: Date; end: Date } | null;

export function periodBounds(period: OrderStatsPeriod, now = new Date()): StatsBounds {
  return period === "all" ? null : jerusalemPeriodBounds(period, now);
}

export function within(value: string | null | undefined, bounds: StatsBounds): boolean {
  if (!bounds) return true;
  const ms = parseTimestamp(value);
  return ms != null && ms >= bounds.start.getTime() && ms < bounds.end.getTime();
}

function isCardOrder(order: Order, payments: VerifiedPayment[]): boolean {
  const method = (order.paymentMethod || "").toLowerCase();
  if (order.paymentProvider === "HYP" || method === "card" || /card|credit|אשראי/.test(method)) return true;
  return payments.some((payment) => payment.provider === "HYP" || payment.provider === "card");
}

/** Card / HYP orders are settled by the payment provider, not at the counter. */
function isCardMethodOrder(order: Pick<Order, "paymentMethod" | "paymentProvider">): boolean {
  const method = (order.paymentMethod || "").toLowerCase();
  return order.paymentProvider === "HYP" || method === "card" || /card|credit|אשראי/.test(method);
}

/**
 * A real (non-test, non-cancelled) cash / pay-at-pickup order whose payment was not
 * recorded yet. Staff confirm it with "payment received in cash".
 */
export function isAwaitingCashPayment(
  order: Pick<Order, "paymentMethod" | "paymentProvider" | "paymentStatus" | "status" | "isTestOrder">
): boolean {
  if (isTestOrder(order) || operationalStatusOf(order) === "cancelled") return false;
  if ((order.paymentStatus ?? "pending") !== "pending") return false;
  return !isCardMethodOrder(order);
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The money an order brought in, by the payment rule shared by every revenue number in the admin:
 * paid (or a paid payment record), not cancelled, not a test, net of refunds, at the time it was paid.
 * Null when it brought nothing in.
 */
export function paidRevenue(
  order: Order,
  payments: VerifiedPayment[]
): { net: number; paidAt: string; bucket: PaymentBucket } | null {
  if (isTestOrder(order) || operationalStatusOf(order) === "cancelled") return null;
  const related = payments.filter((payment) => payment.orderId === order.id);
  const paidDocs = related.filter((payment) => payment.status === "paid");
  const status = order.paymentStatus ?? "pending";
  const verified = status === "paid" || status === "refunded" || paidDocs.length > 0;
  if (!verified || (status === "pending" && paidDocs.length === 0)) return null;
  const paidAt =
    order.paidAt ||
    paidDocs.find((payment) => payment.paidAt)?.paidAt ||
    (status === "paid" ? order.createdAt : null);
  if (!paidAt) return null;
  const refunded = related.reduce((sum, payment) => sum + (Number(payment.refundAmount) || 0), 0);
  const base = status === "refunded" ? 0 : Number(order.total) || Number(paidDocs[0]?.amount) || 0;
  const net = roundMoney(Math.max(0, base - refunded));
  return { net, paidAt, bucket: paymentBucket(order, paidDocs) };
}

export function revenueForOrder(
  order: Order,
  payments: VerifiedPayment[],
  bounds: StatsBounds
): { cash: number; card: number; bucket?: PaymentBucket } | null {
  const paid = paidRevenue(order, payments);
  if (!paid || !within(paid.paidAt, bounds)) return { cash: 0, card: 0 };
  return CASH_BUCKETS.has(paid.bucket)
    ? { cash: paid.net, card: 0, bucket: paid.bucket }
    : { cash: 0, card: paid.net, bucket: paid.bucket };
}

/**
 * Where the money was taken, from how the order was actually paid (`paidVia`), so the counter's
 * total matches the counter: cash / card at the counter, card on the site, and what the waiters and
 * couriers took (cash / card). A paid order without `paidVia`: card on the site when it is a card
 * order, otherwise cash at the counter (older orders).
 */
export const PAYMENT_BUCKETS = ["counterCash", "counterCard", "online", "waiterCash", "waiterCard", "courierCash", "courierCard"] as const;
export type PaymentBucket = (typeof PAYMENT_BUCKETS)[number];
const CASH_BUCKETS = new Set<PaymentBucket>(["counterCash", "waiterCash", "courierCash"]);
const BUCKET_BY_PAID_VIA: Record<string, PaymentBucket> = {
  cash_counter: "counterCash",
  counter_card: "counterCard",
  waiter_cash: "waiterCash",
  waiter_card: "waiterCard",
  courier_cash: "courierCash",
  courier_card: "courierCard",
};

export function paymentBucket(order: Order, payments: VerifiedPayment[] = []): PaymentBucket {
  const byPaidVia = order.paidVia ? BUCKET_BY_PAID_VIA[order.paidVia] : undefined;
  if (byPaidVia) return byPaidVia;
  return isCardOrder(order, payments) ? "online" : "counterCash";
}

function emptyBreakdown(): Record<PaymentBucket, number> {
  return Object.fromEntries(PAYMENT_BUCKETS.map((b) => [b, 0])) as Record<PaymentBucket, number>;
}

export function computeOrderDashboard(
  orders: Order[],
  now = new Date(),
  options?: {
    period?: OrderStatsPeriod;
    /**
     * The list's own date (Admin → Orders): every card counts orders placed in it (the stage cards
     * too, so a card shows what its list shows). Revenue counts by payment time in it. Overrides period.
     */
    bounds?: StatsBounds;
    payments?: VerifiedPayment[] | null;
  }
): OrderDashboardStats {
  const listMode = options?.bounds !== undefined;
  const bounds: StatsBounds = listMode ? (options?.bounds ?? null) : periodBounds(options?.period ?? "today", now);
  const payments = options?.payments === undefined ? [] : options.payments;
  // An unfinished site card payment (never paid, no payment record) is not business: no count, revenue or "awaiting" (Reports only).
  const business = withoutUnfinishedSitePayments(uniqueOrders(orders).filter((order) => !isTestOrder(order)), payments);
  const open = (order: Order) => operationalStatusOf(order) !== "cancelled";

  // Live operational counters: how many orders are in each active stage right now.
  // They do not depend on the selected period, so they always match the list a card filters to.
  // With the list's date: only orders placed in it.
  const countCurrent = (status: OperationalOrderStatus) =>
    business.filter((order) => operationalStatusOf(order) === status && (!listMode || within(order.createdAt, bounds))).length;
  const received = countCurrent("received");
  const preparing = countCurrent("preparing");
  const ready = countCurrent("ready");

  const deliveredToday = business.filter((order) => {
    if (operationalStatusOf(order) !== "delivered") return false;
    if (listMode) return within(order.createdAt, bounds);
    const at = order.deliveredAt || order.completedAt;
    if (at) return within(at, bounds);
    return bounds === null;
  }).length;

  const overdue = business.filter((order) => isActiveOrder(order) && isOverdueOrder(order, now.getTime())).length;
  const waitingToClose = business.filter((order) => isActiveOrder(order) && isWaitingToClose(order, now.getTime())).length;

  const paymentsKnown = payments !== null;
  let cashRevenue: number | null = paymentsKnown ? 0 : null;
  let cardRevenue: number | null = paymentsKnown ? 0 : null;
  const paymentBreakdown = paymentsKnown ? emptyBreakdown() : null;
  if (paymentsKnown && cashRevenue != null && cardRevenue != null && paymentBreakdown) {
    for (const order of business) {
      const part = revenueForOrder(order, payments, bounds);
      if (!part) continue;
      cashRevenue = roundMoney(cashRevenue + part.cash);
      cardRevenue = roundMoney(cardRevenue + part.card);
      if (part.bucket) paymentBreakdown[part.bucket] = roundMoney(paymentBreakdown[part.bucket] + part.cash + part.card);
    }
  }

  // Every order not paid yet: cash to collect (and older site card orders someone chose to prepare anyway).
  const paidOnRecord = new Set((payments ?? []).filter((p) => p.status === "paid").map((p) => p.orderId));
  const pendingOrders = business.filter(
    (order) => isUnpaidOrder(order) && !paidOnRecord.has(order.id) && within(order.createdAt, bounds)
  );
  const sumOf = (list: Order[]) => roundMoney(list.reduce((sum, order) => sum + (Number(order.total) || 0), 0));
  const pendingCardOrders = pendingOrders.filter((order) => isCardMethod(order));
  const pendingCashOrders = pendingOrders.filter((order) => !isCardMethod(order));
  const pendingRevenue = sumOf(pendingOrders);

  const prepDurations = business.flatMap((order) => {
    if (!open(order)) return [];
    const minutes = minutesBetween(order.preparationStartedAt, order.readyAt);
    if (minutes == null || !order.readyAt || !within(order.readyAt, bounds)) return [];
    return [minutes];
  });
  const averagePrepMinutes =
    prepDurations.length === 0
      ? null
      : Math.round(prepDurations.reduce((sum, value) => sum + value, 0) / prepDurations.length);

  return {
    loaded: orders.length,
    received,
    preparing,
    ready,
    deliveredToday,
    overdue,
    waitingToClose,
    todayRevenue: cashRevenue == null || cardRevenue == null ? null : roundMoney(cashRevenue + cardRevenue),
    cashRevenue,
    cardRevenue,
    paymentBreakdown,
    pendingRevenue,
    pendingCount: pendingOrders.length,
    pendingCash: { amount: sumOf(pendingCashOrders), count: pendingCashOrders.length },
    pendingCard: { amount: sumOf(pendingCardOrders), count: pendingCardOrders.length },
    averagePrepMinutes,
  };
}

export function matchesOperationalFilter(order: Order, filter: OperationalOrderStatus | "all" | "overdue" | "waiting"): boolean {
  if (filter === "all") return true;
  if (filter === "overdue") return isActiveOrder(order) && isOverdueOrder(order);
  if (filter === "waiting") return isActiveOrder(order) && isWaitingToClose(order);
  return operationalStatusOf(order) === filter;
}

export function effectivePaymentStatus(order: Pick<Order, "paymentStatus">): PaymentStatus {
  return order.paymentStatus ?? "pending";
}
