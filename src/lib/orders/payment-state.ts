import type { Order } from "@/types";
import { isTestOrder, operationalStatusOf } from "@/lib/orders/status";

/**
 * Who still owes money, and the short payment log kept on the order (who / when / how), shared by
 * the admin, the staff screen and the server.
 */

/** Paid by card on the site (HYP), not at the counter. */
export function isCardMethod(order: Pick<Order, "paymentMethod" | "paymentProvider">): boolean {
  const method = (order.paymentMethod || "").toLowerCase();
  return order.paymentProvider === "HYP" || method === "card" || /card|credit|אשראי/.test(method);
}

/** A real (non-test, non-cancelled) order with no payment yet: waiting, or a card payment that failed. */
export function isUnpaidOrder(
  order: Pick<Order, "paymentStatus" | "status" | "isTestOrder">
): boolean {
  if (isTestOrder(order) || operationalStatusOf(order) === "cancelled") return false;
  const status = order.paymentStatus ?? "pending";
  return status === "pending" || status === "failed";
}

/** An unpaid order that was meant to be paid by card on the site (the customer did not finish). */
export function isUnpaidCardOrder(
  order: Pick<Order, "paymentStatus" | "status" | "isTestOrder" | "paymentMethod" | "paymentProvider">
): boolean {
  return isUnpaidOrder(order) && isCardMethod(order);
}

/**
 * An unfinished payment attempt: a site card order that was never paid (pending / failed), whatever
 * its status — cancelled ones too. It is on no regular screen (orders, counts, revenue, dashboard,
 * staff, waiter, courier, kitchen, printer); only Admin → Reports → "Unfinished payment attempts".
 * Once paid (the card goes through, or paid at the counter) it is an ordinary order and prints.
 * (`preparedUnpaid` = older orders someone chose to prepare anyway: those stay ordinary work.)
 * Reads stored fields too (the server passes raw documents).
 */
export function isUnfinishedSitePayment(order: {
  paymentStatus?: unknown;
  isTestOrder?: unknown;
  paymentMethod?: unknown;
  paymentProvider?: unknown;
  preparedUnpaid?: unknown;
}): boolean {
  if (order.isTestOrder === true || order.preparedUnpaid === true) return false;
  const status = order.paymentStatus ?? "pending";
  if (status !== "pending" && status !== "failed") return false;
  return isCardMethod({
    paymentMethod: typeof order.paymentMethod === "string" ? order.paymentMethod : undefined,
    paymentProvider: typeof order.paymentProvider === "string" ? order.paymentProvider : undefined,
  });
}

/**
 * Orders without the unfinished site card payments. A verified payment record ("paid") for the order
 * counts as paid even if the order itself still says pending (HYP confirmed, the order lagged).
 */
export function withoutUnfinishedSitePayments<T extends { id: string } & Parameters<typeof isUnfinishedSitePayment>[0]>(
  orders: T[],
  payments: ReadonlyArray<{ orderId: string; status?: string | null }> | null = []
): T[] {
  const paid = new Set((payments ?? []).filter((p) => p.status === "paid").map((p) => p.orderId));
  return orders.filter((order) => !isUnfinishedSitePayment(order) || paid.has(order.id));
}

/** How the staff were paid at the counter / table. */
export type CounterPaidWith = "cash" | "card";

export type PaymentLogAction =
  /** Paid at the counter / table (cash or card). */
  | "paid"
  /** A card order (site) paid at the counter instead. */
  | "paid_instead_of_card"
  /** Marked delivered without payment. */
  | "delivered_unpaid"
  /** The site card payment went through after the order was already paid at the counter. */
  | "duplicate_card"
  /** Older orders only: a site card order not paid yet, prepared anyway (no longer offered; still read). */
  | "prepare_unpaid";

export type PaymentLogEntry = {
  action: PaymentLogAction;
  /** ISO time. */
  at: string;
  by: string;
  /** paidVia value, when money was taken. */
  via?: string;
  amount?: number;
};

export const PAYMENT_LOG_ACTIONS: readonly PaymentLogAction[] = ["paid", "paid_instead_of_card", "delivered_unpaid", "duplicate_card", "prepare_unpaid"];

/** Stored log entries as the app reads them (bad rows skipped, oldest first). */
export function readPaymentLog(value: unknown, toIso: (v: unknown) => string | null): PaymentLogEntry[] {
  if (!Array.isArray(value)) return [];
  const rows: PaymentLogEntry[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const action = row.action as PaymentLogAction;
    if (!PAYMENT_LOG_ACTIONS.includes(action)) continue;
    const at = toIso(row.at);
    if (!at) continue;
    rows.push({
      action,
      at,
      by: typeof row.by === "string" ? row.by : "",
      ...(typeof row.via === "string" ? { via: row.via } : {}),
      ...(typeof row.amount === "number" ? { amount: row.amount } : {}),
    });
  }
  return rows.sort((a, b) => a.at.localeCompare(b.at));
}

/** The log entry for a payment taken by staff (counter / table): "instead of card" for a site card order. */
export function counterPaymentLog(
  order: { total?: number | null },
  insteadOfCard: boolean,
  by: string,
  via: string
): Omit<PaymentLogEntry, "at"> {
  return {
    action: insteadOfCard ? "paid_instead_of_card" : "paid",
    by: by.trim() || "admin",
    via,
    amount: Number(order.total) || 0,
  };
}

/**
 * A site card order (stored fields) paid at the counter instead of the card: it never printed (site
 * card orders print when the card goes through), so it prints now. Not cancelled, not a test, and
 * never while it is not paid.
 */
export function shouldPrintSiteCardNow(order: {
  paymentMethod?: unknown;
  paymentProvider?: unknown;
  paymentStatus?: unknown;
  paidInsteadOfCard?: unknown;
  status?: unknown;
  isTestOrder?: unknown;
}): boolean {
  if (order.isTestOrder === true || operationalStatusOf({ status: order.status as Order["status"] }) === "cancelled") return false;
  const card = isCardMethod({ paymentMethod: typeof order.paymentMethod === "string" ? order.paymentMethod : undefined, paymentProvider: typeof order.paymentProvider === "string" ? order.paymentProvider : undefined });
  return card && order.paymentStatus === "paid" && order.paidInsteadOfCard === true;
}
