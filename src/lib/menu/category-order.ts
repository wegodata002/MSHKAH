import type { Category, Product } from "@/types";

/**
 * Ordering the products of one category in the admin, the way the menu shows them. Pure.
 *
 * The menu shows a root category as groups: the products directly in it, then each subcategory
 * (see buildCatalogSections); inside a group, by `sortOrder`. A product has ONE `sortOrder` for the
 * whole catalog, so a category's products are re-ordered by giving them back the SAME numbers they
 * already had, in the new order: no other product moves.
 */

export type CategoryGroup = {
  /** The group's own category: the root (products directly in it) or one subcategory. */
  category: Category;
  /** True for the products directly in the root category (not in a subcategory). */
  direct: boolean;
  products: Product[];
};

const bySortOrder = (a: Product, b: Product) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id.localeCompare(b.id);

/** Test products never show on the menu, so they are left out here too. */
function inAdminList(p: Product): boolean {
  return !p.isTestProduct;
}

/** The group a product is in under `root` (null = not under this root), as the menu decides it. */
function groupOf(p: Product, root: Category, childIds: ReadonlySet<string>): string | null {
  if (p.subcategoryId && childIds.has(p.subcategoryId)) return p.subcategoryId;
  if (childIds.has(p.categoryId)) return p.categoryId;
  if (p.categoryId === root.id) return root.id;
  return null;
}

/**
 * The groups of a category as the menu shows them: a root category → its own products, then each
 * subcategory (in its order); a subcategory → its products only. Empty groups are kept (a product
 * can be added to them).
 */
export function categoryGroups(products: readonly Product[], categories: readonly Category[], categoryId: string): CategoryGroup[] {
  const category = categories.find((c) => c.id === categoryId);
  if (!category) return [];
  const rootId = category.parentId || category.id;
  const root = categories.find((c) => c.id === rootId) ?? category;
  const children = categories.filter((c) => c.parentId === root.id).sort((a, b) => a.sortOrder - b.sortOrder);
  const childIds = new Set(children.map((c) => c.id));
  const listed = products.filter(inAdminList);
  const groupProducts = (id: string) => listed.filter((p) => groupOf(p, root, childIds) === id).sort(bySortOrder);
  if (category.parentId) return [{ category, direct: false, products: groupProducts(category.id) }];
  return [
    { category: root, direct: true, products: groupProducts(root.id) },
    ...children.map((child) => ({ category: child, direct: false, products: groupProducts(child.id) })),
  ];
}

/** How many products a category shows in the admin list (all its groups). */
export function categoryProductTotal(products: readonly Product[], categories: readonly Category[], categoryId: string): number {
  return categoryGroups(products, categories, categoryId).reduce((sum, g) => sum + g.products.length, 0);
}

/**
 * The new `sortOrder` of each product of a group after a drag: the group's own numbers (sorted),
 * handed out in the new order. Equal numbers (older data) are made strictly increasing from the
 * smallest, so the new order always shows. Only products whose number changes are returned.
 */
export function reorderSortOrders(group: readonly Product[], orderedIds: readonly string[]): Array<{ id: string; sortOrder: number }> {
  const byId = new Map(group.map((p) => [p.id, p]));
  const ids = orderedIds.filter((id) => byId.has(id));
  if (ids.length !== group.length) return [];
  const slots = group.map((p) => Number(p.sortOrder) || 0).sort((a, b) => a - b);
  for (let i = 1; i < slots.length; i++) if (slots[i]! <= slots[i - 1]!) slots[i] = slots[i - 1]! + 1;
  return ids
    .map((id, i) => ({ id, sortOrder: slots[i]! }))
    .filter(({ id, sortOrder }) => (Number(byId.get(id)!.sortOrder) || 0) !== sortOrder);
}

/** A product moved into a group goes to its end: one more than the group's last number. */
export function endOfGroupSortOrder(group: readonly Product[]): number {
  return group.reduce((max, p) => Math.max(max, Number(p.sortOrder) || 0), 0) + 1;
}

/**
 * Where a product moved into `target` is saved: the root category (and no subcategory) for the
 * products directly in a root; for a subcategory, its root as `categoryId` and the subcategory as
 * `subcategoryId` (as the product editor saves it).
 */
export function placementFor(target: Category): { categoryId: string; subcategoryId: string | null } {
  return target.parentId ? { categoryId: target.parentId, subcategoryId: target.id } : { categoryId: target.id, subcategoryId: null };
}
