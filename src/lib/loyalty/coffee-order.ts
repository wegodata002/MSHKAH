/**
 * Coffee card from orders (pure; the checkout, the staff screen and the server use the same rules).
 *
 * A club member's order counts every unit of a product from the coffee category (Club settings,
 * default "hot-drinks"; its subcategories too), alone or inside a bundle. Going through the hot drinks
 * one by one: a paid drink adds a cup; when the card is full (N cups), the next drink is free and N
 * cups come off. So 7 hot drinks on an empty card → 1 free, the card ends at 1; extra cups carry over.
 * The free cup itself is not a cup on the card (same as a free cup redeemed at the counter).
 *
 * The free cup is the cheapest hot drink of the order unless the customer chooses another one; its
 * add-ons are free too (its whole price in this order). It comes off the products before the coupon,
 * the delivery minimums and the points (see price-lines / server-order).
 */

/** Default coffee category (Admin → Categories, "שתייה חמה"). */
export const COFFEE_DEFAULT_CATEGORY_ID = "hot-drinks";
/** Adding cups by hand within this time of cups from an order asks the staff member first. */
export const COFFEE_ORDER_RECENT_MINUTES = 30;
/** Above this many cups added by hand, the staff member confirms. */
export const COFFEE_CONFIRM_ABOVE = 5;

export type CoffeePlan = {
  /** Hot drinks in the order (units). */
  hotUnits: number;
  /** Free cups in this order. */
  free: number;
  /** Paid hot drinks (cups added to the card). */
  paid: number;
  /** Change on the card: paid − N × free. Negative = cups already on the card are used now. */
  net: number;
  cupsBefore: number;
  cupsAfter: number;
  size: number;
};

/** The order's effect on the card (see the file comment). */
export function planCoffeeOrder(input: { cups: number; size: number; hotUnits: number }): CoffeePlan {
  const size = Math.max(1, Math.floor(input.size));
  const before = Math.max(0, Math.floor(Number(input.cups) || 0));
  const units = Math.max(0, Math.floor(Number(input.hotUnits) || 0));
  let cups = before;
  let free = 0;
  for (let i = 0; i < units; i++) {
    if (cups >= size) {
      free += 1;
      cups -= size;
    } else {
      cups += 1;
    }
  }
  return { hotUnits: units, free, paid: units - free, net: cups - before, cupsBefore: before, cupsAfter: cups, size };
}

/** A product counts for the card: its category or subcategory is one of the coffee categories. */
export function isCoffeeProduct(
  product: { categoryId?: unknown; subcategoryId?: unknown } | null | undefined,
  categoryIds: ReadonlySet<string> | readonly string[]
): boolean {
  if (!product) return false;
  const set = categoryIds instanceof Set ? categoryIds : new Set(categoryIds as readonly string[]);
  if (set.size === 0) return false;
  const cat = typeof product.categoryId === "string" ? product.categoryId.trim() : "";
  const sub = typeof product.subcategoryId === "string" ? product.subcategoryId.trim() : "";
  return (!!cat && set.has(cat)) || (!!sub && set.has(sub));
}

/**
 * Which unit of the order a cup is: `i:<line>` for a product on its own (its index in the order's
 * lines), `b:<bundle>:<pick>` for a product in a bundle (the bundle's index and the product's place
 * among its picks — a part that takes 2 drinks has 2 picks, each its own unit).
 */
export function itemUnitKey(index: number): string {
  return `i:${index}`;
}
export function bundleUnitKey(index: number, pickIndex: number): string {
  return `b:${index}:${pickIndex}`;
}

const KEY = /^(i:\d{1,3}|b:\d{1,3}:\d{1,2})$/;
export function isUnitKey(value: unknown): value is string {
  return typeof value === "string" && KEY.test(value);
}

export type CoffeeUnitLine = { key: string; value: number; quantity: number };

/**
 * The free cups: the ones chosen first (a key once per unit, never more than its quantity, unknown
 * keys ignored), then the cheapest of the rest (the first one on a tie). Returns one key per free cup.
 */
export function pickGiftUnits(lines: readonly CoffeeUnitLine[], free: number, prefer: readonly string[] = []): string[] {
  const left = new Map<string, number>();
  for (const l of lines) left.set(l.key, (left.get(l.key) ?? 0) + Math.max(0, Math.floor(l.quantity)));
  const out: string[] = [];
  const take = (key: string) => {
    const n = left.get(key) ?? 0;
    if (n <= 0) return false;
    left.set(key, n - 1);
    out.push(key);
    return true;
  };
  for (const key of prefer) {
    if (out.length >= free) break;
    take(key);
  }
  const byPrice = lines
    .map((l, order) => ({ ...l, order }))
    .sort((a, b) => a.value - b.value || a.order - b.order);
  for (const l of byPrice) {
    while (out.length < free && take(l.key)) {
      /* take as many of the cheapest as needed */
    }
    if (out.length >= free) break;
  }
  return out;
}

/** Sum of the free cups' values (₪, rounded to agorot). */
export function giftValue(lines: readonly CoffeeUnitLine[], keys: readonly string[]): number {
  const value = new Map(lines.map((l) => [l.key, l.value]));
  return Math.round(keys.reduce((sum, k) => sum + (value.get(k) ?? 0), 0) * 100) / 100;
}

/** The order's coffee-card record (server ledger, `coffee:<orderId>`): what it did to the card. */
export type CoffeeOrderStatus =
  /** Created; cups used for a free cup were taken off the card already; waiting for the payment. */
  | "held"
  /** Created; nothing taken off; the cups are added when it is paid. */
  | "pending"
  /** Paid: the cups are on the card. */
  | "counted"
  /** Cancelled or the card payment failed: the card is as before this order (never below 0). */
  | "reversed";

export type CoffeeOrderEntry = {
  id: string;
  memberId: string;
  kind: "order";
  orderId: string;
  orderNumber: string;
  status: CoffeeOrderStatus;
  /** The card change: + cups, − cups used for free cups (as in CoffeeLedgerEntry). */
  cups: number;
  cupsAfter: number;
  hotUnits: number;
  paid: number;
  free: number;
  size: number;
  /** The free cups (unit keys) and what they were worth, for the card charge and the screens. */
  giftKeys: string[];
  giftValueMinor: number;
  /** The coffee categories when the order was placed (the card charge uses the same). */
  categoryIds: string[];
  channel: "web" | "staff";
  actorUid: string;
  actorName: string;
  actorRole: string;
  createdAt: string;
  countedAt?: string;
  reversedAt?: string;
  reversedReason?: "cancelled" | "payment_failed";
  /** What the reversal actually changed (it stops at 0). */
  reversedCups?: number;
};

/** The card change to apply when the order is paid (cups held at creation are already off). */
export function cupsOnPaid(entry: Pick<CoffeeOrderEntry, "status" | "cups">): number {
  return entry.status === "pending" && entry.cups > 0 ? entry.cups : 0;
}

/** The card change that undoes the order now (before clamping at 0). */
export function cupsToReverse(entry: Pick<CoffeeOrderEntry, "status" | "cups">): number {
  if (entry.status === "held") return -entry.cups; // gives back the cups used (cups < 0)
  if (entry.status === "counted") return -entry.cups; // takes off what was added, or gives back what was used
  return 0; // pending: nothing was applied; reversed: done already
}

/** The coffee card on orders (Club settings): cups for a free cup and the coffee categories. */
export type CoffeeOrderContext = { size: number; categoryIds: string[] };

/** Thrown inside the order's save transaction: nothing is saved. */
export class CoffeeUnavailableError extends Error {
  constructor(readonly reason: "changed" | "not_member") {
    super(`coffee ${reason}`);
  }
}

/** A free cup on the order document (for the screens, receipts and emails). */
export type OrderCoffeeGift = {
  cups: number;
  items: Array<{ productId: string; productName: string; value: number }>;
};

/** The free cups of an order document, checked (nothing when it has none). */
export function readOrderCoffee(doc: { coffeeDiscount?: unknown; coffeeGift?: unknown }): { coffeeDiscount?: number; coffeeGift?: OrderCoffeeGift } {
  const discount = Math.round((Number(doc.coffeeDiscount) || 0) * 100) / 100;
  if (!(discount > 0)) return {};
  const raw = doc.coffeeGift as { items?: unknown } | null | undefined;
  const items = (Array.isArray(raw?.items) ? raw!.items : [])
    .map((i) => i as { productId?: unknown; productName?: unknown; value?: unknown })
    .map((i) => ({ productId: String(i.productId ?? ""), productName: String(i.productName ?? ""), value: Math.max(0, Number(i.value) || 0) }));
  return { coffeeDiscount: discount, coffeeGift: { cups: Math.max(1, items.length), items } };
}

/** "הפוך, אמריקנו" — the free cups' names (each once, in order). */
export function coffeeGiftNames(gift: OrderCoffeeGift | undefined): string {
  return [...new Set((gift?.items ?? []).map((i) => i.productName).filter(Boolean))].join(", ");
}
