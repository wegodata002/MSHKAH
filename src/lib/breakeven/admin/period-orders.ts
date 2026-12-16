import { Timestamp, type Firestore, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { jerusalemBoundsOfDay, normalizeRange } from "@/lib/orders/list-filters";

/** Orders read per request (Firestore pages). */
const PAGE = 500;
/** A safety stop far above any real period (100 pages). */
const MAX_DOCS = 50_000;

/**
 * Server-only (Admin SDK): every order of a break-even period ("YYYY-MM-DD" days, Israel time),
 * not just the first 2,000 in no order. Two ranges, each on one field (indexes Firestore keeps by
 * itself): orders paid in the period (paidAt) and orders placed in it (createdAt, for older paid
 * orders without paidAt). Read in pages and merged by id.
 */
export async function readPeriodOrders(db: Firestore, from: string, to: string): Promise<QueryDocumentSnapshot[]> {
  const range = normalizeRange(from, to);
  if (!range) return [];
  const start = Timestamp.fromDate(jerusalemBoundsOfDay(range.from).start);
  const end = Timestamp.fromDate(jerusalemBoundsOfDay(range.to).end);
  const byId = new Map<string, QueryDocumentSnapshot>();

  for (const field of ["paidAt", "createdAt"] as const) {
    let last: QueryDocumentSnapshot | null = null;
    for (;;) {
      let query = db
        .collection(COLLECTIONS.orders)
        .where(field, ">=", start)
        .where(field, "<", end)
        .orderBy(field)
        .limit(PAGE);
      if (last) query = query.startAfter(last);
      const snap = await query.get();
      for (const doc of snap.docs) byId.set(doc.id, doc);
      if (snap.size < PAGE || byId.size >= MAX_DOCS) break;
      last = snap.docs[snap.docs.length - 1]!;
    }
  }
  return [...byId.values()];
}
