"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { Input } from "@/components/ui/input";
import { useAllCategories, useAllProducts } from "@/hooks/useProducts";
import { updateCategory } from "@/services";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { categoryProductTotal } from "@/lib/menu/category-order";
import { AdminModal, AdminModalBody, AdminModalHeader, AdminModalTitle } from "@/features/admin/components/admin-modal";
import { CategoryProductsPanel } from "@/features/admin/category-products-panel";
import { ProductFormDialog } from "@/features/admin/product-form/product-form-dialog";
import { ToggleSwitch } from "@/features/admin/offers-hub/toggle-switch";
import { cn } from "@/lib/utils";
import type { Category, Product } from "@/types";

/** Categories in the menu's order: each root, then its subcategories. Pure. */
export function categoriesInTreeOrder(categories: readonly Category[]): Array<{ category: Category; depth: 0 | 1 }> {
  const bySort = (a: Category, b: Category) => a.sortOrder - b.sortOrder;
  const ids = new Set(categories.map((c) => c.id));
  const roots = categories.filter((c) => !c.parentId || !ids.has(c.parentId)).sort(bySort);
  return roots.flatMap((root) => [
    { category: root, depth: 0 as const },
    ...categories.filter((c) => c.parentId === root.id).sort(bySort).map((category) => ({ category, depth: 1 as const })),
  ]);
}

/** "from ₪" as typed → the minimum to save (0 = any), or null when it isn't a valid amount. Pure. */
export function parseFreeDeliveryMin(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0 || n > 10_000) return null;
  return Math.round(n * 100) / 100;
}

type Status = { tone: "ok" | "error"; text: string } | null;

/**
 * Admin → Offers → Offer categories: every category with "Show on the Offers page" (all staff, as on
 * the Categories page) and "🚚 Free delivery" + "from ₪" (system admin only: it changes what the
 * customer pays; the others see it locked), its number of products, and its products window (the
 * same one as Categories: drag to order, price, availability). The same fields as the Categories
 * page (one more place to manage them); each switch is saved at once, "from ₪" on Enter / leaving.
 */
export function OfferCategories({
  isSystemAdmin,
  openCategoryId,
  onOpened,
}: {
  isSystemAdmin: boolean;
  /** Open this category's products window (a link from "What's on the site"). */
  openCategoryId?: string | null;
  onOpened?: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const { categories, loading } = useAllCategories();
  const { products } = useAllProducts();
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [minDrafts, setMinDrafts] = useState<Record<string, string>>({});
  const [productsOf, setProductsOf] = useState<Category | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  const rows = useMemo(() => categoriesInTreeOrder(categories), [categories]);

  useEffect(() => {
    if (!openCategoryId) return;
    const target = categories.find((c) => c.id === openCategoryId);
    if (target) {
      setProductsOf(target);
      onOpened?.();
    }
  }, [openCategoryId, categories, onOpened]);

  const save = async (category: Category, key: string, patch: Partial<Pick<Category, "showOnOffers" | "freeDelivery" | "freeDeliveryMin">>) => {
    setBusy(`${category.id}:${key}`);
    setStatus(null);
    const result = await updateCategory(category.id, patch);
    setBusy(null);
    setStatus(
      result.success
        ? { tone: "ok", text: t("admin.offersHub.savedFor").replace("{name}", getLocalizedName(category, locale)) }
        : { tone: "error", text: t("admin.offersHub.saveError") }
    );
  };

  const commitMin = (category: Category) => {
    const draft = minDrafts[category.id];
    if (draft === undefined) return;
    const min = parseFreeDeliveryMin(draft);
    if (min === null) {
      setStatus({ tone: "error", text: t("admin.offersHub.minInvalid") });
      return;
    }
    setMinDrafts(({ [category.id]: _done, ...rest }) => rest);
    if (min !== (category.freeDeliveryMin ?? 0)) void save(category, "min", { freeDeliveryMin: min });
  };

  if (loading && categories.length === 0) return <p className="text-sm text-coffee/60">{t("admin.offersHub.loading")}</p>;

  return (
    <div className="space-y-3" data-offer-categories>
      <p className="text-sm text-coffee/65">{t("admin.offersHub.categoriesHint")}</p>
      {!isSystemAdmin && <p className="rounded-xl bg-amber-50 px-4 py-2 text-xs text-amber-900" data-offer-categories-locked>🔒 {t("admin.offersHub.freeDeliveryAdminOnly")}</p>}
      {status && (
        <p role="status" className={cn("rounded-xl px-4 py-2 text-sm", status.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700")} data-offer-categories-status={status.tone}>
          {status.text}
        </p>
      )}

      {/* Desktop: a table; phone: a card per category (same controls). */}
      <div className="hidden grid-cols-[minmax(0,1fr)_8rem_8rem_7rem_6rem] gap-3 px-3 text-xs font-semibold text-coffee/55 md:grid">
        <span>{t("admin.offersHub.col.category")}</span>
        <span>{t("admin.categories.showOnOffers")}</span>
        <span>🚚 {t("offers.freeDelivery")}</span>
        <span>{t("admin.bundles.freeDeliveryFrom")} ₪</span>
        <span>{t("admin.products")}</span>
      </div>
      <ul className="space-y-2">
        {rows.map(({ category, depth }) => {
          const count = categoryProductTotal(products, categories, category.id);
          const name = getLocalizedName(category, locale);
          const min = minDrafts[category.id] ?? (category.freeDeliveryMin ? String(category.freeDeliveryMin) : "");
          return (
            <li
              key={category.id}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-2xl border border-beige-dark/15 bg-warm-white p-3 dark:bg-white/5 md:grid-cols-[minmax(0,1fr)_8rem_8rem_7rem_6rem]",
                depth === 1 && "ms-5 border-s-2 border-s-turquoise/25"
              )}
              data-offer-category={category.id}
            >
              <span className="col-span-2 flex min-w-0 items-center gap-2 font-medium md:col-span-1">
                {depth === 1 && <span aria-hidden className="text-coffee/40">↳</span>}
                <span className="truncate">{name}</span>
                {!category.active && <span className="rounded-full bg-gray-200 px-2 py-0.5 text-[11px] text-gray-700">{t("admin.categories.hiddenBadge")}</span>}
              </span>

              <span className="text-sm text-coffee/70 md:hidden">{t("admin.categories.showOnOffers")}</span>
              <ToggleSwitch
                checked={category.showOnOffers === true}
                label={`${t("admin.categories.showOnOffers")} · ${name}`}
                busy={busy === `${category.id}:show`}
                onChange={(next) => void save(category, "show", { showOnOffers: next })}
                data-offer-category-show={category.id}
              />

              <span className="text-sm text-coffee/70 md:hidden">🚚 {t("offers.freeDelivery")}</span>
              <ToggleSwitch
                checked={category.freeDelivery === true}
                label={`${t("offers.freeDelivery")} · ${name}`}
                busy={busy === `${category.id}:free`}
                locked={!isSystemAdmin}
                onChange={(next) => void save(category, "free", { freeDelivery: next })}
                data-offer-category-free={category.id}
              />

              <span className="text-sm text-coffee/70 md:hidden">{t("admin.bundles.freeDeliveryFrom")} ₪</span>
              {category.freeDelivery ? (
                <Input
                  value={min}
                  onChange={(e) => setMinDrafts((d) => ({ ...d, [category.id]: e.target.value.replace(/[^\d.]/g, "").slice(0, 7) }))}
                  onBlur={() => commitMin(category)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  disabled={!isSystemAdmin || busy === `${category.id}:min`}
                  inputMode="decimal"
                  dir="ltr"
                  placeholder={t("admin.offersHub.anyAmount")}
                  aria-label={`${t("admin.bundles.freeDeliveryFrom")} ₪ · ${name}`}
                  className="h-10 w-24"
                  data-offer-category-min={category.id}
                />
              ) : (
                <span className="text-xs text-coffee/40">—</span>
              )}

              <button
                type="button"
                onClick={() => setProductsOf(category)}
                className="col-span-2 w-fit rounded-full border border-turquoise/40 px-3 py-1 text-xs font-semibold text-turquoise hover:bg-turquoise/10 md:col-span-1"
                data-offer-category-products={category.id}
              >
                {t("admin.offersHub.productsCount").replace("{count}", String(count))} ›
              </button>
            </li>
          );
        })}
      </ul>

      <AdminModal open={!!productsOf} onOpenChange={(next) => !next && setProductsOf(null)} size="lg">
        <AdminModalHeader onClose={() => setProductsOf(null)}>
          <AdminModalTitle>{productsOf ? t("admin.catProducts.title").replace("{category}", getLocalizedName(productsOf, locale)) : ""}</AdminModalTitle>
        </AdminModalHeader>
        <AdminModalBody>
          {productsOf && <CategoryProductsPanel categoryId={productsOf.id} products={products} categories={categories} onEdit={setEditingProduct} />}
        </AdminModalBody>
      </AdminModal>
      <ProductFormDialog
        open={!!editingProduct}
        onOpenChange={(next) => !next && setEditingProduct(null)}
        editing={editingProduct}
        categories={categories}
        productsCount={products.length}
      />
    </div>
  );
}
