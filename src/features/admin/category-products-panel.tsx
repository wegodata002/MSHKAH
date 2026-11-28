"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowRightLeft, Check, Loader2, MoreHorizontal, Pencil, Plus, Search, X } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SortableList } from "@/components/admin/sortable-list";
import { ProductImage } from "@/components/catalog/product-image";
import { AdminModal, AdminModalBody, AdminModalFooter, AdminModalHeader, AdminModalTitle } from "@/features/admin/components/admin-modal";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { categoryGroups, endOfGroupSortOrder, placementFor, reorderSortOrders, type CategoryGroup } from "@/lib/menu/category-order";
import { priceNow } from "@/lib/sales/sale-price";
import { saveProductSortOrders, updateProduct } from "@/services";
import { cn, formatPrice } from "@/lib/utils";
import type { Category, Product } from "@/types";

type Status = { tone: "ok" | "error"; text: string } | null;

/** The category's name in the admin's language. */
function categoryName(c: Category, locale: "he" | "ar" | "en"): string {
  return (locale === "ar" ? c.name_ar : locale === "en" ? c.name_en : c.name_he) || c.name_he || c.name_en;
}

/**
 * The products of one category, as the menu shows them (its own products, then each subcategory):
 * drag ⠿ to change the order on the site (saved at once, in one write; no other product moves),
 * ✏️ opens the usual product editor, the price and "available" change in place, ⋯ moves a product
 * to another category, and "+ Add existing product" moves one here (to the end), with a confirmation.
 * Used by Categories (click a category) and Products → "Arrange" (category picker).
 */
export function CategoryProductsPanel({
  categoryId,
  products,
  categories,
  onEdit,
}: {
  categoryId: string;
  products: readonly Product[];
  categories: readonly Category[];
  onEdit: (product: Product) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [status, setStatus] = useState<Status>(null);
  // Optimistic: what was just changed here, shown until the live list catches up.
  const [orderOverride, setOrderOverride] = useState<Record<string, string[]>>({});
  const [patches, setPatches] = useState<Record<string, Partial<Product>>>({});
  const [editingPrice, setEditingPrice] = useState<{ id: string; value: string } | null>(null);
  const [moving, setMoving] = useState<{ product: Product; to: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  // Enter saves through the blur that follows; Escape marks the edit as cancelled first.
  const cancelPrice = useRef(false);

  const live = useMemo(() => products.map((p) => (patches[p.id] ? { ...p, ...patches[p.id] } : p)), [products, patches]);
  const groups = useMemo(() => {
    return categoryGroups(live, categories as Category[], categoryId).map((g) => {
      const override = orderOverride[g.category.id];
      if (!override) return g;
      const byId = new Map(g.products.map((p) => [p.id, p]));
      const ordered = override.map((id) => byId.get(id)).filter((p): p is Product => !!p);
      // The live list changed meanwhile (a product added / moved): show the live order.
      return ordered.length === g.products.length ? { ...g, products: ordered } : g;
    });
  }, [live, categories, categoryId, orderOverride]);
  const category = categories.find((c) => c.id === categoryId);
  const total = groups.reduce((sum, g) => sum + g.products.length, 0);
  const say = (tone: "ok" | "error", key: string) => setStatus({ tone, text: t(key) });

  const reorder = async (group: CategoryGroup, items: Product[]) => {
    const updates = reorderSortOrders(group.products, items.map((p) => p.id));
    setOrderOverride((o) => ({ ...o, [group.category.id]: items.map((p) => p.id) }));
    if (updates.length === 0) return;
    const result = await saveProductSortOrders(updates);
    if (result.success) {
      setPatches((all) => {
        const next = { ...all };
        for (const u of updates) next[u.id] = { ...next[u.id], sortOrder: u.sortOrder };
        return next;
      });
      say("ok", "admin.catProducts.orderSaved");
    } else {
      setOrderOverride((o) => {
        const { [group.category.id]: _dropped, ...rest } = o;
        void _dropped;
        return rest;
      });
      say("error", "admin.catProducts.saveFailed");
    }
  };

  const patchProduct = async (product: Product, patch: Partial<Product>, okKey: string) => {
    setPatches((all) => ({ ...all, [product.id]: { ...all[product.id], ...patch } }));
    const result = await updateProduct(product.id, patch as Parameters<typeof updateProduct>[1]);
    if (result.success) say("ok", okKey);
    else {
      setPatches((all) => {
        const { [product.id]: _dropped, ...rest } = all;
        void _dropped;
        return rest;
      });
      say("error", "admin.catProducts.saveFailed");
    }
  };

  const savePrice = async () => {
    if (!editingPrice) return;
    if (cancelPrice.current) {
      cancelPrice.current = false;
      setEditingPrice(null);
      return;
    }
    const product = live.find((p) => p.id === editingPrice.id);
    const price = Math.round(Number(editingPrice.value.replace(",", ".")) * 100) / 100;
    setEditingPrice(null);
    if (!product || !Number.isFinite(price) || price < 0 || price > 100_000) {
      if (product) say("error", "admin.catProducts.priceInvalid");
      return;
    }
    if (price === product.price) return;
    await patchProduct(product, { price }, "admin.catProducts.priceSaved");
  };

  /** Move a product into a group of this or another category: to the end of it (decision 2). */
  const moveTo = async (product: Product, targetId: string) => {
    const target = categories.find((c) => c.id === targetId);
    if (!target) return;
    const targetGroup = categoryGroups(live, categories as Category[], target.id).find((g) => g.category.id === target.id);
    const placement = placementFor(target);
    setBusy(true);
    await patchProduct(product, { ...placement, sortOrder: endOfGroupSortOrder(targetGroup?.products ?? []) }, "admin.catProducts.moved");
    setBusy(false);
    setMoving(null);
    setAdding(false);
  };

  const fromName = (p: Product) => {
    const own = categories.find((c) => c.id === (p.subcategoryId || p.categoryId));
    return own ? categoryName(own, locale) : "—";
  };

  if (!category) return null;
  return (
    <div className="space-y-4" data-category-products={categoryId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-coffee/70">
          {t("admin.catProducts.count").replace("{n}", String(total))} · {t("admin.catProducts.dragHint")}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)} data-category-add-product>
          <Plus className="h-3.5 w-3.5" />
          {t("admin.catProducts.addExisting")}
        </Button>
      </div>
      {status && (
        <p className={cn("flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs", status.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700")} role="status" data-category-status={status.tone}>
          {status.tone === "ok" ? <Check className="h-3.5 w-3.5" /> : null}
          {status.text}
        </p>
      )}

      {groups.map((group) => (
        <section key={group.category.id} className="space-y-2" data-category-group={group.category.id}>
          {groups.length > 1 && (
            <h3 className="border-b border-beige-dark/20 pb-1 text-xs font-semibold text-coffee/60">
              {group.direct ? t("admin.catProducts.direct") : `${categoryName(group.category, locale)} · ${t("admin.catProducts.subcategory")}`}
            </h3>
          )}
          {group.products.length === 0 ? (
            <p className="rounded-lg border border-dashed border-beige-dark/30 px-3 py-2 text-xs text-coffee/50">{t("admin.catProducts.emptyGroup")}</p>
          ) : (
            <SortableList
              className="space-y-1.5"
              items={group.products}
              handleLabel={t("admin.catProducts.dragLabel")}
              onReorder={(items) => void reorder(group, items)}
              renderItem={(product, dragHandle) => {
                const now = priceNow(product, Date.now());
                const editing = editingPrice?.id === product.id;
                return (
                  <div
                    className={cn("flex flex-wrap items-center gap-2 rounded-xl border border-beige-dark/20 bg-warm-white p-2 sm:flex-nowrap dark:border-white/10 dark:bg-white/5", (!product.active || product.hidden) && "opacity-60")}
                    data-category-product={product.id}
                  >
                    {dragHandle}
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg">
                      <ProductImage image={product.image} categoryId={product.categoryId} alt="" thumbnail />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium dark:text-warm-white">{getLocalizedName(product, locale)}</p>
                      {(!product.active || product.hidden) && <p className="text-[11px] text-coffee/55">{t("admin.catProducts.hiddenOnMenu")}</p>}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {editing ? (
                        <span className="flex items-center gap-1">
                          <span className="text-xs text-coffee/60">₪</span>
                          <Input
                            autoFocus
                            value={editingPrice.value}
                            onChange={(e) => setEditingPrice({ id: product.id, value: e.target.value.replace(/[^\d.,]/g, "").slice(0, 8) })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") e.currentTarget.blur();
                              if (e.key === "Escape") {
                                cancelPrice.current = true;
                                e.currentTarget.blur();
                              }
                            }}
                            onBlur={() => void savePrice()}
                            inputMode="decimal"
                            dir="ltr"
                            aria-label={t("admin.catProducts.price")}
                            className="h-9 w-20"
                            data-category-price-input
                          />
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setEditingPrice({ id: product.id, value: String(product.price) })}
                          className="min-h-9 rounded-lg px-2 text-sm font-semibold hover:bg-beige/40"
                          title={t("admin.catProducts.editPrice")}
                          data-category-price={product.id}
                        >
                          {now.sale ? (
                            <span className="flex items-baseline gap-1">
                              <span className="text-[#9A2B1A]">{formatPrice(now.price)}</span>
                              <s className="text-xs font-normal text-coffee/45">{formatPrice(product.price)}</s>
                            </span>
                          ) : (
                            formatPrice(product.price)
                          )}
                        </button>
                      )}
                      <label className="flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs" data-category-available={product.id}>
                        <input
                          type="checkbox"
                          checked={product.available !== false}
                          onChange={(e) => void patchProduct(product, { available: e.target.checked }, e.target.checked ? "admin.catProducts.nowAvailable" : "admin.catProducts.nowUnavailable")}
                          className="h-4 w-4 accent-[#007A80]"
                        />
                        {t(product.available !== false ? "admin.catProducts.available" : "admin.catProducts.unavailable")}
                      </label>
                      <button type="button" onClick={() => onEdit(product)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-beige/50" aria-label={t("admin.catProducts.edit").replace("{name}", getLocalizedName(product, locale))} data-category-edit={product.id}>
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => setMoving({ product, to: "" })} className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-beige/50" aria-label={t("admin.catProducts.move").replace("{name}", getLocalizedName(product, locale))} data-category-move={product.id}>
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                    {editing && now.sale && <p className="w-full ps-14 text-[11px] text-amber-800">{t("admin.catProducts.saleNote")}</p>}
                  </div>
                );
              }}
            />
          )}
        </section>
      ))}

      <MoveDialog
        moving={moving}
        categories={categories}
        exclude={moving ? moving.product.subcategoryId || moving.product.categoryId : ""}
        busy={busy}
        onChange={(to) => setMoving((m) => (m ? { ...m, to } : m))}
        onCancel={() => setMoving(null)}
        onConfirm={() => moving && moving.to && void moveTo(moving.product, moving.to)}
        fromName={moving ? fromName(moving.product) : ""}
      />
      <AddExistingDialog
        open={adding}
        products={live}
        categories={categories}
        groups={groups}
        busy={busy}
        fromName={fromName}
        onCancel={() => setAdding(false)}
        onConfirm={(product, targetId) => void moveTo(product, targetId)}
      />
    </div>
  );
}

/** ⋯ → "Move to another category": choose the category; the product goes to its end. */
function MoveDialog({
  moving,
  categories,
  exclude,
  busy,
  fromName,
  onChange,
  onCancel,
  onConfirm,
}: {
  moving: { product: Product; to: string } | null;
  categories: readonly Category[];
  exclude: string;
  busy: boolean;
  fromName: string;
  onChange: (to: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const options = categoryOptions(categories, locale).filter((o) => o.id !== exclude);
  return (
    <AdminModal open={!!moving} onOpenChange={(open) => !open && !busy && onCancel()} size="sm">
      <AdminModalHeader onClose={onCancel}>
        <AdminModalTitle>{moving ? t("admin.catProducts.moveTitle").replace("{name}", getLocalizedName(moving.product, locale)) : ""}</AdminModalTitle>
      </AdminModalHeader>
      <AdminModalBody className="space-y-3" data-category-move-dialog>
        <select value={moving?.to ?? ""} onChange={(e) => onChange(e.target.value)} className="h-11 w-full rounded-xl border border-beige-dark/40 bg-transparent px-3 text-sm" aria-label={t("admin.catProducts.moveTo")} data-category-move-to>
          <option value="">{t("admin.catProducts.moveTo")}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
        {moving?.to && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">⚠ {t("admin.catProducts.leaves").replace("{from}", fromName)}</p>}
      </AdminModalBody>
      <AdminModalFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t("admin.sales.cancel")}</Button>
        <Button type="button" disabled={busy || !moving?.to} onClick={onConfirm} data-category-move-confirm>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}
          {t("admin.catProducts.moveConfirm")}
        </Button>
      </AdminModalFooter>
    </AdminModal>
  );
}

/** "+ Add existing product": search any product of another category, choose this category's group. */
function AddExistingDialog({
  open,
  products,
  categories,
  groups,
  busy,
  fromName,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  products: readonly Product[];
  categories: readonly Category[];
  groups: CategoryGroup[];
  busy: boolean;
  fromName: (p: Product) => string;
  onCancel: () => void;
  onConfirm: (product: Product, targetId: string) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Product | null>(null);
  const [target, setTarget] = useState("");
  const here = new Set(groups.flatMap((g) => g.products.map((p) => p.id)));
  const q = query.trim().toLocaleLowerCase();
  const matches = q
    ? products.filter((p) => !p.isTestProduct && !here.has(p.id) && [p.name_he, p.name_ar, p.name_en].some((n) => (n ?? "").toLocaleLowerCase().includes(q))).slice(0, 8)
    : [];
  const chosenTarget = target || groups[0]?.category.id || "";
  const close = () => {
    setQuery("");
    setPicked(null);
    setTarget("");
    onCancel();
  };
  return (
    <AdminModal open={open} onOpenChange={(next) => !next && !busy && close()} size="sm">
      <AdminModalHeader onClose={close}>
        <AdminModalTitle>{t("admin.catProducts.addTitle").replace("{category}", groups[0] ? categoryName(groups[0].category, locale) : "")}</AdminModalTitle>
      </AdminModalHeader>
      <AdminModalBody className="space-y-3" data-category-add-dialog>
        {picked ? (
          <p className="flex items-center justify-between gap-2 rounded-lg bg-beige/30 px-3 py-2 text-sm">
            <span>
              {getLocalizedName(picked, locale)} <span className="text-xs text-coffee/55">({t("admin.catProducts.now").replace("{category}", fromName(picked))})</span>
            </span>
            <button type="button" onClick={() => setPicked(null)} className="rounded-full p-1 hover:bg-black/5" aria-label={t("admin.sales.cancel")}>
              <X className="h-4 w-4" />
            </button>
          </p>
        ) : (
          <div className="space-y-1">
            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-coffee/40" />
              <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("admin.sales.searchProduct")} className="h-11 ps-9" data-category-add-search />
            </div>
            <ul className="max-h-56 overflow-auto">
              {matches.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setPicked(p)} className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-sm hover:bg-beige/40" data-category-add-match={p.id}>
                    <span>{getLocalizedName(p, locale)}</span>
                    <span className="text-xs text-coffee/55">{t("admin.catProducts.now").replace("{category}", fromName(p))}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {groups.length > 1 && (
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 text-xs text-coffee/60">{t("admin.catProducts.into")}</legend>
            {groups.map((g) => (
              <label key={g.category.id} className={cn("flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-sm", chosenTarget === g.category.id ? "border-turquoise bg-turquoise/10 text-turquoise" : "border-beige-dark/40")}>
                <input type="radio" name="add-into" checked={chosenTarget === g.category.id} onChange={() => setTarget(g.category.id)} className="accent-[#007A80]" />
                {categoryName(g.category, locale)}
              </label>
            ))}
          </fieldset>
        )}
        {picked && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">⚠ {t("admin.catProducts.leaves").replace("{from}", fromName(picked))}</p>}
      </AdminModalBody>
      <AdminModalFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={close}>{t("admin.sales.cancel")}</Button>
        <Button
          type="button"
          disabled={busy || !picked || !chosenTarget}
          onClick={() => {
            if (!picked) return;
            onConfirm(picked, chosenTarget);
            setQuery("");
            setPicked(null);
            setTarget("");
          }}
          data-category-add-confirm
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}
          {t("admin.catProducts.moveConfirm")}
        </Button>
      </AdminModalFooter>
    </AdminModal>
  );
}

/** Every category as an option: roots, and their subcategories indented (" › "). */
function categoryOptions(categories: readonly Category[], locale: "he" | "ar" | "en"): Array<{ id: string; label: string }> {
  const roots = categories.filter((c) => !c.parentId).sort((a, b) => a.sortOrder - b.sortOrder);
  return roots.flatMap((root) => [
    { id: root.id, label: categoryName(root, locale) },
    ...categories
      .filter((c) => c.parentId === root.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => ({ id: c.id, label: `${categoryName(root, locale)} › ${categoryName(c, locale)}` })),
  ]);
}
