import { money, priceNow } from "@/lib/sales/sale-price";
import { allocateBundlePrice, bundleUnitPrice, type Bundle } from "@/lib/bundles/bundle";
import {
  bundleUnitKey,
  giftValue,
  isCoffeeProduct,
  itemUnitKey,
  pickGiftUnits,
  planCoffeeOrder,
  type CoffeePlan,
  type CoffeeUnitLine,
} from "@/lib/loyalty/coffee-order";

/**
 * The coffee card in a cart (the checkout and the staff screen's new order), worked out like the
 * server does (price-lines): the hot drinks with what one of them costs in this order (a product on
 * its own: its price with add-ons; in a bundle: its share of the bundle price with its add-ons), then
 * the free cups for the member's card. For the customer's eyes only: the server decides.
 */

type CartProduct = { id: string; price: unknown; sales?: unknown; categoryId?: unknown; subcategoryId?: unknown };
type Selection = { priceDelta: number; quantity: number };

export type CartCoffeeLine = CoffeeUnitLine & { product: CartProduct };

export function cartCoffeeLines(input: {
  items: ReadonlyArray<{ product: CartProduct; quantity: number; unitPrice: number }>;
  bundles: ReadonlyArray<{
    quantity: number;
    bundle?: Bundle;
    picks: ReadonlyArray<{ slotId: string; product: CartProduct; selections: ReadonlyArray<Selection> }>;
  }>;
  categoryIds: readonly string[];
  now: number;
}): CartCoffeeLine[] {
  const cats = new Set(input.categoryIds);
  if (cats.size === 0) return [];
  const out: CartCoffeeLine[] = [];
  input.items.forEach((item, i) => {
    if (isCoffeeProduct(item.product, cats)) out.push({ key: itemUnitKey(i), value: money(item.unitPrice), quantity: item.quantity, product: item.product });
  });
  input.bundles.forEach((line, b) => {
    if (!line.picks.some((p) => isCoffeeProduct(p.product, cats))) return;
    const prices = line.picks.map((p) => {
      const n = priceNow(p.product, input.now).price;
      return Number.isFinite(n) ? n : 0;
    });
    const separately = money(prices.reduce((s, n) => s + n, 0));
    const bundlePrice = line.bundle ? bundleUnitPrice(line.bundle, separately) : separately;
    const shares = allocateBundlePrice(bundlePrice, prices);
    line.picks.forEach((pick, i) => {
      if (!isCoffeeProduct(pick.product, cats)) return;
      const extras = pick.selections.reduce((s, x) => s + (Number(x.priceDelta) || 0) * (Number(x.quantity) || 0), 0);
      out.push({ key: bundleUnitKey(b, i), value: money((shares[i] ?? 0) + extras), quantity: line.quantity, product: pick.product });
    });
  });
  return out;
}

export type CartCoffee = {
  lines: CartCoffeeLine[];
  plan: CoffeePlan;
  /** One key per free cup (the ones chosen, then the cheapest). */
  giftKeys: string[];
  discount: number;
};

/** The free cups of a cart for a member with `cups` on the card (null when there are no hot drinks). */
export function cartCoffee(lines: CartCoffeeLine[], card: { cups: number; size: number }, prefer: readonly string[] = []): CartCoffee | null {
  const hotUnits = lines.reduce((s, l) => s + l.quantity, 0);
  if (hotUnits === 0) return null;
  const plan = planCoffeeOrder({ cups: card.cups, size: card.size, hotUnits });
  const giftKeys = pickGiftUnits(lines, plan.free, prefer);
  return { lines, plan, giftKeys, discount: giftValue(lines, giftKeys) };
}

/**
 * The member taps a hot drink: it becomes a free cup. One free cup: it replaces the one chosen. Several:
 * it goes first and the last one chosen drops (a drink already chosen just moves first).
 */
export function chooseGift(current: readonly string[], key: string, free: number): string[] {
  if (free <= 0) return [];
  const rest = [...current];
  const at = rest.indexOf(key);
  if (at >= 0) rest.splice(at, 1);
  return [key, ...rest].slice(0, free);
}
