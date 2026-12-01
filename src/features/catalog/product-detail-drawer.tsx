"use client";

import { useState } from "react";
import Image from "next/image";
import { Check, Heart, Minus, Plus, ShoppingBag, X, Share2, Sparkles, ImageIcon } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { displayPrice, cn } from "@/lib/utils";
import { useT, useLocale } from "@/components/providers/locale-provider";
import { useLocalizedProduct } from "@/hooks/useLocalizedContent";
import { useCart } from "@/features/cart/cart-context";
import { useFavorites } from "@/hooks/useFavorites";
import { useProducts } from "@/hooks/useProducts";
import { useProductBuilderConfig } from "@/hooks/useModifiers";
import { useIsMobile } from "@/hooks/useIsMobile";
import { getProductImage } from "@/lib/menu/placeholders";
import { PictureFill } from "@/components/catalog/picture-fill";
import {
  calculateLineTotal,
  productHasBuilder,
  getSuggestedProducts,
} from "@/lib/product-builder/engine";
import { AddonsWizard } from "@/features/catalog/addons-wizard";
import { ProductCard } from "./product-card";
import { ProductFreeDeliveryTag, SalePrice, useProductPrice } from "@/features/sales/sale-price-view";
import type { CartItem, Product } from "@/types";
import type { SelectedModifier } from "@/types/modifiers";

interface ProductDetailDrawerProps {
  product: Product | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectProduct?: (product: Product) => void;
  /** Edit a line already in the cart: opens with its quantity, note and add-ons; "Save changes". */
  editItem?: CartItem | null;
}

function ProductDetailContent({
  product,
  onOpenChange,
  onSelectProduct,
  layout = "stack",
  editItem,
}: {
  product: Product;
  onOpenChange: (open: boolean) => void;
  onSelectProduct?: (product: Product) => void;
  /** stack = phone/tablet vertical; split = desktop side-by-side */
  layout?: "stack" | "split";
  editItem?: CartItem | null;
}) {
  const t = useT();
  const { locale } = useLocale();
  const localized = useLocalizedProduct(product);
  const { addItem, updateConfiguredItem } = useCart();
  const { isFavorite, toggleFavorite } = useFavorites();
  const { products, loading: productsLoading } = useProducts({ active: true });
  const { config, loading: configLoading } = useProductBuilderConfig(product.id);
  const isEdit = !!editItem;
  const [quantity, setQuantity] = useState(editItem?.quantity ?? 1);
  const [notes, setNotes] = useState(editItem?.notes ?? "");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const hasBuilder = config ? productHasBuilder(config) : false;
  // Editing: the cart keeps a copy of the product from when it was added; use today's menu data
  // (price, availability). Gone from the menu or unavailable → cannot be saved (delete still works).
  const liveProduct = isEdit ? products.find((p) => p.id === product.id) : product;
  const available = isEdit ? !productsLoading && !!liveProduct?.available : product.available;
  // The price now: the sale price while a sale is on (add-ons stay full price).
  const pricing = useProductPrice(liveProduct ?? product);
  const basePrice = pricing.price;
  // Edit without an add-ons step: add-ons kept from before stay at their price.
  const editUnitPrice = editItem && editItem.selections.length > 0 ? editItem.unitPrice : basePrice;
  const suggestions = config && !isEdit ? getSuggestedProducts(config, products, locale) : [];
  const imageSrc = getProductImage(product.image, product.categoryId);
  const isSplit = layout === "split";

  const saveEdit = (selections: SelectedModifier[], unitPrice: number) => {
    if (!editItem) return;
    updateConfiguredItem(editItem.lineId, {
      selections,
      unitPrice,
      quantity,
      notes: notes.trim() || undefined,
    });
    setWizardOpen(false);
    onOpenChange(false);
  };

  const handleAdd = () => {
    if (!available || configLoading) return;
    if (hasBuilder && config) {
      setWizardOpen(true);
      return;
    }
    if (editItem) {
      // No add-ons to choose (any kept from before stay as they were).
      saveEdit(editItem.selections, editUnitPrice);
      return;
    }
    addItem(product, {
      selections: [],
      unitPrice: basePrice,
      notes: notes.trim() || undefined,
      quantity,
    });
    onOpenChange(false);
    setQuantity(1);
    setNotes("");
  };

  const handleConfiguredAdd = ({
    selections,
    unitPrice,
  }: {
    selections: SelectedModifier[];
    unitPrice: number;
  }) => {
    if (editItem) {
      saveEdit(selections, unitPrice);
      return;
    }
    addItem(product, {
      selections,
      unitPrice,
      notes: notes.trim() || undefined,
      quantity,
      configurable: true,
    });
    setWizardOpen(false);
    onOpenChange(false);
    setQuantity(1);
    setNotes("");
  };

  const handleShare = async () => {
    if (navigator.share) {
      await navigator.share({
        title: localized.name,
        text: localized.description,
        url: window.location.href,
      });
    }
  };

  const imageActions = (
    <>
      <div className="absolute top-4 start-4 z-20 flex gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleFavorite(product.id);
          }}
          aria-label={t("catalog.favorite")}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-warm-white/95 shadow-soft"
        >
          <Heart
            className={cn(
              "h-4 w-4",
              isFavorite(product.id) ? "fill-red-400 text-red-400" : "text-coffee/50"
            )}
            strokeWidth={1.75}
          />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleShare();
          }}
          aria-label={t("common.share", "Share")}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-warm-white/95 shadow-soft"
        >
          <Share2 className="h-4 w-4 text-coffee/50" strokeWidth={1.75} />
        </button>
      </div>
      <div className="absolute bottom-4 end-4 z-20 flex gap-2">
        {product.isPopular && <Badge variant="popular">{t("catalog.popularBadge")}</Badge>}
        {product.isNew && <Badge variant="new">{t("catalog.newBadge")}</Badge>}
      </div>
    </>
  );

  // The window's own top corner on the reading-end side (not the photo's): with the side-by-side
  // desktop layout the photo is on the start side, so a photo-relative X landed mid-window.
  const closeButton = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpenChange(false);
      }}
      aria-label={t("common.close")}
      className="absolute top-[max(0.75rem,env(safe-area-inset-top))] end-3 z-30 flex h-11 w-11 min-h-11 min-w-11 items-center justify-center rounded-full bg-ivory text-espresso shadow-md ring-1 ring-black/5 sm:end-4"
      data-product-close
    >
      <X className="h-5 w-5" strokeWidth={2.25} />
    </button>
  );

  return (
    <>
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col overflow-hidden",
          isSplit && "lg:grid lg:grid-cols-[45%_55%]"
        )}
      >
        {closeButton}
        <div
          className={cn(
            "relative w-full shrink-0 overflow-hidden bg-beige/30",
            isSplit
              ? "aspect-[5/3] max-h-[min(42dvh,360px)] lg:aspect-auto lg:max-h-none lg:h-full lg:min-h-0"
              : "aspect-[4/3] max-h-[min(42dvh,340px)] sm:aspect-[16/10] sm:max-h-[min(40dvh,360px)]"
          )}
          onClick={() => setZoomed(!zoomed)}
        >
          {imageSrc ? (
            <PictureFill
              src={imageSrc}
              alt={localized.name}
              full={(liveProduct ?? product).showFullImage}
              className={cn("transition-transform", zoomed && "scale-105")}
              sizes={isSplit ? "(min-width: 1024px) 380px, 100vw" : "100vw"}
              priority
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-beige/60 via-cream to-beige/40">
              <ImageIcon className="h-12 w-12 text-coffee/20" strokeWidth={1.5} />
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-espresso/35 via-transparent to-transparent" />
          {imageActions}
        </div>

        <div className="flex min-h-0 flex-1 flex-col bg-warm-white">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 sm:py-6 lg:px-7 lg:py-7">
            <div className={cn("space-y-1.5", isSplit && "lg:pe-12")}>
              <h2 className="font-display text-2xl font-bold sm:text-[1.75rem]" dir={localized.dir}>
                {localized.name}
              </h2>
              <div className="flex flex-wrap items-end gap-x-3 gap-y-1" data-detail-price>
                <SalePrice product={liveProduct ?? product} size="lg" until className="text-2xl font-bold text-turquoise" />
                <ProductFreeDeliveryTag product={liveProduct ?? product} />
                {pricing.sale && (
                  <span className="text-sm font-semibold text-[#9A2B1A] dark:text-[#FF8A73]" data-sale-save>
                    {t("sale.save").replace("{amount}", displayPrice(Math.round((pricing.regular - pricing.price) * 100) / 100))}
                  </span>
                )}
              </div>
              {pricing.sale && hasBuilder && <p className="text-xs text-coffee/60">{t("sale.addonsFull")}</p>}
              {isEdit && !productsLoading && !available && (
                <p className="text-sm font-medium text-red-600">{t("catalog.unavailable")}</p>
              )}
            </div>

            {localized.description && (
              <p
                className="mt-4 text-[15px] leading-relaxed text-coffee/75"
                dir={localized.dir}
              >
                {localized.description}
              </p>
            )}

            <div className="mt-6 space-y-2">
              <Label className="text-sm font-medium">{t("cart.quantity")}</Label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  aria-label={t("cart.decreaseQuantity")}
                  className="flex h-12 w-12 items-center justify-center rounded-xl border border-beige-dark/30"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-10 text-center text-lg font-bold">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity(quantity + 1)}
                  aria-label={t("cart.increaseQuantity")}
                  className="flex h-12 w-12 items-center justify-center rounded-xl border border-beige-dark/30"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-6">
              <Label htmlFor={`product-notes-${product.id}`} className="text-sm">
                {t("builder.notes")}
              </Label>
              <Textarea
                id={`product-notes-${product.id}`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder={t("builder.notesPlaceholder")}
                className="mt-1.5 min-h-[96px] resize-none rounded-xl"
              />
            </div>

            {suggestions.length > 0 && (
              <div className="mt-6 rounded-2xl border border-turquoise/20 bg-turquoise/5 p-4">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-turquoise">
                  <Sparkles className="h-4 w-4" />
                  {t("builder.suggestions")}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {suggestions.map(({ product: sug }) => (
                    <ProductCard
                      key={sug.id}
                      product={sug}
                      onClick={() => onSelectProduct?.(sug)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-beige-dark/15 bg-warm-white px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 lg:px-7">
            <Button
              variant="turquoise"
              size="lg"
              className="h-12 w-full rounded-xl shadow-soft"
              onClick={handleAdd}
              disabled={!available || configLoading}
            >
              {isEdit ? (
                <>
                  <Check className="h-4 w-4" strokeWidth={2} />
                  {t("builder.saveChanges")}
                  {/* With add-ons the price is set in the next step. */}
                  {!hasBuilder && ` · ${displayPrice(calculateLineTotal(editUnitPrice, quantity))}`}
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4" strokeWidth={1.75} />
                  {t("catalog.addToCart")} · {displayPrice(calculateLineTotal(basePrice, quantity))}
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {hasBuilder && config && (
        <AddonsWizard
          open={wizardOpen}
          onOpenChange={setWizardOpen}
          product={product}
          config={config}
          quantity={quantity}
          initialSelections={editItem?.selections}
          mode={isEdit ? "edit" : "add"}
          onConfirm={handleConfiguredAdd}
        />
      )}
    </>
  );
}

export function ProductDetailDrawer({
  product,
  open,
  onOpenChange,
  onSelectProduct,
  editItem,
}: ProductDetailDrawerProps) {
  const isPhone = useIsMobile(768);

  const body = product ? (
    <>
      <DialogHeader className="sr-only">
        <DialogTitle>{product.name_he || product.name_en}</DialogTitle>
        <DialogDescription>
          {product.description_he || product.description_en}
        </DialogDescription>
      </DialogHeader>
      <ProductDetailContent
        key={editItem?.lineId ?? product.id}
        product={product}
        onOpenChange={onOpenChange}
        onSelectProduct={onSelectProduct}
        layout={isPhone ? "stack" : "split"}
        editItem={editItem}
      />
    </>
  ) : null;

  // Phone: true full-screen product view (no sunken bottom sheet)
  if (isPhone) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          layout="custom"
          hideCloseButton
          className="inset-0 flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col overflow-hidden rounded-none border-0 p-0 shadow-none"
          style={{ backgroundColor: "#FFFFFF" }}
        >
          {body}
        </DialogContent>
      </Dialog>
    );
  }

  // Tablet + desktop: centered modal (tablet uses vertical stack via CSS until lg)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className={cn(
          "flex gap-0 overflow-hidden p-0",
          "h-[min(780px,calc(100dvh-40px))] max-h-[calc(100dvh-40px)]",
          "w-[min(860px,calc(100vw-40px))] max-w-[860px]"
        )}
      >
        {body}
      </DialogContent>
    </Dialog>
  );
}
