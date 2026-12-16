"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDeepLinkParams } from "@/hooks/useDeepLinkParams";
import Image from "next/image";
import Link from "next/link";
import { useAdminPath } from "@/hooks/useAdminPath";
import { KpiChevron } from "./components/admin-kpi-card";
import { motion } from "framer-motion";
import { Plus, Pencil, Trash2, Loader2, Eye, ListOrdered, Languages } from "lucide-react";
import { FixNamesDialog, saveFixPatches } from "./translations/fix-names-dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAllCategories, useAllProducts, useProducts } from "@/hooks/useProducts";
import { CategoryProductsPanel } from "@/features/admin/category-products-panel";
import { ProductFormDialog } from "@/features/admin/product-form/product-form-dialog";
import { categoryProductTotal } from "@/lib/menu/category-order";
import { createCategory, updateCategory, deleteCategory, reorderCategories, updateProduct } from "@/services";
import { categorySchema, type CategoryInput } from "@/lib/validation/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  AdminModal,
  AdminModalBody,
  AdminModalFooter,
  AdminModalHeader,
  AdminModalTitle,
} from "@/features/admin/components/admin-modal";
import { ImageUpload } from "@/features/admin/image-upload";
import { SortableList } from "@/components/admin/sortable-list";
import { uploadCategoryImage, deleteImageByUrl } from "@/services/storageService";
import { cn } from "@/lib/utils";
import { isAllowedProductImageUrl } from "@/lib/menu/placeholders";
import { useT } from "@/components/providers/locale-provider";
import { useLocalizedName } from "@/lib/i18n/use-localized-name";
import { AdminPageHeader } from "./components/admin-page-header";
import {
  countProductsInCategory,
  countProductsInSubcategory,
  getRootCategoriesForAdmin,
} from "@/lib/menu/category-tree";
import type { Category } from "@/types";
import { FreeDeliveryFields } from "@/features/admin/free-delivery-fields";
import { useIsSystemAdmin } from "@/features/admin/use-is-system-admin";

const ICONS = ["coffee", "cup-soda", "cake", "salad", "sandwich", "ice-cream", "milk", "star"];

type StatusFilter = "all" | "active" | "hidden";

export function CategoriesAdmin() {
  const t = useT();
  const nameOf = useLocalizedName();
  const isSystemAdmin = useIsSystemAdmin();
  const { categories, loading } = useAllCategories();
  const { products } = useProducts();
  // All products (hidden and off ones too) for "the category's products".
  const { products: allProducts } = useAllProducts();
  const [productsOf, setProductsOf] = useState<Category | null>(null);
  const [editingProduct, setEditingProduct] = useState<import("@/types").Product | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const [viewing, setViewing] = useState<Category | null>(null);
  /** "Fix and translate": the same window as on the products page, opened on the categories tab. */
  const [fixOpen, setFixOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ordered, setOrdered] = useState<Category[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const adminPath = useAdminPath();

  const sorted = useMemo(
    () => [...categories].sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const filtered = useMemo(() => {
    const base = ordered.length ? ordered : sorted;
    if (statusFilter === "active") return base.filter((c) => c.active);
    if (statusFilter === "hidden") return base.filter((c) => !c.active);
    return base;
  }, [ordered, sorted, statusFilter]);

  const productCount = (cat: Category) =>
    cat.parentId
      ? countProductsInSubcategory(products, cat.id)
      : countProductsInCategory(products, cat.id, categories);

  const parentOptions = useMemo(
    () => getRootCategoriesForAdmin(categories).filter((c) => c.id !== editing?.id),
    [categories, editing?.id]
  );

  const form = useForm({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      nameHe: "",
      nameAr: "",
      nameEn: "",
      icon: "coffee",
      imageUrl: "",
      color: "#8B6914",
      sortOrder: 0,
      active: true,
      parentId: "",
      showOnOffers: false,
      freeDelivery: false,
      freeDeliveryMin: 0,
    },
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      nameHe: "",
      nameAr: "",
      nameEn: "",
      icon: "coffee",
      imageUrl: "",
      color: "#8B6914",
      sortOrder: categories.length + 1,
      active: true,
      parentId: "",
      showOnOffers: false,
      freeDelivery: false,
      freeDeliveryMin: 0,
    });
    setError(null);
    setOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    form.reset({
      nameHe: cat.name_he,
      nameAr: cat.name_ar,
      nameEn: cat.name_en,
      icon: cat.icon,
      imageUrl: cat.image || undefined,
      color: cat.color,
      sortOrder: cat.sortOrder,
      active: cat.active,
      parentId: cat.parentId ?? "",
      showOnOffers: cat.showOnOffers === true,
      freeDelivery: cat.freeDelivery === true,
      freeDeliveryMin: cat.freeDeliveryMin ?? 0,
    });
    setError(null);
    setOpen(true);
  };

  // From the admin search: ?edit=<id> opens that category's editor once the categories have loaded.
  const deepLink = useDeepLinkParams(["edit"]);
  const deepLinkUsed = useRef(false);
  useEffect(() => {
    if (!deepLink || deepLinkUsed.current) return;
    if (!deepLink.edit) {
      deepLinkUsed.current = true;
      return;
    }
    if (loading) return;
    deepLinkUsed.current = true;
    const category = categories.find((c) => c.id === deepLink.edit);
    if (category) openEdit(category);
    // openEdit is recreated every render; the ref makes this run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLink, loading, categories]);

  const onSubmit = form.handleSubmit(async (data) => {
    setSaving(true);
    setError(null);
    const payload = {
      ...data,
      parentId: data.parentId?.trim() ? data.parentId : undefined,
    };
    const result = editing
      ? await updateCategory(editing.id, payload)
      : await createCategory(payload);
    setSaving(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setOpen(false);
  });

  const handleDelete = async (id: string) => {
    if (!confirm(t("admin.categories.deleteConfirm"))) return;
    await deleteCategory(id);
  };

  const toggleActive = async (cat: Category) => {
    if (togglingId) return;
    setTogglingId(cat.id);
    await updateCategory(cat.id, { active: !cat.active });
    setTogglingId(null);
  };

  const handleReorder = async (items: Category[]) => {
    setOrdered(items);
    await reorderCategories(items.map((c) => c.id));
  };

  const filterOptions: { id: StatusFilter; label: string }[] = [
    { id: "all", label: t("admin.categories.filterAll") },
    { id: "active", label: t("admin.categories.filterActive") },
    { id: "hidden", label: t("admin.categories.filterHidden") },
  ];

  const renderCategoryCard = (cat: Category, dragHandle: React.ReactNode) => {
    const parent = cat.parentId ? categories.find((c) => c.id === cat.parentId) : null;
    return (
    <motion.div
      layout
      className={cn(
        "flex items-center gap-3 rounded-2xl p-4 shadow-soft transition-colors",
        cat.parentId && "ms-4 border-s-2 border-turquoise/25",
        cat.active
          ? "bg-warm-white dark:bg-white/5"
          : "bg-beige/50 opacity-55 dark:bg-white/[0.03]"
      )}
    >
      {dragHandle}
      <div
        className={cn(
          "h-12 w-12 shrink-0 overflow-hidden rounded-xl",
          !cat.active && "grayscale"
        )}
        style={{ backgroundColor: cat.active ? cat.color : "#9ca3af" }}
      >
        {cat.image && isAllowedProductImageUrl(cat.image) ? (
          <Image
            src={cat.image}
            alt={cat.name_en}
            width={48}
            height={48}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-lg text-white/90">
            {cat.icon.slice(0, 1).toUpperCase()}
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p
            className={cn(
              "font-medium",
              cat.active
                ? "text-dark-brown"
                : "text-coffee/50"
            )}
          >
            {nameOf(cat)}
          </p>
          {!cat.active && (
            <Badge variant="cancelled">{t("admin.categories.hiddenBadge")}</Badge>
          )}
          {cat.freeDelivery && (
            <Badge variant="outline" className="text-xs" data-category-free-delivery-badge>
              🚚 {t("offers.freeDelivery")}
            </Badge>
          )}
          {cat.showOnOffers && (
            <Badge variant="outline" className="border-turquoise/40 text-xs text-turquoise" data-category-offers-badge>
              {t("admin.categories.onOffersBadge")}
            </Badge>
          )}
          {parent && (
            <Badge variant="outline" className="text-xs">
              ↳ {nameOf(parent)}
            </Badge>
          )}
          <button
            type="button"
            onClick={() => setProductsOf(cat)}
            className="inline-flex items-center gap-1 rounded-full border border-turquoise/40 px-2 py-0.5 text-xs font-semibold text-turquoise hover:bg-turquoise/10"
            title={t("admin.catProducts.open")}
            data-category-open-products={cat.id}
          >
            <ListOrdered className="h-3 w-3" />
            {categoryProductTotal(allProducts, categories, cat.id)} {t("admin.products")}
          </button>
        </div>
        {nameOf(cat) !== cat.name_he && (
        <p className="text-sm text-coffee/50" dir="rtl">
          {cat.name_he}
        </p>
        )}
        <p className="mt-0.5 text-xs text-coffee/40">{cat.icon} · #{cat.sortOrder}</p>
      </div>

      <button
        type="button"
        onClick={() => void toggleActive(cat)}
        disabled={togglingId === cat.id}
        title={cat.active ? t("admin.categories.deactivate") : t("admin.categories.activate")}
        className={cn(
          "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
          cat.active
            ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400"
            : "bg-gray-100 text-gray-500 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-400"
        )}
      >
        {togglingId === cat.id ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <span
            className={cn(
              "h-2 w-2 rounded-full",
              cat.active ? "bg-emerald-500" : "bg-gray-400"
            )}
          />
        )}
        {cat.active ? t("admin.status.active") : t("admin.status.inactive")}
      </button>

      <div className="flex shrink-0 gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setProductsOf(cat)}
          title={t("admin.catProducts.open")}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setViewing(cat)}
          title={t("admin.action.view")}
        >
          <Eye className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => openEdit(cat)}
          title={t("admin.action.edit")}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => handleDelete(cat.id)}
          title={t("admin.action.delete")}
        >
          <Trash2 className="h-3.5 w-3.5 text-red-500" />
        </Button>
      </div>
    </motion.div>
    );
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("admin.categories.title")}
        subtitle={`${t("admin.banners.dragHint")} · ${categories.length} ${t("admin.categories")}`}
        actions={
          <>
            <Button type="button" variant="outline" onClick={() => setFixOpen(true)} disabled={loading || categories.length === 0} data-fix-names-open>
              <Languages className="h-4 w-4" />
              {t("admin.fixNames.button")}
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              {t("admin.categories.new")}
            </Button>
          </>
        }
      />
      <FixNamesDialog
        open={fixOpen}
        onOpenChange={setFixOpen}
        products={allProducts}
        categories={categories}
        initialTab="categoryName"
        onSave={(patches) =>
          saveFixPatches(patches, { product: (id, patch) => updateProduct(id, patch), category: (id, patch) => updateCategory(id, patch) })
        }
      />

      <div className="flex flex-wrap gap-2">
        {filterOptions.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setStatusFilter(opt.id)}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
              statusFilter === opt.id
                ? "bg-turquoise text-ivory"
                : "bg-beige/60 text-coffee hover:bg-beige dark:bg-white/10"
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-beige-dark/30 py-12 text-center text-sm text-coffee/50">
          {t("admin.categories.noResults")}
        </p>
      ) : statusFilter === "all" ? (
        <SortableList
          className="space-y-3"
          items={filtered}
          onReorder={handleReorder}
          renderItem={(cat, dragHandle) => renderCategoryCard(cat, dragHandle)}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((cat) => (
            <div key={cat.id}>{renderCategoryCard(cat, null)}</div>
          ))}
        </div>
      )}

      {/* View-only dialog — no data changes */}
      <AdminModal open={!!viewing} onOpenChange={() => setViewing(null)} size="sm">
        <AdminModalHeader onClose={() => setViewing(null)}>
          <AdminModalTitle>{t("admin.categories.viewTitle")}</AdminModalTitle>
        </AdminModalHeader>
        <AdminModalBody>
          {viewing && (
            <div className="space-y-4 text-sm">
              <div className="flex items-start gap-4">
                <div
                  className="h-16 w-16 shrink-0 overflow-hidden rounded-xl"
                  style={{ backgroundColor: viewing.color }}
                >
                  {viewing.image && isAllowedProductImageUrl(viewing.image) ? (
                    <Image
                      src={viewing.image}
                      alt={viewing.name_en}
                      width={64}
                      height={64}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xl text-white/90">
                      {viewing.icon.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-lg font-semibold" dir="auto">{nameOf(viewing) || viewing.name_ar || viewing.name_en}</p>
                  <Badge variant={viewing.active ? "ready" : "cancelled"}>
                    {viewing.active ? t("admin.status.active") : t("admin.categories.hiddenBadge")}
                  </Badge>
                </div>
              </div>

              <dl className="grid gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-coffee/45">{t("admin.categoryNameHe")}</dt>
                  <dd className="font-medium" dir="rtl">
                    {viewing.name_he}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-coffee/45">{t("admin.categoryNameAr")}</dt>
                  <dd className="font-medium" dir="rtl">
                    {viewing.name_ar}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-coffee/45">{t("admin.categoryNameEn")}</dt>
                  <dd className="font-medium">{viewing.name_en}</dd>
                </div>
                <div>
                  <dt className="text-xs text-coffee/45">{t("admin.categories.icon")}</dt>
                  <dd className="font-medium">{viewing.icon}</dd>
                </div>
                <div>
                  <dt className="text-xs text-coffee/45">{t("admin.categories.color")}</dt>
                  <dd className="flex items-center gap-2 font-medium">
                    <span
                      className="inline-block h-4 w-4 rounded border border-beige-dark/30"
                      style={{ backgroundColor: viewing.color }}
                    />
                    {viewing.color}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-coffee/45">{t("admin.categories.sortOrder")}</dt>
                  <dd className="font-medium">{viewing.sortOrder}</dd>
                </div>
                <div>
                  <dt className="text-xs text-coffee/45">{t("admin.products")}</dt>
                  <dd className="font-medium">
                    {productCount(viewing)}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </AdminModalBody>
      </AdminModal>

      <AdminModal open={!!productsOf} onOpenChange={(next) => !next && setProductsOf(null)} size="lg">
        <AdminModalHeader onClose={() => setProductsOf(null)}>
          <AdminModalTitle>{productsOf ? t("admin.catProducts.title").replace("{category}", nameOf(productsOf)) : ""}</AdminModalTitle>
        </AdminModalHeader>
        <AdminModalBody>
          {productsOf && <CategoryProductsPanel categoryId={productsOf.id} products={allProducts} categories={categories} onEdit={setEditingProduct} />}
        </AdminModalBody>
        {productsOf && (
          <AdminModalFooter>
            {/* The same products in the full Products list (filters, bulk actions, export). */}
            <Link
              href={`${adminPath("products")}?category=${encodeURIComponent(productsOf.id)}`}
              className="group inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-turquoise hover:bg-turquoise/10 dark:text-teal-300 dark:hover:bg-teal-300/10"
              data-category-products-link={productsOf.id}
            >
              {t("admin.catProducts.openInProducts")}
              <KpiChevron className="text-turquoise dark:text-teal-300" />
            </Link>
          </AdminModalFooter>
        )}
      </AdminModal>
      <ProductFormDialog
        open={!!editingProduct}
        onOpenChange={(next) => !next && setEditingProduct(null)}
        editing={editingProduct}
        categories={categories}
        productsCount={allProducts.length}
      />

      <AdminModal open={open} onOpenChange={setOpen} size="md">
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <AdminModalHeader onClose={() => setOpen(false)}>
            <AdminModalTitle>
              {editing ? t("admin.categories.edit") : t("admin.categories.new")}
            </AdminModalTitle>
          </AdminModalHeader>
          <AdminModalBody className="space-y-5">
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-coffee/45">
                {t("admin.categories.namesSection")}
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="nameHe">{t("admin.categoryNameHe")}</Label>
                  <Input id="nameHe" dir="rtl" {...form.register("nameHe")} className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="nameAr">{t("admin.categoryNameAr")}</Label>
                  <Input id="nameAr" dir="rtl" {...form.register("nameAr")} className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="nameEn">{t("admin.categoryNameEn")}</Label>
                  <Input id="nameEn" {...form.register("nameEn")} className="mt-1" />
                </div>
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-coffee/45">
                {t("admin.categories.settingsSection")}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Label htmlFor="parentId">{t("admin.categories.parentCategory")}</Label>
                  <select
                    id="parentId"
                    {...form.register("parentId")}
                    className="mt-1 h-10 w-full rounded-xl border border-beige-dark/30 bg-warm-white px-3 text-sm dark:border-white/10 dark:bg-white/5"
                  >
                    <option value="">{t("admin.categories.rootCategory")}</option>
                    {parentOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {nameOf(c)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="icon">{t("admin.categories.icon")}</Label>
                  <select
                    id="icon"
                    {...form.register("icon")}
                    className="mt-1 h-10 w-full rounded-xl border border-beige-dark/30 bg-warm-white px-3 text-sm dark:border-white/10 dark:bg-white/5"
                  >
                    {ICONS.map((ic) => (
                      <option key={ic} value={ic}>
                        {ic}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="color">{t("admin.categories.color")}</Label>
                  <Input id="color" type="color" {...form.register("color")} className="mt-1 h-10 p-1" />
                </div>
                <div>
                  <Label htmlFor="sortOrder">{t("admin.categories.sortOrder")}</Label>
                  <Input
                    id="sortOrder"
                    type="number"
                    {...form.register("sortOrder", { valueAsNumber: true })}
                    className="mt-1"
                  />
                </div>
              </div>
            </section>

            <ImageUpload
              compact
              label={t("admin.categories.coverImage")}
              value={form.watch("imageUrl") ?? ""}
              onChange={(url) => form.setValue("imageUrl", url)}
              onUpload={(file, onProgress) =>
                uploadCategoryImage(file, editing?.id ?? `new-${Date.now()}`, onProgress)
              }
              onDelete={deleteImageByUrl}
            />
            <p className="-mt-2 text-xs text-coffee/55" data-category-image-hint>
              {t("admin.categories.coverImageHint")}
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" {...form.register("active")} className="rounded" />
              {t("admin.categories.visibleInCatalog")}
            </label>
            <label className="flex items-start gap-2 text-sm" data-category-show-on-offers>
              <input type="checkbox" {...form.register("showOnOffers")} className="mt-0.5 rounded" />
              <span>
                {t("admin.categories.showOnOffers")}
                <span className="block text-xs text-coffee/55">{t("admin.categories.showOnOffersHint")}</span>
              </span>
            </label>
            <div data-category-free-delivery>
              <FreeDeliveryFields
                enabled={form.watch("freeDelivery") === true}
                min={form.watch("freeDeliveryMin") ? String(form.watch("freeDeliveryMin")) : ""}
                onChange={(patch) => {
                  if (patch.freeDelivery !== undefined) form.setValue("freeDelivery", patch.freeDelivery, { shouldDirty: true });
                  if (patch.freeDeliveryMin !== undefined) form.setValue("freeDeliveryMin", Number(patch.freeDeliveryMin) || 0, { shouldDirty: true });
                }}
                hint={t("admin.categories.freeDeliveryHint")}
                locked={!isSystemAdmin}
              />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
          </AdminModalBody>
          <AdminModalFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              {t("admin.action.cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : editing ? (
                t("admin.action.save")
              ) : (
                t("admin.action.create")
              )}
            </Button>
          </AdminModalFooter>
        </form>
      </AdminModal>
    </div>
  );
}
