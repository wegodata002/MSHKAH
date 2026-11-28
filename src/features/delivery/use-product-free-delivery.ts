"use client";

import { useCallback, useSyncExternalStore } from "react";
import { subscribeToCategories } from "@/services/categoryService";
import { categoryFreeDeliveryMin, productFreeDeliveryMin, type FreeDeliveryCategory } from "@/lib/delivery/product-free-delivery";
import type { Product } from "@/types";

/**
 * Free delivery set on a product or its category (Admin → Products / Categories, no discount), in
 * the browser: the product tags and the cart. ONE listener on the categories for the whole page
 * (however many cards use it); the same rule as the server (product-free-delivery).
 * All categories count, hidden ones too, exactly as the server reads them.
 */

type Store = ReadonlyMap<string, FreeDeliveryCategory>;
const EMPTY: Store = new Map();
let current: Store = EMPTY;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!stop) {
    stop = subscribeToCategories(
      (list) => {
        current = new Map(list.map((c) => [c.id, { freeDelivery: c.freeDelivery, freeDeliveryMin: c.freeDeliveryMin, parentId: c.parentId }]));
        listeners.forEach((l) => l());
      },
      () => {},
      { includeInactive: true }
    );
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && stop) {
      stop();
      stop = null;
    }
  };
}

const snapshot = () => current;
const serverSnapshot = () => EMPTY;

/** `(product) => minimum ₪ from which its order's delivery is free`, or null when it gives none. */
export function useProductFreeDelivery(): (product: Pick<Product, "freeDelivery" | "freeDeliveryMin" | "categoryId" | "subcategoryId">) => number | null {
  const categories = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return useCallback(
    (product) => productFreeDeliveryMin(product, categoryFreeDeliveryMin(product, (id) => categories.get(id))),
    [categories]
  );
}
