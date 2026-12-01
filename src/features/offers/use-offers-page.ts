"use client";

import { useMemo } from "react";
import { useLocale } from "@/components/providers/locale-provider";
import { useCategories, useProducts } from "@/hooks/useProducts";
import { usePopularProducts } from "@/hooks/usePopularity";
import { offersPageBundles, offersPageSections, type OfferEntry } from "@/lib/catalog/offers";
import { useSaleClock } from "@/features/sales/sale-price-view";
import { useActiveBundles } from "@/features/bundles/use-bundles";

/**
 * The Offers page's content, worked out ONE way for the site (/offers) and for the admin's
 * "What's on the site" tab: the same products and categories the menu reads, the same bundles, and
 * the same function (offersPageSections). `offers` = the recommended products (null = still loading).
 */
export function useOffersPage(offers: readonly OfferEntry[] | null) {
  const { locale } = useLocale();
  const { products: raw, loading } = useProducts({ active: true });
  const { categories, loading: categoriesLoading } = useCategories();
  const products = usePopularProducts(raw);
  const clock = useSaleClock();
  const now = clock || Date.now();
  const parts = useMemo(() => offersPageSections(products, categories, offers ?? [], now, locale), [products, categories, offers, now, locale]);
  const { bundles: activeBundles, loaded: bundlesLoaded } = useActiveBundles();
  // The bundles the page shows (a bundle that can't be put together now is not shown).
  const bundles = useMemo(() => offersPageBundles(activeBundles, products, now), [activeBundles, products, now]);
  const ready = !loading && !categoriesLoading && offers !== null && bundlesLoaded;
  return { ready, products, categories, parts, bundles, activeBundles, now };
}
