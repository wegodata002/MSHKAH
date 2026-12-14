"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Package, Search, X } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { SaleBadge, SalePrice } from "@/features/sales/sale-price-view";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { catalogSearchMatcher, isPublicMenuProduct, plainMenuSections } from "@/lib/menu/category-tree";
import { bundleName, type Bundle } from "@/lib/bundles/bundle";
import { cn, formatPrice } from "@/lib/utils";
import type { Category, Product } from "@/types";

/** The chip / section id of the bundles (never a category id: categories have their own ids). */
export const STAFF_BUNDLES_ID = "__bundles";
/** While a tapped chip scrolls the page, the scroll does not move the highlight. */
const SPY_LOCK_MS = 1200;
const sectionDomId = (id: string) => `staff-menu-${id}`;

/**
 * The menu on the staff screen's new order: the SAME menu as the site (plainMenuSections: the admin's
 * categories and order, subcategories inside, hidden categories / products and test items left out),
 * as small cards without pictures. A sticky row of categories (Bundles first) jumps to each section and
 * follows the scroll; on a tablet every category shows (wrapped), on a phone the row scrolls sideways.
 */
export function StaffMenu({
  products,
  categories,
  bundles,
  loading,
  onPick,
  onPickBundle,
}: {
  products: Product[];
  categories: Category[];
  /** The bundles that can be ordered now (same rule as the site). */
  bundles: readonly Bundle[];
  loading: boolean;
  onPick: (product: Product) => void;
  onPickBundle: (bundle: Bundle) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const spyLockUntil = useRef(0);

  const searching = query.trim() !== "";
  const sections = useMemo(() => plainMenuSections(products, categories, locale, query), [products, categories, locale, query]);
  // Nothing matched exactly, so these are close matches (a small typo forgiven), as on the site.
  const closeMatches = useMemo(
    () => searching && catalogSearchMatcher(products.filter(isPublicMenuProduct), query).fuzzy,
    [products, query, searching]
  );
  const showBundles = !searching && bundles.length > 0;
  const chips = useMemo(
    () => [
      ...(showBundles ? [{ id: STAFF_BUNDLES_ID, label: t("bundles.title") }] : []),
      ...sections.map((s) => ({ id: s.category.id, label: getLocalizedName(s.category, locale).trim() })),
    ],
    [showBundles, sections, locale, t]
  );

  /** Height of the sticky search + categories bar (the page scrolls under it). */
  const barHeight = useCallback(() => barRef.current?.offsetHeight ?? 0, []);

  const jumpTo = useCallback(
    (id: string) => {
      const el = document.getElementById(sectionDomId(id));
      if (!el) return;
      setActiveId(id);
      spyLockUntil.current = Date.now() + SPY_LOCK_MS;
      const y = el.getBoundingClientRect().top + window.scrollY - barHeight() - 8;
      window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    },
    [barHeight]
  );

  // A new search starts at the top of the menu (the results are not left above the screen).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const top = root.getBoundingClientRect().top + window.scrollY;
    if (window.scrollY > top) window.scrollTo({ top, behavior: "auto" });
  }, [query]);

  // The highlighted chip = the last section whose top has passed under the sticky bar.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      if (Date.now() < spyLockUntil.current) return;
      const offset = barHeight() + 16;
      const els = chips.map((c) => document.getElementById(sectionDomId(c.id))).filter((el): el is HTMLElement => el !== null);
      if (els.length === 0) return setActiveId(null);
      let current = els[0]!.dataset.sectionId ?? null;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) current = els[els.length - 1]!.dataset.sectionId ?? current;
      else
        for (const el of els) {
          if (el.getBoundingClientRect().top - offset <= 0) current = el.dataset.sectionId ?? current;
          else break;
        }
      setActiveId((prev) => (prev === current ? prev : current));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onScrollEnd = () => {
      spyLockUntil.current = 0;
      onScroll();
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("scrollend", onScrollEnd);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scrollend", onScrollEnd);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [chips, barHeight]);

  // Phone: keep the highlighted chip in view inside the row (only the row scrolls, never the page).
  useEffect(() => {
    const row = chipsRef.current;
    if (!row || !activeId || row.scrollWidth <= row.clientWidth) return;
    const chip = row.querySelector<HTMLElement>(`[data-menu-category="${CSS.escape(activeId)}"]`);
    if (!chip) return;
    const c = chip.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const delta = c.left + c.width / 2 - (r.left + r.width / 2);
    if (Math.abs(delta) > 1) row.scrollBy({ left: delta, behavior: "smooth" });
  }, [activeId]);

  const card = (p: Product) => (
    <li key={p.id}>
      <button
        type="button"
        disabled={!p.available}
        onClick={() => onPick(p)}
        className="flex h-full min-h-[4.5rem] w-full touch-manipulation flex-col items-start justify-between rounded-2xl bg-warm-white p-3 text-start shadow-soft active:scale-[0.98] disabled:opacity-45 md:min-h-[5rem]"
        data-menu-product={p.id}
        data-available={p.available ? "yes" : "no"}
      >
        <span className="line-clamp-2 text-sm font-semibold text-dark-brown md:text-base">{getLocalizedName(p, locale)}</span>
        {p.available ? (
          <span className="mt-1 flex flex-wrap items-center gap-1">
            <SalePrice product={p} size="sm" className="text-xs font-normal text-coffee/60" />
            <SaleBadge product={p} className="px-1.5 text-[10px] md:text-[10px]" />
          </span>
        ) : (
          <span className="mt-1 text-xs text-coffee/60">{t("waiter.newOrder.unavailable")}</span>
        )}
      </button>
    </li>
  );
  const grid = "grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4";

  return (
    <div ref={rootRef} data-staff-menu>
      <div ref={barRef} className="sticky top-0 z-20 -mx-1 bg-cream/95 px-1 pb-2 pt-1 backdrop-blur" data-menu-bar>
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-coffee/40" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("waiter.newOrder.search")}
            aria-label={t("waiter.newOrder.search")}
            className="h-11 w-full rounded-xl border border-beige-dark/40 bg-warm-white ps-9 pe-11 text-base text-dark-brown placeholder:text-coffee/40"
            data-menu-search
          />
          {searching && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("waiter.newOrder.clearSearch")}
              className="absolute end-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-coffee/60 hover:bg-beige/50"
              data-menu-search-clear
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {chips.length > 0 && (
          <nav aria-label={t("waiter.newOrder.categories")} className="mt-2">
            <div
              ref={chipsRef}
              className="hide-scrollbar flex gap-2 overflow-x-auto overscroll-x-contain md:flex-wrap md:overflow-visible"
              data-menu-categories
            >
              {chips.map((c) => {
                const active = c.id === activeId;
                const bundlesChip = c.id === STAFF_BUNDLES_ID;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => jumpTo(c.id)}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "inline-flex h-10 shrink-0 touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-semibold md:h-11",
                      active ? "border-turquoise bg-turquoise text-ivory" : "border-beige-dark/40 bg-warm-white text-coffee/80"
                    )}
                    data-menu-category={c.id}
                  >
                    {bundlesChip && <Package className="h-4 w-4" aria-hidden />}
                    {c.label}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-7 w-7 animate-spin text-turquoise" />
        </div>
      ) : (
        <>
          {closeMatches && (
            <p className="mb-2 text-start text-sm text-coffee/70" role="status" data-menu-close-matches>
              {t("catalog.searchClose").replace("{query}", query.trim())}
            </p>
          )}
          {searching && sections.length === 0 && (
            <p className="py-10 text-center text-sm text-coffee/60" data-menu-empty>
              {t("waiter.newOrder.noResults")}
            </p>
          )}

          {showBundles && (
            <section id={sectionDomId(STAFF_BUNDLES_ID)} data-section-id={STAFF_BUNDLES_ID} className="mb-5" data-menu-bundles>
              <h3 className="mb-2 flex items-center gap-1.5 text-start font-display text-lg font-bold text-dark-brown">
                <Package className="h-5 w-5 text-[#9A2B1A]" aria-hidden />
                {t("bundles.title")}
              </h3>
              <ul className={grid}>
                {bundles.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => onPickBundle(b)}
                      className="flex h-full min-h-[4.5rem] w-full touch-manipulation flex-col items-start justify-between rounded-2xl bg-[#FBE7E3] p-3 text-start shadow-soft active:scale-[0.98] md:min-h-[5rem]"
                      data-menu-bundle={b.id}
                    >
                      <span className="flex items-center gap-1.5 text-sm font-semibold text-[#7A2214] md:text-base">
                        <Package className="h-4 w-4 shrink-0" />
                        {bundleName(b, locale)}
                      </span>
                      <span className="mt-1 text-xs font-bold text-[#9A2B1A]">{formatPrice(b.price)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div data-menu-products>
            {sections.map((s) => (
              <section key={s.category.id} id={sectionDomId(s.category.id)} data-section-id={s.category.id} className="mb-5" data-menu-section={s.category.id}>
                <h3 className="mb-2 text-start font-display text-lg font-bold text-dark-brown">{getLocalizedName(s.category, locale).trim()}</h3>
                {s.groups.map((g) => (
                  <div key={g.subcategory?.id ?? "direct"} className="mb-3" data-menu-group={g.subcategory?.id ?? "direct"}>
                    {g.subcategory && (
                      <h4 className="mb-1.5 text-start text-sm font-semibold text-coffee/70">{getLocalizedName(g.subcategory, locale).trim()}</h4>
                    )}
                    <ul className={grid}>{g.products.map(card)}</ul>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
