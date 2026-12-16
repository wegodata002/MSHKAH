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
 * A site card order whose payment is not done yet and that nobody started: the customer may still be
 * on the card page. It stays out of the staff's work (active lists, kitchen, counts) until it is paid
 * (it then prints and joins the active orders by itself) or someone chooses "prepare anyway".
 */
export function isAwaitingSitePayment(
  order: Pick<Order, "paymentStatus" | "status" | "isTestOrder" | "paymentMethod" | "paymentProvider" | "preparedUnpaid">
): boolean {
  return isUnpaidCardOrder(order) && operationalStatusOf(order) === "received" && order.preparedUnpaid !== true;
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
  /** A site card order not paid yet, prepared anyway (who and when). */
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
 * A site card order (stored fields) that became work without the card payment: paid at the counter
 * instead, or prepared anyway. It never printed (site card orders print when the card goes through),
 * so it prints now. Not cancelled, not a test.
 */
export function shouldPrintSiteCardNow(order: {
  paymentMethod?: unknown;
  paymentProvider?: unknown;
  paymentStatus?: unknown;
  paidInsteadOfCard?: unknown;
  preparedUnpaid?: unknown;
  status?: unknown;
  isTestOrder?: unknown;
}): boolean {
  if (order.isTestOrder === true || operationalStatusOf({ status: order.status as Order["status"] }) === "cancelled") return false;
  const card = isCardMethod({ paymentMethod: typeof order.paymentMethod === "string" ? order.paymentMethod : undefined, paymentProvider: typeof order.paymentProvider === "string" ? order.paymentProvider : undefined });
  if (!card) return false;
  if (order.paymentStatus === "paid") return order.paidInsteadOfCard === true;
  return order.preparedUnpaid === true;
}
