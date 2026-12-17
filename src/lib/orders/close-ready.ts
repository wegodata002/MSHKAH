import { normalizeOrderStatus, toStoredOrderStatus } from "@/lib/orders/status";
import { isUnfinishedSitePayment } from "@/lib/orders/payment-state";

/**
 * Admin → Orders → "Close ready orders" (pure; the browser and the server share it). Every order
 * still "ready" — today's and older days' — that was already served / picked up / delivered but
 * nobody tapped it. Only paid ones are closed as delivered; unpaid ones stay open and are listed
 * apart ("not paid — not closed"). A site card order never paid is on no screen and never here.
 */

export type CloseReadyOrderType = "dine_in" | "pickup" | "delivery";

/** One order in the list shown before closing. */
export type CloseReadyItem = {
  id: string;
  orderNumber: string;
  type: CloseReadyOrderType | null;
  total: number;
  paid: boolean;
  /** How it was paid, as the admin labels it (paidVia, or "online" for a card on the site). */
  paidVia: string | null;
  customerName: string;
  /** ISO: when it became ready (or was created). */
  readyAt: string | null;
  createdAt: string | null;
};

export type CloseReadyPreview = { toClose: CloseReadyItem[]; unpaid: CloseReadyItem[] };

/** The stored order fields read here (timestamps as ISO strings). */
export type CloseReadyInput = {
  id: string;
  orderNumber?: string;
  orderType?: string;
  status?: string;
  total?: number;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentProvider?: string;
  paidVia?: string;
  preparedUnpaid?: boolean;
  isTestOrder?: boolean;
  customerName?: string;
  customerFullName?: string;
  readyAt?: string | null;
  createdAt?: string | null;
};

function typeOf(raw: string | undefined): CloseReadyOrderType | null {
  return raw === "dine_in" || raw === "pickup" || raw === "delivery" ? raw : null;
}

/** Paid: the order says so, or a verified payment record for it says so (HYP confirmed, the order lagged). */
export function isPaidForClose(order: Pick<CloseReadyInput, "id" | "paymentStatus">, paidRecords: ReadonlySet<string>): boolean {
  return order.paymentStatus === "paid" || paidRecords.has(order.id);
}

/** Still "ready", a real order, not a site card order never paid (a verified payment record counts as paid). */
export function isCloseCandidate(order: CloseReadyInput, paidRecords: ReadonlySet<string> = new Set()): boolean {
  if (order.isTestOrder === true) return false;
  if (normalizeOrderStatus(order.status) !== "ready") return false;
  return paidRecords.has(order.id) || !isUnfinishedSitePayment(order);
}

export function toCloseReadyItem(order: CloseReadyInput, paidRecords: ReadonlySet<string>): CloseReadyItem {
  const paid = isPaidForClose(order, paidRecords);
  const card = order.paymentProvider === "HYP" || /card|credit|אשראי/i.test(order.paymentMethod ?? "");
  return {
    id: order.id,
    orderNumber: order.orderNumber ?? "",
    type: typeOf(order.orderType),
    total: Number(order.total) || 0,
    paid,
    paidVia: !paid ? null : order.paidVia || (card ? "online" : "cash_counter"),
    customerName: (order.customerFullName || order.customerName || "").trim(),
    readyAt: order.readyAt ?? null,
    createdAt: order.createdAt ?? null,
  };
}

/** The list before closing: paid (to close), and unpaid (stay open). Oldest first. */
export function splitCloseReady(orders: readonly CloseReadyInput[], paidRecords: ReadonlySet<string> = new Set()): CloseReadyPreview {
  const items = orders.filter((o) => isCloseCandidate(o, paidRecords)).map((o) => toCloseReadyItem(o, paidRecords));
  const when = (i: CloseReadyItem) => i.readyAt ?? i.createdAt ?? "";
  items.sort((a, b) => when(a).localeCompare(when(b)) || a.orderNumber.localeCompare(b.orderNumber));
  return { toClose: items.filter((i) => i.paid), unpaid: items.filter((i) => !i.paid) };
}

export type CloseDecision =
  | { ok: true; patch: Record<string, string | "now"> }
  | { ok: false; code: "NOT_READY" | "NOT_PAID" | "TEST_ORDER" };

/**
 * Closing one order (checked again on the server against the stored order): delivered, with who
 * closed it and the close's id; refused when it is no longer ready or not paid.
 */
export function decideCloseReady(order: CloseReadyInput, paidRecords: ReadonlySet<string>, actor: string, closeId: string): CloseDecision {
  if (order.isTestOrder === true) return { ok: false, code: "TEST_ORDER" };
  if (normalizeOrderStatus(order.status) !== "ready") return { ok: false, code: "NOT_READY" };
  if (!isPaidForClose(order, paidRecords)) return { ok: false, code: "NOT_PAID" };
  return {
    ok: true,
    patch: {
      status: toStoredOrderStatus("delivered"),
      deliveredAt: "now",
      completedAt: "now",
      closedBy: actor,
      closedAt: "now",
      closedInDayClose: closeId,
    },
  };
}

/** Most orders one close handles (one list, one confirm). */
export const CLOSE_READY_LIMIT = 200;

/** "Mark delivered too?" after "Paid" in the admin: a table or pickup order that is already ready. */
export function shouldAskDeliveredAfterPaid(order: { orderType?: string; status?: string }): boolean {
  return (order.orderType === "dine_in" || order.orderType === "pickup") && normalizeOrderStatus(order.status) === "ready";
}
