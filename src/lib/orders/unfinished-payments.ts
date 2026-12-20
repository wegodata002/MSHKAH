import type { Order } from "@/types";
import type { VerifiedPayment } from "@/lib/orders/dashboard";
import { matchScore, onlyDigits } from "@/lib/admin-search/search";
import { jerusalemBoundsOfDay } from "@/lib/orders/list-filters";
import { isUnfinishedSitePayment } from "@/lib/orders/payment-state";
import { isTestOrder, normalizeOrderStatus } from "@/lib/orders/status";
import { parseTimestamp } from "@/lib/orders/time";

/**
 * Admin → Reports → "Unfinished payment attempts" (pure; the browser and the server share it): which
 * attempts are open, "the customer paid in another order", the search, and the bulk cancel.
 */

/** The page, under Admin → Reports (add it to the reports address). */
export const UNFINISHED_PAYMENTS_PATH = "/unfinished-payments";

/** Attempts without those a verified payment record says were paid (HYP confirmed, the order lagged). */
export function withoutPaidAttempts<T extends { id: string }>(
  attempts: readonly T[],
  payments: ReadonlyArray<Pick<VerifiedPayment, "orderId" | "status">>
): T[] {
  const paid = new Set(payments.filter((p) => p.status === "paid").map((p) => p.orderId));
  return attempts.filter((o) => !paid.has(o.id));
}

/** Not cancelled: what the number on the tiles counts. */
export function isOpenAttempt(order: { status?: unknown }): boolean {
  return normalizeOrderStatus(order.status) !== "cancelled";
}

/**
 * A phone as a comparison key: "+972 52-555-1234", "0525551234" and "972525551234" are the same.
 * Null when it cannot tell people apart (missing, too short, one digit repeated).
 */
export function phoneKey(phone: unknown): string | null {
  const digits = onlyDigits(typeof phone === "string" ? phone : "")
    .replace(/^00/, "")
    .replace(/^972/, "")
    .replace(/^0+/, "");
  if (digits.length < 8 || /^(\d)\1*$/.test(digits)) return null;
  return digits;
}

/** The order fields read for "paid in another order". */
export type PaidOrderInput = {
  id: string;
  orderNumber?: string;
  total?: number;
  status?: string;
  paymentStatus?: string;
  customerPhone?: string;
  paidAt?: string | null;
  isTestOrder?: boolean;
};

/** Same phone, really paid (not cancelled, not refunded, not a test), and paid after the attempt. */
export function isPaidAfterAttempt(attempt: { id: string; customerPhone?: string; createdAt?: string | null }, paid: PaidOrderInput): boolean {
  if (paid.id === attempt.id || paid.paymentStatus !== "paid" || paid.isTestOrder === true) return false;
  if (normalizeOrderStatus(paid.status) === "cancelled") return false;
  const key = phoneKey(attempt.customerPhone);
  if (!key || phoneKey(paid.customerPhone) !== key) return false;
  const placed = parseTimestamp(attempt.createdAt);
  const paidAt = parseTimestamp(paid.paidAt);
  return placed != null && paidAt != null && paidAt > placed;
}

/** For each attempt, the first order the same phone paid after it. */
export function paidElsewhereByAttempt<P extends PaidOrderInput>(
  attempts: ReadonlyArray<{ id: string; customerPhone?: string; createdAt?: string | null }>,
  paidOrders: readonly P[]
): Map<string, P> {
  const oldestFirst = [...paidOrders].sort((a, b) => (parseTimestamp(a.paidAt) ?? 0) - (parseTimestamp(b.paidAt) ?? 0));
  const found = new Map<string, P>();
  for (const attempt of attempts) {
    const paid = oldestFirst.find((p) => isPaidAfterAttempt(attempt, p));
    if (paid) found.set(attempt.id, paid);
  }
  return found;
}

/** Search by name, phone (any part, 3+ digits) or order number (any part). */
export function matchesAttemptSearch(
  order: Pick<Order, "orderNumber" | "customerName" | "customerFullName" | "customerPhone">,
  query: string
): boolean {
  if (!query.trim()) return true;
  const phone = onlyDigits(order.customerPhone);
  const local = phoneKey(order.customerPhone);
  return (
    matchScore(query.trim().replace(/^#/, ""), {
      texts: [order.orderNumber, order.customerName, order.customerFullName].filter((x): x is string => Boolean(x)),
      digits: [phone, local ? `0${local}` : ""].filter(Boolean),
    }) === 0
  );
}

// ---------------------------------------------------------------------------
// Bulk cancel

/** Every attempt placed before a day (that day not included), or whoever paid in another order. */
export type BulkCancelRule = { kind: "before"; day: string } | { kind: "paidElsewhere" };

/** A bulk cancel never touches an attempt this fresh: the customer may be on the card page right now. */
export const BULK_CANCEL_MIN_AGE_MS = 30 * 60_000;
/** Most attempts one bulk cancel handles (one list, one confirm). */
export const BULK_CANCEL_LIMIT = 100;

/** Saved as the cancel reason; shown in the manager's language. */
export const BULK_CANCEL_REASON = {
  before: "unfinished_before_date",
  paidElsewhere: "unfinished_paid_in_other_order",
} as const satisfies Record<BulkCancelRule["kind"], string>;

export type BulkCancelInput = {
  id: string;
  status?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentProvider?: string;
  preparedUnpaid?: boolean;
  isTestOrder?: boolean;
  customerPhone?: string;
  createdAt?: string | null;
};

export type BulkCancelRefusal =
  /** Paid meanwhile, or not a site card attempt at all. */
  | "NOT_UNFINISHED"
  | "ALREADY_CANCELLED"
  /** Placed in the last half hour. */
  | "TOO_RECENT"
  /** Already prepared / ready / delivered (older orders): decided one by one. */
  | "ALREADY_WORKED_ON"
  /** Outside the rule (not before that day / no other paid order). */
  | "NOT_IN_RULE";

/** May this attempt be cancelled by the rule? Null = yes. Checked for the list and again on the server. */
export function bulkCancelRefusal(
  order: BulkCancelInput,
  rule: BulkCancelRule,
  context: { paidOrder?: PaidOrderInput | null; hasPaidRecord?: boolean; now: number }
): BulkCancelRefusal | null {
  if (context.hasPaidRecord || isTestOrder(order) || !isUnfinishedSitePayment(order)) return "NOT_UNFINISHED";
  const status = normalizeOrderStatus(order.status);
  if (status === "cancelled") return "ALREADY_CANCELLED";
  const placed = parseTimestamp(order.createdAt);
  if (placed == null) return "NOT_IN_RULE";
  if (rule.kind === "before") {
    if (placed >= jerusalemBoundsOfDay(rule.day).start.getTime()) return "NOT_IN_RULE";
  } else if (!context.paidOrder || !isPaidAfterAttempt(order, context.paidOrder)) return "NOT_IN_RULE";
  if (status !== "received") return "ALREADY_WORKED_ON";
  if (context.now - placed < BULK_CANCEL_MIN_AGE_MS) return "TOO_RECENT";
  return null;
}

/** The list shown before a bulk cancel, and how many the rule covers but a bulk cancel leaves alone. */
export function planBulkCancel<T extends BulkCancelInput>(
  attempts: readonly T[],
  rule: BulkCancelRule,
  paidElsewhere: ReadonlyMap<string, PaidOrderInput>,
  now: number
): { toCancel: T[]; tooRecent: number; workedOn: number } {
  const toCancel: T[] = [];
  let tooRecent = 0;
  let workedOn = 0;
  for (const order of attempts) {
    const refusal = bulkCancelRefusal(order, rule, { paidOrder: paidElsewhere.get(order.id), now });
    if (!refusal) toCancel.push(order);
    else if (refusal === "TOO_RECENT") tooRecent += 1;
    else if (refusal === "ALREADY_WORKED_ON") workedOn += 1;
  }
  return { toCancel, tooRecent, workedOn };
}
