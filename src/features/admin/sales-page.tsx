"use client";

import { useCallback, useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { SalesAdmin } from "@/features/admin/sales-admin";
import { BundlesAdmin } from "@/features/admin/bundles-admin";
import { OfferGuide } from "@/features/admin/offers-hub/offer-guide";
import { SitePreview } from "@/features/admin/offers-hub/site-preview";
import { OfferCategories } from "@/features/admin/offers-hub/offer-categories";
import { RecommendedOffers } from "@/features/admin/offers-hub/recommended-offers";
import { ADMIN_ONLY_TABS, OFFERS_HUB_TABS, tabFromSearch, type OffersHubTab } from "@/features/admin/offers-hub/tabs";
import { useIsSystemAdmin } from "@/features/admin/use-is-system-admin";
import { cn } from "@/lib/utils";
import { AdminPageHeader } from "@/features/admin/components/admin-page-header";

const TAB_LABEL: Record<OffersHubTab, string> = {
  site: "admin.offersHub.tab.site",
  sales: "admin.offersHub.tab.sales",
  bundles: "admin.offersHub.tab.bundles",
  categories: "admin.offersHub.tab.categories",
  recommended: "admin.offersHub.tab.recommended",
};

/**
 * Admin → Offers: one place for everything the site's Offers page shows. Tabs: What's on the site
 * (read only, the same as /offers), Discounts on products, Bundles, Offer categories, Recommended.
 * Open to all staff; discounts, bundles and free delivery change what the customer pays, so only a
 * system admin changes them (the others see those tabs locked). ?tab=… opens a tab (old links too).
 */
export function SalesPage() {
  const t = useT();
  const isSystemAdmin = useIsSystemAdmin();
  const [tab, setTab] = useState<OffersHubTab>("site");
  const [openCategoryId, setOpenCategoryId] = useState<string | null>(null);

  useEffect(() => {
    setTab(tabFromSearch(window.location.search));
  }, []);

  const choose = useCallback((next: OffersHubTab, categoryId?: string) => {
    setTab(next);
    setOpenCategoryId(categoryId ?? null);
    const url = new URL(window.location.href);
    if (next === "site") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
  }, []);
  const clearOpened = useCallback(() => setOpenCategoryId(null), []);

  const locked = ADMIN_ONLY_TABS.has(tab) && !isSystemAdmin;

  return (
    <div className="space-y-4" data-offers-hub>
      <AdminPageHeader title={t("admin.sales.title")} subtitle={t("admin.offersHub.subtitle")} />
      <OfferGuide onOpen={(next) => choose(next)} />

      {/* Tabs: one row that scrolls sideways on a phone. */}
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label={t("admin.sales.title")}>
        {OFFERS_HUB_TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => choose(id)}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold",
              tab === id ? "border-turquoise bg-turquoise text-warm-white" : "border-beige-dark/40 bg-warm-white text-coffee/70 dark:bg-white/5"
            )}
            data-sales-tab={id}
          >
            {ADMIN_ONLY_TABS.has(id) && !isSystemAdmin && <Lock className="h-3.5 w-3.5" aria-hidden />}
            {t(TAB_LABEL[id])}
          </button>
        ))}
      </div>

      {locked ? (
        <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900" data-offers-hub-locked={tab}>
          <Lock className="h-4 w-4" /> {t("admin.sales.adminOnly")}
        </p>
      ) : tab === "site" ? (
        <SitePreview onEdit={choose} />
      ) : tab === "sales" ? (
        <SalesAdmin />
      ) : tab === "bundles" ? (
        <BundlesAdmin />
      ) : tab === "categories" ? (
        <OfferCategories isSystemAdmin={isSystemAdmin} openCategoryId={openCategoryId} onOpened={clearOpened} />
      ) : (
        <RecommendedOffers />
      )}
    </div>
  );
}
