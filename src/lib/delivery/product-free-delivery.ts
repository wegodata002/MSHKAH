import { money } from "@/lib/sales/sale-price";

/**
 * Free delivery set on a product or a category (Admin → Products / Categories), without a discount:
 * an order with such a product has free delivery from `freeDeliveryMin` ₪ of products (whole order;
 * 0 = any). The area's own minimum order still applies. Pure; the same rule on the server (order and
 * card charge, see price-lines) and in the browser (cart, product tags).
 */

export type FreeDeliveryFields = { freeDelivery?: unknown; freeDeliveryMin?: unknown };
export type FreeDeliveryCategory = FreeDeliveryFields & { parentId?: unknown };

function minOf(values: ReadonlyArray<number | null | undefined>): number | null {
  const set = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return set.length > 0 ? Math.min(...set) : null;
}

/** The minimum (₪) of one product or category with free delivery on, or null when it is off. */
export function ownFreeDeliveryMin(fields: FreeDeliveryFields | null | undefined): number | null {
  if (!fields || fields.freeDelivery !== true) return null;
  const min = money(Number(fields.freeDeliveryMin));
  return Number.isFinite(min) && min > 0 ? min : 0;
}

/**
 * The product's free delivery from its categories: its category and subcategory, and the parent of
 * either (a marked root category covers its subcategories; a marked subcategory only its own
 * products). The easiest minimum counts; null = none of them gives free delivery.
 */
export function categoryFreeDeliveryMin(
  product: { categoryId?: unknown; subcategoryId?: unknown },
  categoryOf: (id: string) => FreeDeliveryCategory | undefined
): number | null {
  const ids = new Set<string>();
  for (const raw of [product.categoryId, product.subcategoryId]) {
    const id = typeof raw === "string" ? raw.trim() : "";
    if (!id) continue;
    ids.add(id);
    const parent = categoryOf(id)?.parentId;
    if (typeof parent === "string" && parent.trim()) ids.add(parent.trim());
  }
  return minOf([...ids].map((id) => ownFreeDeliveryMin(categoryOf(id))));
}

/** The category ids `categoryFreeDeliveryMin` reads for these products (before their parents). */
export function freeDeliveryCategoryIds(products: Iterable<{ categoryId?: unknown; subcategoryId?: unknown } | undefined>): string[] {
  const ids = new Set<string>();
  for (const p of products) {
    for (const raw of [p?.categoryId, p?.subcategoryId]) if (typeof raw === "string" && raw.trim()) ids.add(raw.trim());
  }
  return [...ids];
}

/** The product's free delivery: its own or its categories' (the easiest minimum), or null. */
export function productFreeDeliveryMin(product: FreeDeliveryFields, categoryMin: number | null | undefined): number | null {
  return minOf([ownFreeDeliveryMin(product), categoryMin]);
}
