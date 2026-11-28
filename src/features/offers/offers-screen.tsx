"use client";

import { useEffect, useMemo, useState } from "react";
import { Gift } from "lucide-react";
import { ProductGridSkeleton } from "@/components/ui/skeleton";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { useCategories, useProducts } from "@/hooks/useProducts";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { topPopular, usePopularProducts } from "@/hooks/usePopularity";
import { ProductCard } from "@/features/catalog/product-card";
import { ProductDetailDrawer } from "@/features/catalog/product-detail-drawer";
import { CatalogModifierPreviewProvider } from "@/features/catalog/catalog-modifier-preview-context";
import { CATALOG_GRID_CLASS } from "@/features/catalog/catalog-grid";
import { offersPageSections, type OfferEntry } from "@/lib/catalog/offers";
import { useSaleClock } from "@/features/sales/sale-price-view";
import type { Product } from "@/types";
import { BundlesSection } from "@/features/bundles/bundles-section";
import { useActiveBundles } from "@/features/bundles/use-bundles";

/**
 * "Offers": bundles, then products on sale now (Admin → Sales), then each category marked "Show on
 * the Offers page" (Admin → Categories, in its menu order), then the ones chosen in the admin as
 * "Recommended (offers)", in the order set there. A product shows once (the first part it is in).
 * None of these → "No offers right now" and the popular ones.
 */
export function OffersScreen() {
  const t = useT();
  const { locale } = useLocale();
  const { products: raw, loading } = useProducts({ active: true });
  const { categories, loading: categoriesLoading } = useCategories();
  const products = usePopularProducts(raw);
  const [offers, setOffers] = useState<OfferEntry[] | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/catalog/offers")
      .then((res) => (res.ok ? (res.json() as Promise<{ offers?: OfferEntry[] }>) : null))
      .then((data) => alive && setOffers(Array.isArray(data?.offers) ? data.offers : []))
      .catch(() => alive && setOffers([]));
    return () => {
      alive = false;
    };
  }, []);

  const clock = useSaleClock();
  const parts = useMemo(
    () => offersPageSections(products, categories, offers ?? [], clock || Date.now(), locale),
    [products, categories, offers, clock, locale]
  );
  const popular = useMemo(() => topPopular(products, 8), [products]);
  const { bundles, loaded: bundlesLoaded } = useActiveBundles();
  const ready = !loading && !categoriesLoading && offers !== null && bundlesLoaded;
  // Bundles first, then products on sale, then the marked categories, then the ones chosen in the admin.
  const hasOffers = parts.length > 0 || bundles.length > 0;
  const titled = parts.length > 1 || bundles.length > 0;
  const sections: Array<{ key: string; kind: "onSale" | "category" | "recommended" | "popular"; title: string | null; list: Product[] }> = hasOffers
    ? parts.map((part) =>
        part.key === "category"
          ? { key: `category-${part.category.id}`, kind: "category" as const, title: getLocalizedName(part.category, locale), list: part.products }
          : part.key === "onSale"
            ? { key: "onSale", kind: "onSale" as const, title: titled ? t("offers.onSale") : null, list: part.products }
            : { key: "recommended", kind: "recommended" as const, title: parts.length > 1 ? t("offers.recommended") : null, list: part.products }
      )
    : [{ key: "popular", kind: "popular" as const, title: null, list: popular }];

  return (
    <CatalogModifierPreviewProvider>
      <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8 lg:px-10" data-offers-page>
        <h1 className="mb-5 flex items-center gap-2 font-display text-2xl font-bold text-dark-brown md:text-3xl dark:text-warm-white">
          <Gift className="h-6 w-6 text-turquoise" strokeWidth={1.75} />
          {t("offers.title")}
        </h1>

        {!ready ? (
          <ProductGridSkeleton count={4} />
        ) : (
          <>
            {!hasOffers && (
              <div className="mb-6 rounded-2xl bg-warm-white p-5 text-center shadow-soft" data-offers-empty>
                <p className="font-semibold text-dark-brown">{t("offers.none")}</p>
                {popular.length > 0 && <p className="mt-1 text-sm text-coffee/60">{t("offers.popularInstead")}</p>}
              </div>
            )}
            <BundlesSection products={products} gridClassName={CATALOG_GRID_CLASS} />
            {sections.map((section) =>
              section.list.length > 0 ? (
                <section key={section.key} className="mb-8" data-offers-section={section.kind}>
                  {section.title && <h2 className="mb-3 font-display text-lg font-bold text-dark-brown md:text-xl dark:text-warm-white">{section.title}</h2>}
                  <div className={CATALOG_GRID_CLASS} data-offers-list={section.kind === "popular" ? "popular" : "offers"}>
                    {section.list.map((product, index) => (
                      <div key={product.id} className="h-full min-w-0" data-offer-product={product.id}>
                        <ProductCard product={product} index={index} onClick={() => setSelectedProduct(product)} />
                      </div>
                    ))}
                  </div>
                </section>
              ) : null
            )}
          </>
        )}
      </div>

      <ProductDetailDrawer
        product={selectedProduct}
        open={!!selectedProduct}
        onOpenChange={(open) => !open && setSelectedProduct(null)}
        onSelectProduct={setSelectedProduct}
      />
    </CatalogModifierPreviewProvider>
  );
}
