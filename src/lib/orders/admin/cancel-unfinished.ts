import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { toIsoTimestamp } from "@/lib/dates/normalize";
import { paidRecordIds, type CloseReadyActor } from "@/lib/orders/admin/close-ready";
import { releaseCancelledOrderBenefits } from "@/lib/loyalty/admin/cancelled-order";
import {
  BULK_CANCEL_LIMIT,
  BULK_CANCEL_REASON,
  bulkCancelRefusal,
  type BulkCancelInput,
  type BulkCancelRefusal,
  type BulkCancelRule,
  type PaidOrderInput,
} from "@/lib/orders/unfinished-payments";

/** Server-only (Admin SDK): Admin → Reports → "Unfinished payment attempts" — the bulk cancel and its log. */

type Stored = BulkCancelInput & PaidOrderInput & { couponCode?: string };

function toStored(id: string, data: Record<string, unknown>): Stored {
  const iso = (v: unknown) => (v ? toIsoTimestamp(v) : null);
  return { ...(data as Stored), id, createdAt: iso(data.createdAt), paidAt: iso(data.paidAt) };
}

/** How many orders are handled side by side (each in its own transaction). */
const PARALLEL = 10;

export type CancelUnfinishedItem = { id: string; /** The order the customer paid instead. */ paidOrderId?: string };

export type CancelUnfinishedResult = {
  ok: true;
  cancelId: string;
  cancelled: number;
  cancelledTotal: number;
  /** Not cancelled after all (paid meanwhile, cancelled, gone…). */
  skipped: { id: string; code: BulkCancelRefusal | "ORDER_NOT_FOUND" | "FAILED" }[];
};

/**
 * Cancels the listed attempts — each checked again against the stored order in its own transaction
 * (still unpaid, still in the rule) — gives back club points / codes / cups used on them, and logs the
 * bulk cancel (who, when, the rule, which). One log entry instead of an email per attempt.
 */
export async function cancelUnfinishedAttempts(
  db: Firestore,
  input: { rule: BulkCancelRule; items: CancelUnfinishedItem[]; actor: CloseReadyActor; now?: number }
): Promise<CancelUnfinishedResult> {
  const items = [...new Map(input.items.map((i) => [i.id, i])).values()].slice(0, BULK_CANCEL_LIMIT);
  const now = input.now ?? Date.now();
  const orders = db.collection(COLLECTIONS.orders);
  const logRef = db.collection(COLLECTIONS.orderBulkCancels).doc();
  const by = input.actor.email || input.actor.name || input.actor.uid;
  const paidRecords = await paidRecordIds(db, items.map((i) => i.id));

  type Outcome =
    | { ok: true; order: Stored; paidOrder: PaidOrderInput | null }
    | { ok: false; code: CancelUnfinishedResult["skipped"][number]["code"] };
  const cancelOne = (item: CancelUnfinishedItem): Promise<Outcome> =>
    db.runTransaction(async (tx): Promise<Outcome> => {
      const ref = orders.doc(item.id);
      const snap = await tx.get(ref);
      if (!snap.exists) return { ok: false, code: "ORDER_NOT_FOUND" };
      const order = toStored(item.id, snap.data() ?? {});
      let paidOrder: PaidOrderInput | null = null;
      if (input.rule.kind === "paidElsewhere" && item.paidOrderId) {
        const paid = await tx.get(orders.doc(item.paidOrderId));
        if (paid.exists) paidOrder = toStored(item.paidOrderId, paid.data() ?? {});
      }
      const refusal = bulkCancelRefusal(order, input.rule, { paidOrder, hasPaidRecord: paidRecords.has(item.id), now });
      if (refusal) return { ok: false, code: refusal };
      tx.update(ref, {
        status: "cancelled",
        cancelledAt: FieldValue.serverTimestamp(),
        cancelReason: BULK_CANCEL_REASON[input.rule.kind],
        cancelledBy: by,
        cancelledInBulk: logRef.id,
      });
      return { ok: true, order, paidOrder };
    });

  const cancelled: { id: string; orderNumber: string; total: number; paidOrderId?: string; paidOrderNumber?: string }[] = [];
  const skipped: CancelUnfinishedResult["skipped"] = [];
  for (let i = 0; i < items.length; i += PARALLEL) {
    const chunk = items.slice(i, i + PARALLEL);
    const outcomes = await Promise.all(
      chunk.map(async (item): Promise<Outcome> => {
        try {
          const outcome = await cancelOne(item);
          if (outcome.ok) await releaseCancelledOrderBenefits(db, item.id, outcome.order.couponCode);
          return outcome;
        } catch (error) {
          // One order that fails never hides the ones that were cancelled: they still reach the log.
          console.error("[orders/cancel-unfinished] failed for one order", {
            orderId: item.id,
            message: error instanceof Error ? error.message : "unknown",
          });
          return { ok: false, code: "FAILED" };
        }
      })
    );
    outcomes.forEach((outcome, index) => {
      const id = chunk[index]!.id;
      if (!outcome.ok) return void skipped.push({ id, code: outcome.code });
      cancelled.push({
        id,
        orderNumber: outcome.order.orderNumber ?? "",
        total: Number(outcome.order.total) || 0,
        ...(outcome.paidOrder ? { paidOrderId: outcome.paidOrder.id, paidOrderNumber: outcome.paidOrder.orderNumber ?? "" } : {}),
      });
    });
  }

  const cancelledTotal = Math.round(cancelled.reduce((sum, o) => sum + o.total, 0) * 100) / 100;
  await logRef.set({
    kind: "unfinished_payments",
    at: FieldValue.serverTimestamp(),
    byUid: input.actor.uid,
    byEmail: input.actor.email,
    byName: input.actor.name,
    rule: input.rule.kind,
    beforeDay: input.rule.kind === "before" ? input.rule.day : null,
    requested: items.length,
    cancelledCount: cancelled.length,
    cancelledTotal,
    cancelled,
    skipped,
  });
  return { ok: true, cancelId: logRef.id, cancelled: cancelled.length, cancelledTotal, skipped };
}
