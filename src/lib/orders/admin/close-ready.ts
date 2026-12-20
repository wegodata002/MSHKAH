import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { toIsoTimestamp } from "@/lib/dates/normalize";
import {
  CLOSE_READY_LIMIT,
  decideCloseReady,
  splitCloseReady,
  type CloseReadyInput,
  type CloseReadyPreview,
} from "@/lib/orders/close-ready";

/** Server-only (Admin SDK): Admin → Orders → "Close ready orders" — the list, the close and its log. */

/** Stored statuses that mean "ready" (older orders may carry an alias). */
const READY_STORED = ["ready", "done", "awaiting_pickup", "awaiting-pickup"];

function toInput(id: string, data: Record<string, unknown>): CloseReadyInput {
  const iso = (v: unknown) => (v ? toIsoTimestamp(v) : null);
  return { ...(data as CloseReadyInput), id, readyAt: iso(data.readyAt), createdAt: iso(data.createdAt) };
}

/** Order ids with a verified payment record ("paid"), even if the order itself still says pending. */
export async function paidRecordIds(db: Firestore, orderIds: string[]): Promise<Set<string>> {
  const paid = new Set<string>();
  for (let i = 0; i < orderIds.length; i += 30) {
    const chunk = orderIds.slice(i, i + 30);
    const snap = await db.collection(COLLECTIONS.payments).where("orderId", "in", chunk).get();
    for (const doc of snap.docs) {
      const data = doc.data() as { orderId?: string; status?: string };
      if (data.status === "paid" && data.orderId) paid.add(data.orderId);
    }
  }
  return paid;
}

/** Every order still "ready" (any day): paid ones to close, unpaid ones listed apart. */
export async function listCloseReady(db: Firestore): Promise<CloseReadyPreview> {
  const snap = await db.collection(COLLECTIONS.orders).where("status", "in", READY_STORED).limit(CLOSE_READY_LIMIT * 2).get();
  const orders = snap.docs.map((doc) => toInput(doc.id, doc.data()));
  const paid = await paidRecordIds(
    db,
    orders.filter((o) => o.paymentStatus !== "paid").map((o) => o.id)
  );
  return splitCloseReady(orders, paid);
}

export type CloseReadyActor = { uid: string; email: string; name: string };

export type CloseReadyResult = {
  ok: true;
  closeId: string | null;
  closed: number;
  closedTotal: number;
  /** Orders not closed after all (changed meanwhile, not paid, gone). */
  skipped: { id: string; code: string }[];
};

/**
 * Closes the listed orders as delivered — each checked again against the stored order (still ready,
 * paid) in its own transaction — and logs the close (who, when, how many, which).
 */
export async function closeReadyOrders(db: Firestore, input: { orderIds: string[]; actor: CloseReadyActor }): Promise<CloseReadyResult> {
  const ids = [...new Set(input.orderIds)].slice(0, CLOSE_READY_LIMIT);
  if (ids.length === 0) return { ok: true, closeId: null, closed: 0, closedTotal: 0, skipped: [] };
  const logRef = db.collection(COLLECTIONS.orderDayCloses).doc();
  const paid = await paidRecordIds(db, ids);
  const by = input.actor.email || input.actor.name || input.actor.uid;

  const closed: { id: string; orderNumber: string; total: number }[] = [];
  const skipped: { id: string; code: string }[] = [];
  for (const id of ids) {
    const ref = db.collection(COLLECTIONS.orders).doc(id);
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { ok: false as const, code: "ORDER_NOT_FOUND" };
      const order = toInput(snap.id, snap.data() ?? {});
      const decision = decideCloseReady(order, paid, by, logRef.id);
      if (!decision.ok) return decision;
      const write: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(decision.patch)) write[key] = value === "now" ? FieldValue.serverTimestamp() : value;
      tx.update(ref, write);
      return { ok: true as const, orderNumber: order.orderNumber ?? "", total: Number(order.total) || 0 };
    });
    if (outcome.ok) closed.push({ id, orderNumber: outcome.orderNumber, total: outcome.total });
    else skipped.push({ id, code: outcome.code });
  }

  const closedTotal = Math.round(closed.reduce((sum, o) => sum + o.total, 0) * 100) / 100;
  await logRef.set({
    at: FieldValue.serverTimestamp(),
    byUid: input.actor.uid,
    byEmail: input.actor.email,
    byName: input.actor.name,
    requested: ids.length,
    closedCount: closed.length,
    closedTotal,
    closedOrderIds: closed.map((o) => o.id),
    closedOrderNumbers: closed.map((o) => o.orderNumber),
    skipped,
  });
  return { ok: true, closeId: logRef.id, closed: closed.length, closedTotal, skipped };
}
