"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Package } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { subscribeToAssistantConfig } from "@/services/assistantService";
import { useOffersPage } from "@/features/offers/use-offers-page";
import { ProductImage } from "@/components/catalog/product-image";
import { PictureFill } from "@/components/catalog/picture-fill";
import { FreeDeliveryTag, ProductFreeDeliveryTag, SaleBadge, SalePrice } from "@/features/sales/sale-price-view";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { bundleName } from "@/lib/bundles/bundle";
import { OFFERS_HREF } from "@/lib/customer-nav";
import { formatPrice } from "@/lib/utils";
import type { OfferEntry } from "@/lib/catalog/offers";
import type { OffersHubTab } from "@/features/admin/offers-hub/tabs";
import type { Product } from "@/types";

/**
 * Admin → Offers → What's on the site (read only): exactly what /offers shows, in the same order and
 * worked out by the same hook and function (useOffersPage → offersPageSections): bundles → on sale
 * now → marked categories → recommended. Each part: its products, 🚚 when it gives free delivery,
 * and a link to where it is edited.
 */
export function SitePreview({ onEdit }: { onEdit: (tab: OffersHubTab, categoryId?: string) => void }) {
  const t = useT();
  const { locale } = useLocale();
  // The recommended products as saved (live), the same list the site reads.
  const [offers, setOffers] = useState<OfferEntry[] | null>(null);
  useEffect(
    () =>
      subscribeToAssistantConfig(
        (config) => setOffers([...new Set(config.featuredProductIds)].map((productId) => ({ productId }))),
        () => setOffers([])
      ),
    []
  );
  const { ready, parts, bundles } = useOffersPage(offers);

  const sections = useMemo(
    () =>
      parts.map((part) =>
        part.key === "category"
          ? { key: `category-${part.category.id}`, title: getLocalizedName(part.category, locale), edit: () => onEdit("categories", part.category.id), products: part.products, free: part.category.freeDelivery ? (part.category.freeDeliveryMin ?? 0) : null, kind: "category" }
          : part.key === "onSale"
            ? { key: "onSale", title: t("offers.onSale"), edit: () => onEdit("sales"), products: part.products, free: null, kind: "onSale" }
            : { key: "recommended", title: t("offers.recommended"), edit: () => onEdit("recommended"), products: part.products, free: null, kind: "recommended" }
      ),
    [parts, locale, t, onEdit]
  );

  if (!ready) return <p className="text-sm text-coffee/60">{t("admin.offersHub.loading")}</p>;

  return (
    <div className="space-y-5" data-site-preview>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-coffee/65">{t("admin.offersHub.siteHint")}</p>
        <a href={OFFERS_HREF} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-turquoise hover:underline" data-site-preview-open>
          {t("admin.offersHub.openOnSite")} <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      {bundles.length === 0 && sections.length === 0 && (
        <p className="rounded-2xl bg-beige/30 px-4 py-4 text-sm text-coffee/75" data-site-preview-empty>
          {t("admin.offersHub.siteEmpty").replace("{text}", t("offers.none"))}
        </p>
      )}

      {bundles.length > 0 && (
        <section data-site-preview-part="bundles">
          <PartHeader title={`🎁 ${t("bundles.title")}`} count={bundles.length} onEdit={() => onEdit("bundles")} editLabel={t("admin.offersHub.edit")} />
          <div className="flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-3 md:overflow-visible xl:grid-cols-4">
            {bundles.map(({ bundle, range }) => (
              <div key={bundle.id} className="flex w-60 shrink-0 gap-2 rounded-xl border border-beige-dark/15 bg-warm-white p-2 md:w-auto dark:bg-white/5" data-site-preview-bundle={bundle.id}>
                <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-beige/40">
                  {bundle.imageUrl ? <PictureFill src={bundle.imageUrl} alt="" full={bundle.showFullImage} sizes="56px" /> : <Package className="m-4 h-6 w-6 text-coffee/30" />}
                </span>
                <span className="min-w-0 flex-1 space-y-0.5 text-sm">
                  <span className="block truncate font-semibold">{bundleName(bundle, locale)}</span>
                  <span className="block text-xs" dir="ltr">
                    <b className="text-turquoise">{formatPrice(bundle.price)}</b> <s className="text-coffee/45">{formatPrice(range.min)}</s>
                  </span>
                  {bundle.freeDelivery && <FreeDeliveryTag min={bundle.freeDeliveryMin} className="px-1.5 text-[10px] md:text-[10px]" />}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {sections.map((section) => (
        <section key={section.key} data-site-preview-part={section.kind}>
          <PartHeader
            title={section.title}
            count={section.products.length}
            onEdit={section.edit}
            editLabel={t("admin.offersHub.edit")}
            free={section.free}
          />
          <div className="flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-3 md:overflow-visible xl:grid-cols-4">
            {section.products.map((product) => (
              <MiniProduct key={product.id} product={product} name={getLocalizedName(product, locale)} unavailable={t("admin.status.unavailable")} />
            ))}
          </div>
        </section>
      ))}

      <p className="text-xs text-coffee/50">{t("admin.offersHub.siteDelay")}</p>
    </div>
  );
}

function PartHeader({ title, count, onEdit, editLabel, free }: { title: string; count: number; onEdit: () => void; editLabel: string; free?: number | null }) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 border-b border-beige-dark/15 pb-1.5">
      <h3 className="font-semibold text-dark-brown dark:text-warm-white">{title}</h3>
      <span className="text-xs text-coffee/50">· {count}</span>
      {free !== null && free !== undefined && <FreeDeliveryTag min={free} className="px-1.5 text-[10px] md:text-[10px]" />}
      <button type="button" onClick={onEdit} className="ms-auto text-sm font-semibold text-turquoise hover:underline" data-site-preview-edit>
        {editLabel} ←
      </button>
    </div>
  );
}

function MiniProduct({ product, name, unavailable }: { product: Product; name: string; unavailable: string }) {
  return (
    <div className="flex w-56 shrink-0 gap-2 rounded-xl border border-beige-dark/15 bg-warm-white p-2 md:w-auto dark:bg-white/5" data-site-preview-product={product.id}>
      <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-beige/40">
        <ProductImage image={product.image} full={product.showFullImage} categoryId={product.categoryId} alt="" thumbnail />
      </span>
      <span className="min-w-0 flex-1 space-y-0.5 text-sm">
        <span className="block truncate font-medium">{name}</span>
        <SalePrice product={product} size="sm" className="text-xs font-bold text-turquoise" />
        <span className="flex flex-wrap gap-1">
          <SaleBadge product={product} className="px-1.5 text-[10px] md:text-[10px]" />
          <ProductFreeDeliveryTag product={product} className="px-1.5 text-[10px] md:text-[10px]" />
          {!product.available && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-900">{unavailable}</span>}
        </span>
      </span>
    </div>
  );
}
