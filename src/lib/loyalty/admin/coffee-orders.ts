import type { Firestore } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";
import type { OrderTxPart } from "@/lib/firebase/order-tx-part";
import type { LoyaltyMember, LoyaltySettings } from "@/lib/loyalty/types";
import { normalizeCups } from "@/lib/loyalty/coffee";
import {
  CoffeeUnavailableError,
  cupsOnPaid,
  cupsToReverse,
  type CoffeeOrderContext,
  type CoffeeOrderEntry,
  type CoffeePlan,
} from "@/lib/loyalty/coffee-order";
import type { PricedCoffee } from "@/lib/orders/price-lines";
import { loyaltyLog } from "@/lib/loyalty/admin/log";

/**
 * Coffee card from orders (server only). One ledger entry per order, `coffee:<orderId>`, in the
 * coffee ledger (server only), written in the SAME transaction as the order:
 *   - cups already on the card used for a free cup come off right away ("held"), so they can never be
 *     used twice, even by two orders at the same moment;
 *   - cups the order adds are added when it is paid ("pending" → "counted"), from the same places
 *     that give the club points;
 *   - a cancelled order, or a failed card payment, puts the card back as it was ("reversed"; never
 *     below 0), once.
 * The card charge reads the free cups from this entry, never from the member's card.
 */

const ledger = (db: Firestore) => db.collection(COLLECTIONS.loyaltyCoffeeLedger);
const members = (db: Firestore) => db.collection(COLLECTIONS.loyaltyMembers);
export const coffeeOrderEntryId = (orderId: string) => `coffee:${orderId}`;

export { CoffeeUnavailableError };
export type { CoffeeOrderContext };

/**
 * The coffee card on orders, when the manager has switched it on (coffee card and "from orders"):
 * the cups for a free cup and the coffee categories (the chosen one and its subcategories). null = off.
 */
export async function readCoffeeOrderContext(
  db: Firestore,
  settings: Pick<LoyaltySettings, "coffeeCardEnabled" | "coffeeAutoEnabled" | "coffeeCupsForGift" | "coffeeCategoryId">
): Promise<CoffeeOrderContext | null> {
  if (!settings.coffeeCardEnabled || !settings.coffeeAutoEnabled) return null;
  const root = settings.coffeeCategoryId.trim();
  if (!root) return null;
  // One equality filter: no index needed.
  const subs = await db.collection(COLLECTIONS.categories).where("parentId", "==", root).get();
  return { size: settings.coffeeCupsForGift, categoryIds: [root, ...subs.docs.map((d) => d.id)] };
}

export type CoffeeHold = {
  memberId: string;
  orderNumber: string;
  plan: CoffeePlan;
  priced: PricedCoffee;
  categoryIds: string[];
  channel: "web" | "staff";
  actor?: { uid: string; name: string; role: string } | null;
  now: Date;
};

/** The order's coffee-card part, saved in the order's transaction (see saveOrderWithParts). */
export function coffeeOrderTxPart(db: Firestore, hold: CoffeeHold): OrderTxPart {
  const memberRef = members(db).doc(hold.memberId);
  let cups = 0;
  return {
    async read(tx) {
      const snap = await tx.get(memberRef);
      const member = snap.exists ? (snap.data() as LoyaltyMember) : null;
      if (!member || member.status !== "active") throw new CoffeeUnavailableError("not_member");
      cups = normalizeCups(member.coffeeCups);
      // The cups used for the free cups must still be on the card (another order may have used them).
      if (hold.plan.net < 0 && cups < -hold.plan.net) throw new CoffeeUnavailableError("changed");
    },
    write(tx, orderId) {
      const nowIso = hold.now.toISOString();
      const held = hold.plan.net < 0;
      const entry: CoffeeOrderEntry = {
        id: coffeeOrderEntryId(orderId),
        memberId: hold.memberId,
        kind: "order",
        orderId,
        orderNumber: hold.orderNumber,
        status: held ? "held" : "pending",
        cups: hold.plan.net,
        cupsAfter: held ? cups + hold.plan.net : cups,
        hotUnits: hold.plan.hotUnits,
        paid: hold.plan.paid,
        free: hold.priced.giftKeys.length,
        size: hold.plan.size,
        giftKeys: hold.priced.giftKeys,
        giftValueMinor: Math.round(hold.priced.discount * 100),
        categoryIds: hold.categoryIds,
        channel: hold.channel,
        actorUid: hold.actor?.uid ?? "system",
        actorName: hold.actor?.name ?? "",
        actorRole: hold.actor?.role ?? "",
        createdAt: nowIso,
      };
      tx.set(ledger(db).doc(entry.id), entry);
      if (held) tx.set(memberRef, { coffeeCups: cups + hold.plan.net, updatedAt: nowIso }, { merge: true });
    },
  };
}

/**
 * The order was paid: its cups go on the card (cups held at creation are off already). Once: a
 * second call, a reversed order or an order without a coffee entry changes nothing.
 */
export async function countCoffeeForPaidOrder(db: Firestore, orderId: string, now = new Date()): Promise<{ cups: number } | null> {
  const entryRef = ledger(db).doc(coffeeOrderEntryId(orderId));
  const result = await db.runTransaction(async (tx) => {
    const entrySnap = await tx.get(entryRef);
    if (!entrySnap.exists) return null;
    const entry = entrySnap.data() as CoffeeOrderEntry;
    if (entry.kind !== "order" || entry.orderId !== orderId) return null;
    // A card payment that failed gave the cups back and dropped the free cup; paid after all (in full,
    // since the charge no longer has the free cup): every hot drink is a cup.
    const afterFailure = entry.status === "reversed" && entry.reversedReason === "payment_failed";
    if (entry.status !== "held" && entry.status !== "pending" && !afterFailure) return null;
    const memberRef = members(db).doc(entry.memberId);
    const memberSnap = await tx.get(memberRef);
    const nowIso = now.toISOString();
    const add = afterFailure ? Math.max(0, entry.hotUnits) : cupsOnPaid(entry);
    if (afterFailure) {
      // Recorded as an order without a free cup, so a later cancel takes these cups off.
      entry.free = 0;
      entry.cups = add;
    }
    const member = memberSnap.exists ? (memberSnap.data() as LoyaltyMember) : null;
    const cupsAfter = normalizeCups(member?.coffeeCups) + add;
    if (member) {
      tx.set(
        memberRef,
        {
          coffeeCups: cupsAfter,
          ...(entry.free > 0 ? { coffeeRewardsRedeemed: normalizeCups(member.coffeeRewardsRedeemed) + entry.free } : {}),
          coffeeLastOrderAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }
    tx.set(
      entryRef,
      { status: "counted", countedAt: nowIso, cupsAfter, ...(afterFailure ? { cups: add, free: 0, paid: entry.hotUnits, giftKeys: [], giftValueMinor: 0 } : {}) },
      { merge: true }
    );
    return { cups: add, memberId: entry.memberId };
  });
  if (result) loyaltyLog("coffee.counted", { orderId, memberId: result.memberId, cups: result.cups });
  return result ? { cups: result.cups } : null;
}

/**
 * Cancelled order / failed card payment: the card goes back as it was before this order, once. Cups
 * added come off (never below 0), cups used for a free cup come back. Returns the change made.
 */
export async function reverseCoffeeForOrder(
  db: Firestore,
  orderId: string,
  reason: "cancelled" | "payment_failed",
  now = new Date()
): Promise<number> {
  const entryRef = ledger(db).doc(coffeeOrderEntryId(orderId));
  const result = await db.runTransaction(async (tx) => {
    const entrySnap = await tx.get(entryRef);
    if (!entrySnap.exists) return null;
    const entry = entrySnap.data() as CoffeeOrderEntry;
    if (entry.kind !== "order" || entry.orderId !== orderId || entry.status === "reversed") return null;
    const memberRef = members(db).doc(entry.memberId);
    const memberSnap = await tx.get(memberRef);
    const nowIso = now.toISOString();
    const member = memberSnap.exists ? (memberSnap.data() as LoyaltyMember) : null;
    const before = normalizeCups(member?.coffeeCups);
    const after = Math.max(0, before + cupsToReverse(entry));
    if (member) {
      tx.set(
        memberRef,
        {
          coffeeCups: after,
          ...(entry.status === "counted" && entry.free > 0
            ? { coffeeRewardsRedeemed: Math.max(0, normalizeCups(member.coffeeRewardsRedeemed) - entry.free) }
            : {}),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }
    tx.set(entryRef, { status: "reversed", reversedAt: nowIso, reversedReason: reason, reversedCups: after - before, cupsAfter: after }, { merge: true });
    return { change: after - before, memberId: entry.memberId };
  });
  if (result) loyaltyLog("coffee.reversed", { orderId, memberId: result.memberId, change: result.change, reason });
  return result?.change ?? 0;
}

/**
 * The card charge: the free cups this order still has (not reversed), as priced when it was placed —
 * which units and the coffee categories then. null = none (the order is charged in full).
 */
export async function coffeeForCharge(db: Firestore, orderId: string): Promise<{ free: number; prefer: string[]; categoryIds: string[] } | null> {
  const snap = await ledger(db).doc(coffeeOrderEntryId(orderId)).get();
  if (!snap.exists) return null;
  const entry = snap.data() as CoffeeOrderEntry;
  if (entry.kind !== "order" || entry.orderId !== orderId || entry.status === "reversed" || !(entry.free > 0)) return null;
  return {
    free: entry.free,
    prefer: Array.isArray(entry.giftKeys) ? entry.giftKeys.filter((k) => typeof k === "string") : [],
    categoryIds: Array.isArray(entry.categoryIds) ? entry.categoryIds.filter((k) => typeof k === "string") : [],
  };
}
