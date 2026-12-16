import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { PaymentLogEntry } from "@/lib/orders/payment-state";

/** Server-only: the write that adds one entry to the order's payment log (time = now). */
export function paymentLogWrite(entry: Omit<PaymentLogEntry, "at">): { paymentLog: FieldValue } {
  return { paymentLog: FieldValue.arrayUnion({ ...entry, at: Timestamp.now() }) };
}
