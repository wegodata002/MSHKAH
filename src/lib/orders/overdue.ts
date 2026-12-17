import type { Order } from "@/types";
import { operationalStatusOf, type OperationalOrderStatus } from "@/lib/orders/status";
import { parseTimestamp } from "@/lib/orders/time";

/**
 * When an order is "late" (red / amber) and when it is only "waiting to close" (neutral).
 *
 * Late = work not done in time:
 * - received / preparing: the kitchen has not got it ready in time;
 * - ready table order not served within 10 minutes (the food is getting cold);
 * - ready delivery not out within 20 minutes; a delivery on the way for over 40 minutes.
 * A ready pickup order waits for its customer: never late and no email — after 15 minutes it is only
 * "waiting to close" (picked up but nobody tapped it).
 */
export const STAGE_THRESHOLDS = {
  received: { warningMin: 10, criticalMin: 20 },
  preparing: { warningMin: 20, criticalMin: 40 },
  /** Ready table order, not served yet. */
  readyTable: { warningMin: 10, criticalMin: 20 },
  /** Ready delivery, not out yet. */
  readyDelivery: { warningMin: 20, criticalMin: 30 },
  /** Delivery on the way (out), not delivered yet. */
  outForDelivery: { warningMin: 40, criticalMin: 60 },
} as const;

/** A ready pickup order waiting this long is shown as "waiting to close" (neutral). */
export const WAITING_TO_CLOSE_MIN = 15;

export const ESCALATION_THRESHOLDS = {
  preparing: 90,
  /** Ready table order not served / ready delivery not out. */
  ready: 60,
} as const;

/** normal; waiting = waiting to close (neutral, not late); warning / critical = late. */
export type OverdueLevel = "normal" | "waiting" | "warning" | "critical";
export type OverdueAlertKey =
  | "receivedCritical"
  | "preparingCritical"
  | "readyCritical"
  | "preparingEscalation"
  | "readyEscalation";

type TimedOrder = Pick<
  Order,
  "status" | "orderType" | "outForDeliveryAt" | "createdAt" | "receivedAt" | "confirmedAt" | "preparationStartedAt" | "readyAt" | "deliveredAt" | "completedAt" | "cancelledAt"
>;

function isOutForDelivery(order: Pick<Order, "orderType" | "outForDeliveryAt">): boolean {
  return order.orderType === "delivery" && Boolean(order.outForDeliveryAt);
}

export function stageStartedAt(order: TimedOrder, now = Date.now()): number {
  const status = operationalStatusOf(order);
  if (status === "preparing") {
    return parseTimestamp(order.preparationStartedAt) ?? parseTimestamp(order.confirmedAt) ?? parseTimestamp(order.createdAt) ?? now;
  }
  if (status === "ready") {
    // A delivery on the way counts from when it left.
    const out = isOutForDelivery(order) ? parseTimestamp(order.outForDeliveryAt) : null;
    return out ?? parseTimestamp(order.readyAt) ?? parseTimestamp(order.preparationStartedAt) ?? parseTimestamp(order.createdAt) ?? now;
  }
  if (status === "delivered") {
    return parseTimestamp(order.deliveredAt) ?? parseTimestamp(order.completedAt) ?? parseTimestamp(order.createdAt) ?? now;
  }
  if (status === "cancelled") {
    return parseTimestamp(order.cancelledAt) ?? parseTimestamp(order.createdAt) ?? now;
  }
  return parseTimestamp(order.receivedAt) ?? parseTimestamp(order.createdAt) ?? now;
}

export function stageAgeMs(order: TimedOrder, now = Date.now()): number {
  return Math.max(0, now - stageStartedAt(order, now));
}

export function orderAgeMs(order: Pick<Order, "createdAt">, now = Date.now()): number {
  return Math.max(0, now - (parseTimestamp(order.createdAt) ?? now));
}

/** The late thresholds of the order's stage now, or null when it is never late there (ready pickup, done). */
export function lateThreshold(order: TimedOrder): { warningMin: number; criticalMin: number } | null {
  const status = operationalStatusOf(order);
  if (status === "received") return STAGE_THRESHOLDS.received;
  if (status === "preparing") return STAGE_THRESHOLDS.preparing;
  if (status !== "ready") return null;
  if (order.orderType === "dine_in") return STAGE_THRESHOLDS.readyTable;
  if (order.orderType === "delivery") return isOutForDelivery(order) ? STAGE_THRESHOLDS.outForDelivery : STAGE_THRESHOLDS.readyDelivery;
  return null; // pickup (or unknown): waits for the customer
}

export function overdueLevel(order: TimedOrder, now = Date.now()): OverdueLevel {
  const minutes = stageAgeMs(order, now) / 60_000;
  const threshold = lateThreshold(order);
  if (threshold) {
    if (minutes >= threshold.criticalMin) return "critical";
    if (minutes >= threshold.warningMin) return "warning";
    return "normal";
  }
  if (operationalStatusOf(order) === "ready" && minutes >= WAITING_TO_CLOSE_MIN) return "waiting";
  return "normal";
}

/** Late (amber / red). "Waiting to close" is not late. */
export function isOverdueOrder(order: TimedOrder, now = Date.now()): boolean {
  const level = overdueLevel(order, now);
  return level === "warning" || level === "critical";
}

export function isWaitingToClose(order: TimedOrder, now = Date.now()): boolean {
  return overdueLevel(order, now) === "waiting";
}

const EMAIL_CATCH_WINDOW_MIN = 90;

export function shouldSendCriticalEmail(order: TimedOrder, now = Date.now()): boolean {
  const threshold = lateThreshold(order);
  if (!threshold || overdueLevel(order, now) !== "critical") return false;
  const minutes = stageAgeMs(order, now) / 60_000;
  return minutes <= threshold.criticalMin + EMAIL_CATCH_WINDOW_MIN;
}

export function shouldSendEscalationEmail(order: TimedOrder, now = Date.now()): boolean {
  const status = operationalStatusOf(order);
  const escalationMin = ESCALATION_THRESHOLDS[status as keyof typeof ESCALATION_THRESHOLDS];
  if (escalationMin == null || !escalationDue(order, now)) return false;
  return stageAgeMs(order, now) / 60_000 <= escalationMin + EMAIL_CATCH_WINDOW_MIN;
}

/** Second email: preparing 90 minutes; a ready table order / delivery not out after 60 minutes. Never for pickup or a delivery on the way. */
export function escalationDue(order: TimedOrder, now = Date.now()): boolean {
  const status = operationalStatusOf(order);
  const minutes = stageAgeMs(order, now) / 60_000;
  if (status === "preparing") return minutes >= ESCALATION_THRESHOLDS.preparing;
  if (status === "ready") {
    if (order.orderType === "dine_in" || (order.orderType === "delivery" && !isOutForDelivery(order))) {
      return minutes >= ESCALATION_THRESHOLDS.ready;
    }
  }
  return false;
}

export function criticalAlertKey(status: OperationalOrderStatus): OverdueAlertKey | null {
  if (status === "received") return "receivedCritical";
  if (status === "preparing") return "preparingCritical";
  if (status === "ready") return "readyCritical";
  return null;
}

export function escalationAlertKey(status: OperationalOrderStatus): OverdueAlertKey | null {
  if (status === "preparing") return "preparingEscalation";
  if (status === "ready") return "readyEscalation";
  return null;
}
