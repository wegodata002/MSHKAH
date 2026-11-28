"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import type { OffersHubTab } from "@/features/admin/offers-hub/tabs";

/** Remembered on this device once closed. */
export const OFFER_GUIDE_KEY = "mishkat-admin-offer-guide-closed";

/** "Which offer should I pick?": a short guide at the top of Admin → Offers (can be closed). */
export function OfferGuide({ onOpen }: { onOpen: (tab: OffersHubTab) => void }) {
  const t = useT();
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    try {
      setClosed(window.localStorage.getItem(OFFER_GUIDE_KEY) === "1");
    } catch {
      setClosed(false);
    }
  }, []);
  if (closed) return null;
  const close = () => {
    setClosed(true);
    try {
      window.localStorage.setItem(OFFER_GUIDE_KEY, "1");
    } catch {
      /* private mode: closed for this visit */
    }
  };
  const rows: Array<{ icon: string; text: string; tab: OffersHubTab; target: string }> = [
    { icon: "🏷️", text: t("admin.offersHub.guide.discount"), tab: "sales", target: t("admin.offersHub.tab.sales") },
    { icon: "🎁", text: t("admin.offersHub.guide.bundle"), tab: "bundles", target: t("admin.offersHub.tab.bundles") },
    { icon: "📦", text: t("admin.offersHub.guide.deal"), tab: "categories", target: t("admin.offersHub.tab.categories") },
  ];
  return (
    <section className="relative rounded-2xl border border-turquoise/25 bg-turquoise/5 p-4 pe-12" data-offer-guide>
      <h2 className="text-sm font-bold text-dark-brown dark:text-warm-white">{t("admin.offersHub.guide.title")}</h2>
      <ul className="mt-2 grid gap-1.5 md:grid-cols-3">
        {rows.map((row) => (
          <li key={row.tab}>
            <button type="button" onClick={() => onOpen(row.tab)} className="flex w-full items-start gap-2 rounded-xl px-2 py-1.5 text-start text-sm hover:bg-turquoise/10" data-offer-guide-go={row.tab}>
              <span aria-hidden>{row.icon}</span>
              <span>
                {row.text} <span className="font-semibold text-turquoise">← {row.target}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={close} aria-label={t("admin.offersHub.guide.close")} className="absolute end-2 top-2 flex h-9 w-9 items-center justify-center rounded-lg text-coffee/60 hover:bg-beige/40" data-offer-guide-close>
        <X className="h-4 w-4" />
      </button>
    </section>
  );
}
