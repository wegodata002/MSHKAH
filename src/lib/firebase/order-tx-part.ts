import type { Firestore, Transaction } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";

/**
 * Something saved in the SAME transaction as a new order (e.g. the coffee card's cups). `read` runs
 * first in the transaction (Firestore: all reads before writes) and may throw to save nothing;
 * `write` runs before the order is written, with the new order's id.
 */
export type OrderTxPart = {
  read: (tx: Transaction) => Promise<void>;
  write: (tx: Transaction, orderId: string) => void;
};

/** Save an order (and its parts) in one transaction; no parts → the plain add, as before. */
export async function saveOrderWithParts(db: Firestore, order: Record<string, unknown>, parts: readonly OrderTxPart[] = []): Promise<string> {
  const orderRef = db.collection(COLLECTIONS.orders).doc();
  if (parts.length === 0) {
    await orderRef.set(order);
    return orderRef.id;
  }
  await db.runTransaction(async (tx) => {
    for (const part of parts) await part.read(tx);
    for (const part of parts) part.write(tx, orderRef.id);
    tx.set(orderRef, order);
  });
  return orderRef.id;
}
