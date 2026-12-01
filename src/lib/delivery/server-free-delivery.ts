import type { Firestore } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { categoryFreeDeliveryMin, freeDeliveryCategoryIds, type FreeDeliveryCategory } from "@/lib/delivery/product-free-delivery";
import type { CatalogProduct } from "@/lib/orders/server-order";

/**
 * Sets `categoryFreeDeliveryMin` on each product from its category documents (category,
 * subcategory and their parents; Admin → Categories → free delivery). Always overwritten, so a value
 * written on a product document is never used. Shared by the order route (site, waiter) and the card
 * charge (HYP), so both see the same free delivery.
 */
export async function attachCategoryFreeDelivery(
  db: Firestore,
  products: Map<string, CatalogProduct | undefined>
): Promise<void> {
  const categories = new Map<string, FreeDeliveryCategory | undefined>();
  const load = async (ids: string[]) => {
    const todo = [...new Set(ids)].filter((id) => !categories.has(id));
    await Promise.all(
      todo.map(async (id) => {
        const snap = await db.collection(COLLECTIONS.categories).doc(id).get();
        categories.set(id, snap.exists ? (snap.data() as FreeDeliveryCategory) : undefined);
      })
    );
  };
  await load(freeDeliveryCategoryIds(products.values()));
  // Parents of those categories (a marked root covers its subcategories).
  await load([...categories.values()].map((c) => (typeof c?.parentId === "string" ? c.parentId.trim() : "")).filter(Boolean));
  for (const [id, product] of products) {
    if (product) products.set(id, { ...product, categoryFreeDeliveryMin: categoryFreeDeliveryMin(product, (cid) => categories.get(cid)) });
  }
}
