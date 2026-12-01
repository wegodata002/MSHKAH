import type { Order, PaymentStatus } from "@/types";
import {
  isActiveOrder,
  isTestOrder,
  operationalStatusOf,
  type OperationalOrderStatus,
} from "@/lib/orders/status";
import { isInJerusalemPeriod, minutesBetween, type OrderStatsPeriod } from "@/lib/orders/time";
import { isOverdueOrder } from "@/lib/orders/overdue";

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
  /** Verified net revenue for the selected period. Null when payment data has not loaded. */
  todayRevenue: number | null;
  cashRevenue: number | null;
  cardRevenue: number | null;
  /** The same revenue by where it was taken (sums to todayRevenue). Null when payments have not loaded. */
  paymentBreakdown: Record<PaymentBucket, number> | null;
  /** Total of orders still waiting for a cash payment (created in the period). */
  pendingRevenue: number;
  /** Number of orders behind pendingRevenue. */
  pendingCount: number;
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

function during(
  value: string | null | undefined,
  period: OrderStatsPeriod,
  now: Date
): boolean {
  return isInJerusalemPeriod(value, period, now);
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

function revenueForOrder(
  order: Order,
  payments: VerifiedPayment[],
  period: OrderStatsPeriod,
  now: Date
): { cash: number; card: number; bucket?: PaymentBucket } | null {
  if (isTestOrder(order) || operationalStatusOf(order) === "cancelled") return { cash: 0, card: 0 };
  const related = payments.filter((payment) => payment.orderId === order.id);
  const paidDocs = related.filter((payment) => payment.status === "paid");
  const status = order.paymentStatus ?? "pending";
  const verified = status === "paid" || status === "refunded" || paidDocs.length > 0;
  if (!verified || (status === "pending" && paidDocs.length === 0)) return { cash: 0, card: 0 };
  const paidAt =
    order.paidAt ||
    paidDocs.find((payment) => payment.paidAt)?.paidAt ||
    (status === "paid" ? order.createdAt : null);
  if (!paidAt || !during(paidAt, period, now)) return { cash: 0, card: 0 };
  const refunded = related.reduce((sum, payment) => sum + (Number(payment.refundAmount) || 0), 0);
  const base = status === "refunded" ? 0 : Number(order.total) || Number(paidDocs[0]?.amount) || 0;
  const net = roundMoney(Math.max(0, base - refunded));
  const bucket = paymentBucket(order, paidDocs);
  return CASH_BUCKETS.has(bucket) ? { cash: net, card: 0, bucket } : { cash: 0, card: net, bucket };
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
  options?: { period?: OrderStatsPeriod; payments?: VerifiedPayment[] | null }
): OrderDashboardStats {
  const period = options?.period ?? "today";
  const payments = options?.payments === undefined ? [] : options.payments;
  const business = uniqueOrders(orders).filter((order) => !isTestOrder(order));
  const open = (order: Order) => operationalStatusOf(order) !== "cancelled";

  // Live operational counters: how many orders are in each active stage right now.
  // They do not depend on the selected period, so they always match the list a card filters to.
  const countCurrent = (status: OperationalOrderStatus) =>
    business.filter((order) => operationalStatusOf(order) === status).length;
  const received = countCurrent("received");
  const preparing = countCurrent("preparing");
  const ready = countCurrent("ready");

  const deliveredToday = business.filter((order) => {
    if (operationalStatusOf(order) !== "delivered") return false;
    const at = order.deliveredAt || order.completedAt;
    if (at) return during(at, period, now);
    return period === "all";
  }).length;

  const overdue = business.filter((order) => isActiveOrder(order) && isOverdueOrder(order, now.getTime())).length;

  const paymentsKnown = payments !== null;
  let cashRevenue: number | null = paymentsKnown ? 0 : null;
  let cardRevenue: number | null = paymentsKnown ? 0 : null;
  const paymentBreakdown = paymentsKnown ? emptyBreakdown() : null;
  if (paymentsKnown && cashRevenue != null && cardRevenue != null && paymentBreakdown) {
    for (const order of business) {
      const part = revenueForOrder(order, payments, period, now);
      if (!part) continue;
      cashRevenue = roundMoney(cashRevenue + part.cash);
      cardRevenue = roundMoney(cardRevenue + part.card);
      if (part.bucket) paymentBreakdown[part.bucket] = roundMoney(paymentBreakdown[part.bucket] + part.cash + part.card);
    }
  }

  const pendingOrders = business.filter(
    (order) => isAwaitingCashPayment(order) && during(order.createdAt, period, now)
  );
  const pendingRevenue = roundMoney(
    pendingOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0)
  );

  const prepDurations = business.flatMap((order) => {
    if (!open(order)) return [];
    const minutes = minutesBetween(order.preparationStartedAt, order.readyAt);
    if (minutes == null || !order.readyAt || !during(order.readyAt, period, now)) return [];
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
    todayRevenue: cashRevenue == null || cardRevenue == null ? null : roundMoney(cashRevenue + cardRevenue),
    cashRevenue,
    cardRevenue,
    paymentBreakdown,
    pendingRevenue,
    pendingCount: pendingOrders.length,
    averagePrepMinutes,
  };
}

export function matchesOperationalFilter(order: Order, filter: OperationalOrderStatus | "all" | "overdue"): boolean {
  if (filter === "all") return true;
  if (filter === "overdue") return isActiveOrder(order) && isOverdueOrder(order);
  return operationalStatusOf(order) === filter;
}

export function effectivePaymentStatus(order: Pick<Order, "paymentStatus">): PaymentStatus {
  return order.paymentStatus ?? "pending";
}
