import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { toIsoTimestamp } from "@/lib/dates/normalize";
import { localParts, localToDate } from "@/lib/fulfillment/availability";
import { awardLoyaltyPointsForOrder } from "@/lib/loyalty/order-hook";
import { paymentLogWrite } from "@/lib/orders/admin/payment-log";
import { enqueueNewOrderPrintJob } from "@/lib/print-jobs/jobs";
import {
  decidePickup,
  sortStaffOrders,
  staffWorkOrders,
  toStaffOrder,
  type PickupAction,
  type PickupPayment,
  type StaffOrder,
  type StaffOrderInput,
  type StaffPatch,
} from "@/lib/staff/today-orders";

/** Server-only (Admin SDK): the staff screen's "Today's orders" and the pickup actions. */

/** Midnight in Jerusalem of the given moment's day. */
export function startOfJerusalemDay(now = new Date()): Date {
  const p = localParts(now);
  return localToDate({ year: p.year, month: p.month, day: p.day }, 0);
}

function toInput(id: string, data: Record<string, unknown>): StaffOrderInput {
  const iso = (v: unknown) => (v ? toIsoTimestamp(v) : null);
  return {
    ...(data as StaffOrderInput),
    id,
    readyAt: iso(data.readyAt),
    outForDeliveryAt: iso(data.outForDeliveryAt),
    createdAt: iso(data.createdAt) ?? "",
  };
}

/** Most orders one day can have on this screen (a single read, never the whole collection). */
export const TODAY_ORDERS_LIMIT = 300;

/**
 * Today's (Jerusalem) orders of every type. One range on `createdAt` (a single-field index Firestore
 * keeps by itself — no new index), at most TODAY_ORDERS_LIMIT.
 */
export async function listTodayStaffOrders(db: Firestore, now = new Date()): Promise<StaffOrder[]> {
  const snap = await db
    .collection(COLLECTIONS.orders)
    .where("createdAt", ">=", Timestamp.fromDate(startOfJerusalemDay(now)))
    .limit(TODAY_ORDERS_LIMIT)
    .get();
  const orders = snap.docs.map((doc) => toStaffOrder(toInput(doc.id, doc.data()))).filter((o): o is StaffOrder => o !== null);
  // A site card order the customer did not finish paying never reaches the staff screen.
  return sortStaffOrders(staffWorkOrders(orders));
}

function toWrite(patch: StaffPatch): Record<string, unknown> {
  const write: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) write[key] = value === "now" ? FieldValue.serverTimestamp() : value;
  return write;
}

export type StaffActionResult = { ok: true } | { ok: false; code: string };

/** "Ready" / "Picked up" / "Paid" on one pickup order, in a transaction. Club points follow a payment. */
export async function actOnPickup(
  db: Firestore,
  input: { orderId: string; action: PickupAction; actor: string; paidWith?: PickupPayment }
): Promise<StaffActionResult> {
  const ref = db.collection(COLLECTIONS.orders).doc(input.orderId);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { ok: false as const, code: "ORDER_NOT_FOUND" };
    const decision = decidePickup(toInput(snap.id, snap.data() ?? {}), input.action, input.actor, input.paidWith);
    if (!decision.ok) return decision;
    tx.update(ref, { ...toWrite(decision.patch), ...(decision.log ? paymentLogWrite(decision.log) : {}) });
    return { ok: true as const, paid: decision.paid, print: decision.print === true };
  });
  if (!result.ok) return result;
  if (result.paid) await awardLoyaltyPointsForOrder(input.orderId, db).catch(() => undefined);
  // A site card order prints when the card payment goes through; paid at the counter / prepared
  // anyway instead, it prints now (once: the job id is unique per order).
  if (result.print) {
    await enqueueNewOrderPrintJob(input.orderId, { ignoreAutoPrintGate: true }).catch((error) =>
      console.error("[staff/orders] print failed:", error instanceof Error ? error.message : error)
    );
  }
  return { ok: true };
}
