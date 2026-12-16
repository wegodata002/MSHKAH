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
  | "duplicate_card";

export type PaymentLogEntry = {
  action: PaymentLogAction;
  /** ISO time. */
  at: string;
  by: string;
  /** paidVia value, when money was taken. */
  via?: string;
  amount?: number;
};

export const PAYMENT_LOG_ACTIONS: readonly PaymentLogAction[] = ["paid", "paid_instead_of_card", "delivered_unpaid", "duplicate_card"];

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
