import { money } from "@/lib/sales/sale-price";
import { bundleUnitPrice, productFitsSlot, slotCount, type Bundle, type BundleSlot } from "@/lib/bundles/bundle";
import type { SelectedModifier } from "@/types/modifiers";

/**
 * The cart's bundle hint: products in the cart that fill part of a bundle on now → "Add a croissant
 * and get the bundle for ₪30". Pure: the cart and the assistant's cart use it. The bundle chooser
 * opens with these products already chosen; the server prices the order again as always.
 */

/** A product line in the cart (one line may hold several units). */
export type HintCartLine = {
  lineId: string;
  productId: string;
  quantity: number;
  selections: SelectedModifier[];
  notes?: string;
};

/** A product of the menu now. */
export type HintProduct = { id: string; categoryId?: unknown; priceNow: number; orderable: boolean };

/** One unit from the cart put into a part of the bundle. */
export type HintMatch = { slotId: string; lineId: string; productId: string; selections: SelectedModifier[]; notes?: string };

/** What is still missing in one part. */
export type HintMissing = {
  slot: BundleSlot;
  /** How many products the part still needs. */
  count: number;
  /** The products that can fill it now (orderable), cheapest first. */
  optionIds: string[];
};

export type BundleHint = {
  bundle: Bundle;
  matched: HintMatch[];
  missing: HintMissing[];
  missingUnits: number;
  /** The bundle's price for these products (never above them bought separately). */
  price: number;
  /** The cart's products + the cheapest missing ones, bought separately now. */
  separately: number;
  save: number;
  /** false: the missing part has products at different prices, so the saving is "at least". */
  exactSave: boolean;
};

/** Parts with a single product first, then lists, then categories: the more specific part takes a product first. */
const KIND_ORDER: Record<BundleSlot["kind"], number> = { fixed: 0, choice: 1, category: 2 };

export const MAX_HINT_MISSING = 2;

/** The best hint for one bundle, or null (nothing in the cart fits, too much missing, no saving, a part can't be filled now). */
export function bundleHintFor(
  bundle: Bundle,
  lines: readonly HintCartLine[],
  products: ReadonlyMap<string, HintProduct>,
  maxMissing = MAX_HINT_MISSING
): BundleHint | null {
  // The cart as single units, in cart order; only products on the menu now.
  const units = lines.flatMap((line) => {
    const product = products.get(line.productId);
    const qty = Math.floor(Number(line.quantity));
    if (!product || !product.orderable || !Number.isFinite(qty) || qty <= 0) return [];
    return Array.from({ length: qty }, () => ({ line, product }));
  });
  if (units.length === 0) return null;

  const used = new Set<number>();
  const matched: HintMatch[] = [];
  const missing: HintMissing[] = [];
  const slots = bundle.slots.map((slot, i) => ({ slot, i })).sort((a, b) => KIND_ORDER[a.slot.kind] - KIND_ORDER[b.slot.kind] || a.i - b.i);
  const catalog = [...products.values()];
  let separately = 0;
  let exactSave = true;

  for (const { slot } of slots) {
    let filled = 0;
    for (let u = 0; u < units.length && filled < slotCount(slot); u++) {
      if (used.has(u)) continue;
      const { line, product } = units[u]!;
      if (!productFitsSlot(slot, product)) continue;
      used.add(u);
      filled += 1;
      separately += product.priceNow;
      matched.push({ slotId: slot.id, lineId: line.lineId, productId: product.id, selections: line.selections, ...(line.notes ? { notes: line.notes } : {}) });
    }
    const need = slotCount(slot) - filled;
    if (need === 0) continue;
    const options = catalog
      .filter((p) => p.orderable && Number.isFinite(p.priceNow) && productFitsSlot(slot, p))
      .sort((a, b) => a.priceNow - b.priceNow || a.id.localeCompare(b.id));
    if (options.length === 0) return null;
    if (options[options.length - 1]!.priceNow !== options[0]!.priceNow) exactSave = false;
    separately += options[0]!.priceNow * need;
    missing.push({ slot, count: need, optionIds: options.map((o) => o.id) });
  }

  const missingUnits = missing.reduce((s, m) => s + m.count, 0);
  if (matched.length === 0 || missingUnits > maxMissing) return null;
  separately = money(separately);
  const price = bundleUnitPrice(bundle, separately);
  const save = money(separately - price);
  if (save <= 0) return null;
  // Missing parts in the bundle's own order (as the chooser shows them).
  missing.sort((a, b) => bundle.slots.indexOf(a.slot) - bundle.slots.indexOf(b.slot));
  return { bundle, matched, missing, missingUnits, price, separately, save, exactSave };
}

/**
 * The one hint to show: the biggest saving (then the fewest missing, then the bundle id), from the
 * bundles on now that were not closed with ✕.
 */
export function findBundleHint(
  bundles: readonly Bundle[],
  lines: readonly HintCartLine[],
  products: ReadonlyMap<string, HintProduct>,
  dismissed: ReadonlySet<string> = new Set()
): BundleHint | null {
  let best: BundleHint | null = null;
  for (const bundle of bundles) {
    if (dismissed.has(bundle.id)) continue;
    const hint = bundleHintFor(bundle, lines, products);
    if (!hint) continue;
    if (!best || hint.save > best.save || (hint.save === best.save && (hint.missingUnits < best.missingUnits || (hint.missingUnits === best.missingUnits && hint.bundle.id < best.bundle.id)))) {
      best = hint;
    }
  }
  return best;
}

/**
 * Moving products from the cart into a bundle: how many units leave each line. `sources` has one
 * line id per pick still taken from the cart; a bundle ordered N times takes N of each (never more
 * than the line has).
 */
export function unitsToTake(sources: readonly string[], bundleQuantity: number, lines: ReadonlyArray<{ lineId: string; quantity: number }>): Map<string, number> {
  const per = new Map<string, number>();
  for (const id of sources) if (id) per.set(id, (per.get(id) ?? 0) + 1);
  const take = new Map<string, number>();
  const q = Math.max(1, Math.floor(bundleQuantity) || 1);
  for (const [id, n] of per) {
    const line = lines.find((l) => l.lineId === id);
    if (!line) continue;
    take.set(id, Math.min(line.quantity, n * q));
  }
  return take;
}
