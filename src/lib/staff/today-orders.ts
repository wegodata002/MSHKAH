import { normalizeOrderStatus, toStoredOrderStatus } from "@/lib/orders/status";
import type { PaidWith } from "@/lib/waiter/tables";
import { counterPaymentLog, isUnfinishedSitePayment, type PaymentLogEntry } from "@/lib/orders/payment-state";
import { payStateOf, type PayState } from "@/lib/orders/payment-label";
import { awaitsPaymentAtDoor } from "@/lib/couriers/deliveries";
import type { Order } from "@/types";

/**
 * Staff screen → "Today's orders" (pure): every order of today as the staff see it (tables, pickup,
 * delivery), the counts for the filters, and what the staff may change:
 * - table: served & paid in one tap, or served / paid apart (the same rules as the tables tab — done by /api/staff/tables);
 * - pickup: picked up (& paid) from any stage, ready, and paid (cash or card at the counter);
 * - delivery: out / delivered (with how it was paid at the door), on any delivery — with or without a
 *   courier (cancel, courier, prices stay in the admin).
 * The browser and the server share it.
 */

export type StaffOrderType = "dine_in" | "pickup" | "delivery";
/** new = received, not started; done = served / picked up / delivered. */
export type StaffOrderStage = "new" | "preparing" | "ready" | "out" | "done" | "cancelled";
export type StaffOrderAction = "served_paid" | "served" | "paid" | "ready" | "picked_up" | "out" | "delivered";
export type StaffPaidWith = "online" | "cash" | "card";

export type StaffOrder = {
  id: string;
  orderNumber: string;
  /** The part read off a ticket: "K3X9" of "MC-2026-K3X9ZQ1A". */
  shortNumber: string;
  type: StaffOrderType;
  tableId: string;
  /** "HH:MM" chosen by the customer (pickup). */
  pickupTime: string;
  zoneName: string;
  customerName: string;
  /** Pickup only, and only the last 4 digits ("4433") — never the whole number. */
  phoneLast4: string;
  items: { name: string; quantity: number; extras: string[] }[];
  notes: string;
  total: number;
  stage: StaffOrderStage;
  paid: boolean;
  paidWith: StaffPaidWith | null;
  /** A card order on the site whose payment did not go through (yet): never marked paid here. */
  awaitingOnlinePayment: boolean;
  /** A site card order never paid: not shown on the staff screen at all (the server leaves it out). */
  awaitingSitePayment: boolean;
  /** Paid (how) / not paid / site card not paid — the same words and colours everywhere. */
  payState: PayState;
  courierName: string;
  /** Delivery: the amount the courier collects at the door (cash order not paid yet), else null. */
  collect: number | null;
  /** When it became ready (ISO), for the "ready for 10 minutes" reminder. */
  readyAt: string | null;
  createdBy: string;
  createdAt: string;
  actions: StaffOrderAction[];
};

/** The order fields read here (timestamps as ISO strings). */
export type StaffOrderInput = {
  id: string;
  orderNumber?: string;
  orderType?: string;
  status?: string;
  tableId?: string;
  pickupTime?: string;
  deliveryZoneName?: string;
  customerName?: string;
  customerFullName?: string;
  customerPhone?: string;
  items?: { productName?: string; quantity?: number; modifiers?: { optionName?: string; quantity?: number }[] }[];
  notes?: string;
  total?: number;
  paymentMethod?: string;
  paymentProvider?: string;
  paymentStatus?: string;
  paidVia?: string;
  /** Older orders: "prepare anyway" was chosen on a site card order not paid yet (still ordinary work). */
  preparedUnpaid?: boolean;
  courierName?: string;
  createdBy?: string;
  isTestOrder?: boolean;
  readyAt?: string | null;
  outForDeliveryAt?: string | null;
  createdAt?: string;
};

export function shortOrderNumber(orderNumber: string): string {
  const match = /^[A-Z]{2}-\d{4}-([A-Z0-9]+)$/i.exec(orderNumber.trim());
  return (match ? match[1]! : orderNumber.trim()).slice(0, 4).toUpperCase();
}

/** "…4433": the last 4 digits only. */
export function phoneLast4(phone: string | undefined): string {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : "";
}

function orderTypeOf(raw: string | undefined): StaffOrderType | null {
  if (raw === "dine_in" || raw === "pickup" || raw === "delivery") return raw;
  return null;
}

function isCardOnline(order: Pick<StaffOrderInput, "paymentMethod" | "paymentProvider">): boolean {
  return order.paymentProvider === "HYP" || (order.paymentMethod || "").toLowerCase() === "card";
}

export function staffStage(order: Pick<StaffOrderInput, "status" | "orderType" | "outForDeliveryAt">): StaffOrderStage {
  const status = normalizeOrderStatus(order.status);
  if (status === "cancelled") return "cancelled";
  if (status === "delivered") return "done";
  if (status === "ready") return order.orderType === "delivery" && order.outForDeliveryAt ? "out" : "ready";
  if (status === "preparing") return "preparing";
  return "new";
}

function paidWithOf(order: StaffOrderInput, paid: boolean): StaffPaidWith | null {
  if (!paid) return null;
  if (order.paidVia === "waiter_card" || order.paidVia === "courier_card" || order.paidVia === "counter_card") return "card";
  if (order.paidVia) return "cash";
  return isCardOnline(order) ? "online" : "cash";
}

/**
 * What the staff may do on this order now, the main one first:
 * - table: "served & paid" (unpaid) or "served" (paid), then served / paid apart;
 * - pickup: "picked up (& paid)" from any stage, "ready" while in the kitchen, "paid";
 * - delivery: "out" until it left, "delivered" until done (payment at the door asked on "delivered").
 */
export function staffActions(order: Pick<StaffOrder, "type" | "stage" | "paid" | "awaitingOnlinePayment">): StaffOrderAction[] {
  if (order.stage === "cancelled") return [];
  // A card (site) order whose card payment was not finished can be paid at the counter instead.
  const canPay = !order.paid;
  const open = order.stage !== "done";
  if (order.type === "dine_in") {
    const out: StaffOrderAction[] = [];
    if (open && canPay) out.push("served_paid", "served", "paid");
    else if (open) out.push("served");
    else if (canPay) out.push("paid");
    return out;
  }
  if (order.type === "pickup") {
    const out: StaffOrderAction[] = [];
    if (open) out.push("picked_up");
    if (order.stage === "new" || order.stage === "preparing") out.push("ready");
    if (canPay) out.push("paid");
    return out;
  }
  if (!open) return [];
  return order.stage === "out" ? ["delivered"] : ["out", "delivered"];
}

/** One stored order as the staff see it, or null when it is not for them (test order, unknown type). */
export function toStaffOrder(order: StaffOrderInput): StaffOrder | null {
  const type = orderTypeOf(order.orderType);
  if (!type || order.isTestOrder === true) return null;
  const paid = (order.paymentStatus ?? "pending") === "paid";
  const stage = staffStage(order);
  const awaitingOnlinePayment = !paid && isCardOnline(order);
  const asOrder = order as unknown as Order;
  const view: Omit<StaffOrder, "actions"> = {
    id: order.id,
    orderNumber: order.orderNumber ?? "",
    shortNumber: shortOrderNumber(order.orderNumber ?? ""),
    type,
    tableId: type === "dine_in" ? order.tableId ?? "" : "",
    pickupTime: type === "pickup" ? (order.pickupTime ?? "").trim() : "",
    zoneName: type === "delivery" ? (order.deliveryZoneName ?? "").trim() : "",
    customerName: (order.customerFullName || order.customerName || "").trim(),
    phoneLast4: type === "pickup" ? phoneLast4(order.customerPhone) : "",
    items: (order.items ?? []).map((item) => ({
      name: item.productName ?? "",
      quantity: item.quantity ?? 1,
      extras: (item.modifiers ?? []).map((m) => ((m.quantity ?? 1) > 1 ? `${m.optionName} ×${m.quantity}` : m.optionName ?? "")),
    })),
    notes: (order.notes || "").trim(),
    total: order.total ?? 0,
    stage,
    paid,
    paidWith: paidWithOf(order, paid),
    awaitingOnlinePayment,
    awaitingSitePayment: isUnfinishedSitePayment(order),
    payState: payStateOf(asOrder),
    courierName: type === "delivery" ? (order.courierName ?? "").trim() : "",
    // Same rule as the courier screen and the server ("delivered" asks how it was paid).
    collect: type === "delivery" && awaitsPaymentAtDoor(order) ? order.total ?? 0 : null,
    readyAt: order.readyAt ?? null,
    createdBy: (order.createdBy ?? "").trim(),
    createdAt: order.createdAt ?? "",
  };
  return { ...view, actions: staffActions(view) };
}

/** Newest first; open work (not done / cancelled) before finished. */
export function sortStaffOrders(orders: StaffOrder[]): StaffOrder[] {
  const finished = (o: StaffOrder) => (o.stage === "done" || o.stage === "cancelled" ? 1 : 0);
  return [...orders].sort((a, b) => finished(a) - finished(b) || b.createdAt.localeCompare(a.createdAt));
}

// ---- filters ----

export type TypeFilter = "all" | StaffOrderType;
export type StageFilter = "all" | "new" | "preparing" | "ready" | "done";

/** "ready" includes out for delivery; "done" includes cancelled. */
export function matchesStage(order: Pick<StaffOrder, "stage">, filter: StageFilter): boolean {
  if (filter === "all") return true;
  if (filter === "ready") return order.stage === "ready" || order.stage === "out";
  if (filter === "done") return order.stage === "done" || order.stage === "cancelled";
  return order.stage === filter;
}

export function filterStaffOrders(orders: StaffOrder[], type: TypeFilter, stage: StageFilter): StaffOrder[] {
  return orders.filter((o) => (type === "all" || o.type === type) && matchesStage(o, stage));
}

/** Counts for the chips: each type within the chosen stage, each stage within the chosen type. */
export function staffOrderCounts(orders: StaffOrder[], type: TypeFilter, stage: StageFilter) {
  const byType = { all: 0, dine_in: 0, pickup: 0, delivery: 0 } as Record<TypeFilter, number>;
  const byStage = { all: 0, new: 0, preparing: 0, ready: 0, done: 0 } as Record<StageFilter, number>;
  for (const o of orders) {
    if (matchesStage(o, stage)) {
      byType.all += 1;
      byType[o.type] += 1;
    }
    if (type === "all" || o.type === type) {
      byStage.all += 1;
      for (const s of ["new", "preparing", "ready", "done"] as const) if (matchesStage(o, s)) byStage[s] += 1;
    }
  }
  return { byType, byStage };
}

// ---- alerts ----

/**
 * A new order of any type since the last check (not one this screen just sent, not finished). A site
 * card order never paid is not here at all; once paid it is new — keep only the ids of real work in
 * `previous` (see workIds).
 */
export function newStaffOrders(previous: ReadonlySet<string> | null, orders: readonly StaffOrder[], sentHere: ReadonlySet<string> = new Set()): StaffOrder[] {
  if (!previous) return []; // first load: nothing is "new"
  return orders.filter(
    (o) => !previous.has(o.id) && !o.awaitingSitePayment && o.stage !== "cancelled" && o.stage !== "done" && !sentHere.has(o.orderNumber)
  );
}

/** The ids the alerts remember: every order but a site card order never paid. */
export function workIds(orders: readonly StaffOrder[]): Set<string> {
  return new Set(orders.filter((o) => !o.awaitingSitePayment).map((o) => o.id));
}

/**
 * What the staff screen shows: every order but a site card order never paid (that one is on no
 * regular screen — Admin → Reports only; once paid it shows here and prints).
 */
export function staffWorkOrders<T extends Pick<StaffOrder, "awaitingSitePayment">>(orders: readonly T[]): T[] {
  return orders.filter((o) => !o.awaitingSitePayment);
}

// ---- pickup actions (the server writes them) ----

export type PickupAction = "ready" | "picked_up" | "paid";
export type StaffPatch = Record<string, string | boolean | "now">;
export type PickupDecision =
  | {
      ok: true;
      patch: StaffPatch;
      paid: boolean;
      log?: Omit<PaymentLogEntry, "at">;
      /** A site card order never paid, paid at the counter now: it never printed — print it now. */
      print?: boolean;
    }
  | { ok: false; code: "NOT_PICKUP_ORDER" | "CANCELLED" | "ALREADY_DONE" | "ALREADY_PAID" | "PAID_ONLINE" | "UNPAID_SITE_CARD" };

/**
 * How an unpaid order was settled: paid at the counter (cash / card), or handed over without payment
 * ("none", picked up only — never for a site card order never paid).
 */
export type PickupPayment = PaidWith | "none";

/** The payment part of a counter payment (cash / card), "instead of card" for a site card order. */
function counterPaid(order: StaffOrderInput, actor: string, paidWith: PaidWith): { patch: StaffPatch; log: Omit<PaymentLogEntry, "at"> } {
  const paidVia = paidWith === "card" ? "counter_card" : "cash_counter";
  const insteadOfCard = isCardOnline(order);
  const patch: StaffPatch = { paymentStatus: "paid", paidAt: "now", paidBy: actor, paidVia };
  if (insteadOfCard) patch.paidInsteadOfCard = true;
  return { patch, log: counterPaymentLog({ total: order.total ?? 0 }, insteadOfCard, actor, paidVia) };
}

/**
 * "Ready" / "Picked up" / "Paid" on a pickup order, with who and when. "Paid" works on a card (site)
 * order whose card payment was not finished too (paid at the counter instead). "Picked up" works from
 * any stage (one tap: a missing "ready" time is filled in) and, on an unpaid order, carries how it was
 * settled: cash / card at the counter, or "none" (logged).
 * A site card order never paid moves on (ready / picked up) only with a counter payment (cash / card).
 */
export function decidePickup(order: StaffOrderInput, action: PickupAction, actor: string, paidWith?: PickupPayment): PickupDecision {
  if (order.orderType !== "pickup") return { ok: false, code: "NOT_PICKUP_ORDER" };
  const stage = staffStage(order);
  if (stage === "cancelled") return { ok: false, code: "CANCELLED" };
  const unfinished = isUnfinishedSitePayment(order);
  const counter = paidWith === "cash" || paidWith === "card" ? paidWith : null;
  if (action === "ready") {
    if (stage === "ready" || stage === "done") return { ok: false, code: "ALREADY_DONE" };
    const patch: StaffPatch = { status: toStoredOrderStatus("ready"), readyBy: actor };
    if (!order.readyAt) patch.readyAt = "now";
    if (unfinished) {
      if (!counter) return { ok: false, code: "UNPAID_SITE_CARD" };
      const pay = counterPaid(order, actor, counter);
      return { ok: true, patch: { ...patch, ...pay.patch }, paid: true, log: pay.log, print: true };
    }
    return { ok: true, patch, paid: false };
  }
  if (action === "picked_up") {
    if (stage === "done") return { ok: false, code: "ALREADY_DONE" };
    const patch: StaffPatch = { status: toStoredOrderStatus("delivered"), deliveredAt: "now", completedAt: "now", pickedUpBy: actor };
    // Straight from the kitchen to the customer: the "ready" step happened too.
    if (!order.readyAt) patch.readyAt = "now";
    const unpaid = (order.paymentStatus ?? "pending") !== "paid";
    if (unfinished && !counter) return { ok: false, code: "UNPAID_SITE_CARD" };
    if (unpaid && counter) {
      const pay = counterPaid(order, actor, counter);
      // A site card order never paid never printed: print it now (its record, once).
      return { ok: true, patch: { ...patch, ...pay.patch }, paid: true, log: pay.log, print: unfinished };
    }
    if (unpaid && paidWith === "none") {
      return { ok: true, patch, paid: false, log: { action: "delivered_unpaid", by: actor, amount: Number(order.total) || 0 } };
    }
    return { ok: true, patch, paid: false };
  }
  if ((order.paymentStatus ?? "pending") === "paid") return { ok: false, code: "ALREADY_PAID" };
  const pay = counterPaid(order, actor, paidWith === "card" ? "card" : "cash");
  // A site card order never paid, paid at the counter: now it is an ordinary order — print it.
  return { ok: true, patch: pay.patch, paid: true, log: pay.log, print: unfinished };
}
