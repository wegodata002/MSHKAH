/**
 * Digital coffee card (pure; safe in the browser too).
 *
 * Staff add cups at the counter (never the customer). Every N cups earn a free cup (Club settings,
 * 2–20, default 5); redeeming it takes N cups off, so extra cups carry over (4 + 3 = 7 → free cup →
 * 2 left). Changing N keeps the cups already collected: the new number counts from now (enough
 * cups already → the free cup is ready).
 */

/** The default number of cups for a free cup. */
export const COFFEE_CUPS_FOR_GIFT = 5;
export const COFFEE_CUPS_LIMITS = { min: 2, max: 20 } as const;

/** The cups-for-a-free-cup setting, checked (anything else → 5). */
export function readCoffeeCupsForGift(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= COFFEE_CUPS_LIMITS.min && n <= COFFEE_CUPS_LIMITS.max ? n : COFFEE_CUPS_FOR_GIFT;
}
/** Most cups added in one go (one purchase at the till; above 5 the staff member confirms). */
export const COFFEE_MAX_ADD = 30;
/** Adding cups to the same member again within this time asks the staff member first. */
export const COFFEE_RECENT_SECONDS = 60;
/** "Undo last action" stays available this long. */
export const COFFEE_UNDO_MINUTES = 10;

export type CoffeeLedgerKind = "cups" | "gift" | "coupon";

export interface CoffeeLedgerEntry {
  /** = the request id sent by the staff screen (a retried request is not applied twice). */
  id: string;
  memberId: string;
  kind: CoffeeLedgerKind;
  /** Change in cups: +n for added cups, −N for a free cup (N at that time), 0 for a code used at the counter. */
  cups: number;
  cupsAfter: number;
  /** The code marked used at the counter (kind "coupon"). */
  couponCode?: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  createdAt: string;
  undoneAt?: string;
  undoneBy?: string;
}

export function normalizeCups(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Cups shown on the card (0–N) and whether a free cup is waiting. `cupsForGift` = the setting (N). */
export function coffeeCardView(cups: unknown, cupsForGift: number = COFFEE_CUPS_FOR_GIFT): { filled: number; giftReady: boolean; toGift: number; size: number } {
  const size = readCoffeeCupsForGift(cupsForGift);
  const total = normalizeCups(cups);
  const giftReady = total >= size;
  const filled = giftReady ? size : total;
  return { filled, giftReady, toGift: giftReady ? 0 : size - total, size };
}

/** "d***@gmail.com": enough for the staff member to confirm the person, not the full address. */
export function maskEmail(email: unknown): string {
  if (typeof email !== "string" || !email.includes("@")) return "";
  const [local, domain] = email.split("@");
  return `${(local ?? "").slice(0, 1)}***@${domain ?? ""}`;
}

/**
 * Who may undo an entry: whoever did it, or an Admin / Manager; only within 10 minutes, and only
 * the member's latest action that was not undone yet.
 */
export function canUndoCoffeeEntry(
  entry: Pick<CoffeeLedgerEntry, "actorUid" | "createdAt" | "undoneAt">,
  viewer: { uid: string; role: string },
  now: Date,
  isLatest: boolean
): boolean {
  if (!isLatest || entry.undoneAt) return false;
  const age = now.getTime() - Date.parse(entry.createdAt);
  if (!Number.isFinite(age) || age > COFFEE_UNDO_MINUTES * 60_000) return false;
  return entry.actorUid === viewer.uid || viewer.role === "Admin" || viewer.role === "Manager";
}

/** What the staff scan screen shows for one member. */
export interface ScanSummary {
  member: { id: string; name: string; memberNumber: string; maskedEmail: string; status: string };
  coffee: {
    enabled: boolean;
    cups: number;
    filled: number;
    giftReady: boolean;
    toGift: number;
    size: number;
    /** Cups from orders is on: the coffee categories (the staff screen's new order shows the free cup). */
    auto?: { categoryIds: string[] } | null;
  };
  /** Cups from this member's orders (newest first). */
  orders?: Array<{
    orderId: string;
    orderNumber: string;
    status: import("@/lib/loyalty/coffee-order").CoffeeOrderStatus;
    /** Cups this order adds (0 once cancelled). */
    cups: number;
    /** Free cups in it. */
    free: number;
    createdAt: string;
    countedAt: string | null;
  }>;
  /** Codes the member can use now (e.g. the welcome code), for "used at the counter": % or ₪ and the minimum. */
  coupons: Array<{ code: string; percent: number; terms: import("@/lib/loyalty/gift").GiftTerms; expiresAt: string; firstPurchaseOnly: boolean }>;
  history: Array<CoffeeLedgerEntry & { canUndo: boolean }>;
}
