"use client";

import { useMemo } from "react";
import Image from "next/image";
import { getProductImage } from "@/lib/menu/placeholders";
import { Package, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PictureFill } from "@/components/catalog/picture-fill";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useSaleClock } from "@/features/sales/sale-price-view";
import { bundleDescription, bundleName, bundleSeparateRange, productFitsSlot, slotCount, type Bundle, type BundleSlot } from "@/lib/bundles/bundle";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { priceNow, saleUntilText } from "@/lib/sales/sale-price";
import { cn, displayPrice } from "@/lib/utils";
import type { Category, Product } from "@/types";

const orderable = (p: Product) => p.available !== false && p.active !== false && !p.hidden;

/** One part in words: "2 × Cappuccino", "Choose 1 of: Latte, Espresso", "Choose 1 from Pastries". */
export function slotText(
  slot: BundleSlot,
  products: readonly Product[],
  categories: readonly Category[],
  locale: "he" | "ar" | "en",
  t: (key: string) => string
): string {
  const n = slotCount(slot);
  if (slot.kind === "fixed") {
    const p = products.find((x) => x.id === slot.productId);
    const name = p ? getLocalizedName(p, locale).trim() : "";
    return n > 1 ? `${n} × ${name}` : name;
  }
  if (slot.kind === "category") {
    const c = categories.find((x) => x.id === slot.categoryId);
    return t("bundles.part.chooseCategory").replace("{n}", String(n)).replace("{category}", c ? getLocalizedName(c, locale) : "");
  }
  const names = products.filter((p) => orderable(p) && productFitsSlot(slot, p)).map((p) => getLocalizedName(p, locale).trim());
  if (names.length === 1) return n > 1 ? `${n} × ${names[0]}` : names[0]!;
  const sep = locale === "ar" ? "، " : ", ";
  return t("bundles.part.chooseFrom").replace("{n}", String(n)).replace("{list}", names.join(sep));
}

/**
 * MENU DISPLAY only: what's in a bundle (read only, no cart): picture, name, price with what the
 * products cost separately struck through, each part in words, until when, 🚚, and how to order.
 */
export function MenuBundleDetailsModal({
  bundle,
  products,
  categories,
  open,
  onOpenChange,
}: {
  bundle: Bundle | null;
  products: readonly Product[];
  categories: readonly Category[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { locale, dir } = useLocale();
  const isMobile = useIsMobile(768);
  const clock = useSaleClock();
  const now = clock || Date.now();
  const range = useMemo(
    () =>
      bundle
        ? bundleSeparateRange(bundle, products.map((p) => ({ id: p.id, categoryId: p.categoryId, priceNow: priceNow(p, now).price, orderable: orderable(p) })))
        : null,
    [bundle, products, now]
  );

  const images = useMemo(() => {
    const shown: string[] = [];
    for (const slot of bundle?.slots ?? []) {
      const first = products.find((p) => p.image && productFitsSlot(slot, p));
      if (first) shown.push(getProductImage(first.image, first.categoryId));
      if (shown.length === 3) break;
    }
    return shown;
  }, [bundle, products]);

  const closeButton = (
    <button
      type="button"
      onClick={() => onOpenChange(false)}
      aria-label={t("common.close", "סגור")}
      className="absolute end-3 top-3 z-30 flex h-10 w-10 items-center justify-center rounded-full bg-warm-white/95 text-dark-brown shadow-soft ring-1 ring-beige-dark/15 dark:ring-white/10"
    >
      <X className="h-4 w-4" strokeWidth={1.75} />
    </button>
  );

  const name = bundle ? bundleName(bundle, locale) : "";
  const description = bundle ? bundleDescription(bundle, locale) : "";
  const save = bundle && range ? Math.max(0, range.min - bundle.price) : 0;

  const body = bundle ? (
    <div className="flex min-h-0 flex-1 flex-col" data-menu-bundle-details={bundle.id}>
      <DialogHeader className="sr-only">
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-beige/40 dark:bg-white/5 sm:aspect-[2/1]">
        {bundle.imageUrl ? (
          <PictureFill src={bundle.imageUrl} alt="" full={bundle.showFullImage} sizes="(max-width:768px) 100vw, 640px" />
        ) : images.length > 0 ? (
          // No picture of its own: the products' pictures, as on the card.
          <div className={cn("absolute inset-0 grid gap-0.5", images.length === 1 ? "grid-cols-1" : images.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
            {images.map((src, i) => (
              <div key={i} className="relative h-full w-full">
                <Image src={src} alt="" fill sizes="(max-width:768px) 50vw, 320px" loading="eager" className="object-cover" />
              </div>
            ))}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-coffee/30">
            <Package className="h-14 w-14" strokeWidth={1.25} />
          </div>
        )}
        <span className="absolute start-3 top-3 rounded-full bg-[#9A2B1A] px-3 py-1 text-xs font-bold text-white">{t("bundles.tag")}</span>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
        <div className="space-y-2">
          <h2 className="font-display text-2xl font-bold leading-snug text-dark-brown">{name}</h2>
          {description && <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-coffee/75">{description}</p>}
          <p className="flex flex-wrap items-baseline gap-x-2 pt-1">
            <span className="font-display text-2xl font-bold text-[#9A2B1A] dark:text-[#FF8A73]" data-menu-bundle-price>{displayPrice(bundle.price)}</span>
            {save > 0 && range && <s className="text-base text-coffee/45">{displayPrice(range.min)}</s>}
          </p>
          {save > 0 && range && (
            <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              {t(range.max > range.min ? "bundles.saveAtLeast" : "bundles.save").replace("{amount}", displayPrice(save))}
            </p>
          )}
          <p className="flex flex-wrap gap-x-3 text-xs text-coffee/55">
            <span>{t("sale.until").replace("{date}", saleUntilText(bundle.endsAt))}</span>
            {bundle.freeDelivery && (
              <span className="font-semibold text-turquoise">
                🚚 {bundle.freeDeliveryMin ? t("offers.freeDeliveryFrom").replace("{min}", displayPrice(bundle.freeDeliveryMin)) : t("offers.freeDelivery")}
              </span>
            )}
          </p>
        </div>
        <section className="space-y-2">
          <h3 className="text-[15px] font-semibold text-dark-brown">{t("bundles.whatsInside")}</h3>
          <ol className="space-y-2">
            {bundle.slots.map((slot, i) => (
              <li
                key={slot.id}
                className="flex items-start gap-3 rounded-xl bg-beige/45 px-3.5 py-3 text-[14px] leading-snug text-dark-brown ring-1 ring-beige-dark/10 dark:ring-white/10"
                data-menu-bundle-part={slot.id}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-turquoise/10 text-xs font-bold text-turquoise">{i + 1}</span>
                <span className="min-w-0 flex-1 font-medium">{slotText(slot, products, categories, locale, t)}</span>
              </li>
            ))}
          </ol>
          <p className="text-xs text-coffee/55">{t("bundles.addonsExtra")}</p>
          <p className="text-xs font-medium text-coffee/70">{t("bundles.orderHint")}</p>
        </section>
      </div>
    </div>
  ) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir={dir}
        hideCloseButton
        {...(isMobile ? { layout: "custom" as const } : {})}
        className={cn(
          "flex flex-col gap-0 overflow-hidden bg-warm-white p-0",
          isMobile
            ? "inset-x-0 bottom-0 top-auto max-h-[90dvh] w-full max-w-none rounded-t-3xl border-0 pb-[env(safe-area-inset-bottom,0px)] shadow-elevated"
            : "h-auto max-h-[min(860px,calc(100dvh-48px))] w-[min(640px,calc(100vw-40px))] max-w-[640px]"
        )}
      >
        {closeButton}
        {body}
      </DialogContent>
    </Dialog>
  );
}
