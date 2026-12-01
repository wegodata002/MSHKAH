import { buildCatalogSections, isPublicMenuProduct } from "@/lib/menu/category-tree";
import { priceNow } from "@/lib/sales/sale-price";
import type { Locale } from "@/lib/i18n/types";
import type { Category, Product } from "@/types";
import { bundleActive, bundleSeparateRange, type Bundle } from "@/lib/bundles/bundle";

/** One recommended product as the server sends it (sale prices come with the product itself). */
export type OfferEntry = { productId: string };

/**
 * The "Offers" page list: the chosen products in the order set in the admin (▲▼); those not
 * available right now at the end (still in that order); hidden / removed products left out. Pure.
 */
export function orderOfferProducts(products: readonly Product[], offers: readonly OfferEntry[]): Product[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const chosen = offers
    .map((o) => byId.get(o.productId))
    .filter((p): p is Product => !!p && isPublicMenuProduct(p));
  return [...chosen.filter((p) => p.available), ...chosen.filter((p) => !p.available)];
}

/** Move one product up (-1) or down (+1) in the admin's offers order. Pure. */
export function moveOffer(ids: readonly string[], id: string, delta: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= ids.length) return [...ids];
  const next = [...ids];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/**
 * The "Offers" page in two parts: products on sale now (Admin → Sales; available ones first, in
 * menu order), then the recommended ones not already on sale. Pure.
 */
export function splitOffers(
  products: readonly Product[],
  offers: readonly OfferEntry[],
  now: number
): { onSale: Product[]; recommended: Product[] } {
  const sale = products.filter((p) => isPublicMenuProduct(p) && priceNow(p, now).sale !== null);
  const onSale = [...sale.filter((p) => p.available), ...sale.filter((p) => !p.available)];
  const saleIds = new Set(onSale.map((p) => p.id));
  return { onSale, recommended: orderOfferProducts(products, offers).filter((p) => !saleIds.has(p.id)) };
}

/**
 * The categories marked "Show on the Offers page" (Admin → Categories), each with its products as
 * the menu shows them: a root category → all its products (its own, then each subcategory); a
 * subcategory → its products. In the menu's category order; hidden categories and products left out. Pure.
 */
export function offerCategorySections(
  products: readonly Product[],
  categories: readonly Category[],
  locale: Locale
): Array<{ category: Category; products: Product[] }> {
  const menu = buildCatalogSections([...products], [...categories], { sortBy: "menu", active: true }, locale);
  const out: Array<{ category: Category; products: Product[] }> = [];
  for (const section of menu) {
    if (section.category.showOnOffers) out.push({ category: section.category, products: section.groups.flatMap((g) => g.products) });
    for (const group of section.groups) {
      if (group.subcategory?.showOnOffers) out.push({ category: group.subcategory, products: group.products });
    }
  }
  return out;
}

export type OffersPageSection =
  | { key: "onSale"; products: Product[] }
  | { key: "category"; category: Category; products: Product[] }
  | { key: "recommended"; products: Product[] };

/**
 * The product parts of the Offers page, in order (bundles come before them, on their own):
 * on sale now → each marked category → recommended. A product in several parts shows once, in the
 * first one; empty parts are dropped. The products stay on the menu as well. Pure.
 */
export function offersPageSections(
  products: readonly Product[],
  categories: readonly Category[],
  offers: readonly OfferEntry[],
  now: number,
  locale: Locale
): OffersPageSection[] {
  const { onSale, recommended } = splitOffers(products, offers, now);
  const parts: OffersPageSection[] = [
    { key: "onSale", products: onSale },
    ...offerCategorySections(products, categories, locale).map((c) => ({ key: "category" as const, ...c })),
    { key: "recommended", products: recommended },
  ];
  const seen = new Set<string>();
  return parts
    .map((part) => {
      const fresh = part.products.filter((p) => !seen.has(p.id));
      fresh.forEach((p) => seen.add(p.id));
      return { ...part, products: fresh };
    })
    .filter((part) => part.products.length > 0);
}

/**
 * The bundles the Offers page shows: on now, and every part has a product to order now (the card's
 * "₪30 instead of ₪38" range). Same rule for the page, the admin preview and the assistant. Pure.
 */
export function offersPageBundles(
  bundles: readonly Bundle[],
  products: readonly Product[],
  now: number
): Array<{ bundle: Bundle; range: { min: number; max: number } }> {
  const catalog = products.map((p) => ({ id: p.id, categoryId: p.categoryId, priceNow: priceNow(p, now).price, orderable: p.available !== false && p.active !== false && !p.hidden }));
  return bundles.flatMap((bundle) => {
    if (!bundleActive(bundle, now)) return [];
    const range = bundleSeparateRange(bundle, catalog);
    return range ? [{ bundle, range }] : [];
  });
}
