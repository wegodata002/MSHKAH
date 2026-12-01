"use client";

import { SaleBadge, SalePrice } from "@/features/sales/sale-price-view";
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AppLogo } from "@/components/brand/app-logo";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { BRAND } from "@/lib/brand";
import { formatPrice, cn } from "@/lib/utils";
import { useProducts, useCategories } from "@/hooks/useProducts";
import { useT, useLocale } from "@/components/providers/locale-provider";
import {
  useLocalizedCategory,
  useLocalizedProduct,
} from "@/hooks/useLocalizedContent";
import { ProductImage } from "@/components/catalog/product-image";
import { CatalogModifierPreviewProvider, useProductModifierPreview } from "@/features/catalog/catalog-modifier-preview-context";
import { ProductModifiersTeaser } from "@/features/catalog/product-modifiers-teaser";
import { MenuProductDetailsModal } from "@/features/menu-display/menu-product-details-modal";
import { HorizontalScroller } from "@/components/ui/horizontal-scroller";
import {
  filterMenuDisplayProducts,
  getRootCategories,
} from "@/lib/menu/category-tree";
import type { Category, Product } from "@/types";

function CategoryTabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-hscroll-active={active ? "true" : undefined}
      className={cn(
        "shrink-0 flex-none rounded-full px-4 py-2 text-sm font-semibold transition-colors md:px-5 md:text-base",
        active
          ? "bg-coffee text-warm-white shadow-soft dark:bg-turquoise"
          : "bg-warm-white text-coffee/75 ring-1 ring-beige-dark/25 hover:bg-beige/50 dark:bg-white/5 dark:text-warm-white/80 dark:ring-white/10"
      )}
    >
      {children}
    </button>
  );
}

function CategoryLabel({ category }: { category: Category }) {
  const localized = useLocalizedCategory(category);
  return <>{localized.name}</>;
}

function MenuDisplayCard({
  product,
  index,
  onOpen,
}: {
  product: Product;
  index: number;
  onOpen: () => void;
}) {
  const t = useT();
  const localized = useLocalizedProduct(product);
  const modifierPreview = useProductModifierPreview(product.id);

  return (
    <motion.article
      role="button"
      tabIndex={0}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 12) * 0.03, duration: 0.28 }}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        "flex h-full cursor-pointer flex-col overflow-hidden rounded-xl bg-warm-white sm:rounded-2xl text-start shadow-soft ring-1 ring-beige-dark/15 transition-shadow hover:shadow-md dark:bg-[#1a1412] dark:ring-white/10",
        !product.available && "opacity-60"
      )}
    >
      <div className="relative aspect-[4/3] w-full bg-beige/40 dark:bg-white/5">
        <ProductImage
          image={product.image}
          full={product.showFullImage}
          categoryId={product.categoryId}
          alt={localized.name}
          className="object-cover"
          sizes="(max-width:767px) 50vw, (max-width:1024px) 33vw, 20vw"
        />
        {!product.available && (
          <span className="absolute start-2 top-2 rounded-full bg-dark-brown/80 px-2 py-0.5 text-[10px] sm:start-3 sm:top-3 sm:px-2.5 sm:py-1 sm:text-[11px] font-medium text-warm-white">
            {t("catalog.unavailable", "לא זמין")}
          </span>
        )}
      </div>
      {/* Phones: two compact cards per row (was one full-width card). */}
      <div className="flex flex-1 flex-col gap-1 p-2.5 sm:gap-1.5 sm:p-4 md:p-5">
        <h3 className="line-clamp-2 font-display text-sm font-bold leading-snug sm:text-lg text-dark-brown md:text-xl dark:text-warm-white">
          {localized.name}
        </h3>
        {localized.description?.trim() ? (
          <p className="line-clamp-2 text-xs leading-snug text-coffee/70 sm:text-sm sm:leading-relaxed dark:text-warm-white/65">
            {localized.description}
          </p>
        ) : null}
        <ProductModifiersTeaser groups={modifierPreview} className="text-[11px] sm:text-xs" />
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1.5 sm:pt-2">
          <SalePrice product={product} size="md" until className="text-base font-bold text-turquoise sm:text-xl md:text-2xl" />
          <SaleBadge product={product} />
        </div>
      </div>
    </motion.article>
  );
}

export function MenuDisplayView() {
  const t = useT();
  const { dir } = useLocale();
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const { categories, loading: catsLoading } = useCategories();
  const { products, loading: productsLoading } = useProducts({ active: true });

  const rootCategories = useMemo(() => getRootCategories(categories), [categories]);
  const visibleProducts = useMemo(
    () => filterMenuDisplayProducts(products, selectedCategoryId, categories),
    [products, selectedCategoryId, categories]
  );

  const loading = catsLoading || productsLoading;

  return (
    <CatalogModifierPreviewProvider>
    <div
      dir={dir}
      className="min-h-dvh bg-gradient-to-b from-cream via-[#F5EDE3] to-cream text-dark-brown dark:from-[#120e0c] dark:via-[#16110f] dark:to-[#120e0c]"
      data-menu-display
    >
      <header className="sticky top-0 z-30 border-b border-beige-dark/20 bg-cream/90 backdrop-blur-xl dark:border-white/10 dark:bg-[#120e0c]/90">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-4 py-3 md:px-6 md:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <AppLogo size="md" href={null} className="h-11 w-auto md:h-14" priority />
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-bold tracking-wide md:text-2xl">
                {BRAND.name}
              </p>
              <p className="truncate text-xs text-coffee/55 md:text-sm dark:text-warm-white/50">
                {t("menuDisplay.subtitle", "תפריט דיגיטלי")}
              </p>
            </div>
          </div>
          <LanguageSwitcher compact />
        </div>

        <div className="mx-auto max-w-[1600px] px-4 pb-3 md:px-6 md:pb-4">
          <HorizontalScroller
            activeKey={selectedCategoryId ?? "__all__"}
            aria-label={t("menuDisplay.categories", "קטגוריות")}
            fadeFromClassName="from-cream dark:from-[#120e0c]"
          >
            <CategoryTabButton
              active={selectedCategoryId == null}
              onClick={() => setSelectedCategoryId(null)}
            >
              {t("menuDisplay.all", "הכל")}
            </CategoryTabButton>
            {rootCategories.map((category) => (
              <CategoryTabButton
                key={category.id}
                active={selectedCategoryId === category.id}
                onClick={() => setSelectedCategoryId(category.id)}
              >
                <CategoryLabel category={category} />
              </CategoryTabButton>
            ))}
          </HorizontalScroller>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-5 md:px-6 md:py-8">
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-5">
            {Array.from({ length: 10 }).map((_, i) => (
              <div
                key={i}
                className="h-56 animate-pulse rounded-xl sm:h-72 sm:rounded-2xl bg-beige/50 dark:bg-white/5"
              />
            ))}
          </div>
        ) : visibleProducts.length === 0 ? (
          <p className="py-16 text-center text-coffee/55 dark:text-warm-white/50">
            {t("catalog.noProducts", "אין מוצרים להצגה")}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 md:gap-5">
            {visibleProducts.map((product, index) => (
              <MenuDisplayCard
                key={product.id}
                product={product}
                index={index}
                onOpen={() => setSelectedProduct(product)}
              />
            ))}
          </div>
        )}
      </main>

      <MenuProductDetailsModal
        product={selectedProduct}
        open={!!selectedProduct}
        onOpenChange={(open) => {
          if (!open) setSelectedProduct(null);
        }}
      />
    </div>
    </CatalogModifierPreviewProvider>
  );
}
