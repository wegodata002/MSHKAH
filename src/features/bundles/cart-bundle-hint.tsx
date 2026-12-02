"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Package, X } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { useCart } from "@/features/cart/cart-context";
import { useSaleClock } from "@/features/sales/sale-price-view";
import { useCategories } from "@/hooks/useProducts";
import { BundleSheet, type BundleInitialPick } from "@/features/bundles/bundle-sheet";
import { bundleName } from "@/lib/bundles/bundle";
import { findBundleHint, type BundleHint, type HintMissing, type HintProduct } from "@/lib/bundles/cart-hint";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { priceNow } from "@/lib/sales/sale-price";
import { cn, displayPrice } from "@/lib/utils";
import type { Product } from "@/types";

/** Closed with ✕: not shown again during this visit (per bundle). */
const DISMISS_KEY = "mishkat-bundle-hint-dismissed";

function readDismissed(): Set<string> {
  try {
    const raw = sessionStorage.getItem(DISMISS_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

const orderable = (p: Product) => p.available !== false && p.active !== false && !p.hidden;

/** "a croissant", "2 × croissant", "an item of your choice", "an item from Pastries". */
function MissingPart({ part, products }: { part: HintMissing; products: ReadonlyMap<string, Product> }) {
  const t = useT();
  const { locale } = useLocale();
  const { slot, count } = part;
  const single = part.optionIds.length === 1 ? products.get(part.optionIds[0]!) : undefined;
  if (slot.kind === "fixed" || single) {
    const p = products.get(slot.kind === "fixed" ? slot.productId : single!.id);
    const name = p ? getLocalizedName(p, locale).trim() : "";
    return <>{count > 1 ? `${count} × ${name}` : name}</>;
  }
  if (slot.kind === "category") return <CategoryPart categoryId={slot.categoryId} count={count} />;
  return <>{count > 1 ? t("bundles.hint.someOf").replace("{n}", String(count)) : t("bundles.hint.oneOf")}</>;
}

/** Only mounted for a category part: the categories are read only then. */
function CategoryPart({ categoryId, count }: { categoryId: string; count: number }) {
  const t = useT();
  const { locale } = useLocale();
  const { categories } = useCategories();
  const category = categories.find((c) => c.id === categoryId);
  if (!category) return <>{count > 1 ? t("bundles.hint.someOf").replace("{n}", String(count)) : t("bundles.hint.oneOf")}</>;
  const name = getLocalizedName(category, locale);
  return <>{(count > 1 ? t("bundles.hint.someFrom").replace("{n}", String(count)) : t("bundles.hint.oneFrom")).replace("{category}", name)}</>;
}

/**
 * The cart's bundle hint: products in the cart fill part of a bundle on now (up to 2 missing, and
 * only when it saves money) → "Add a croissant and get “Morning bundle” for ₪30". The button opens
 * the bundle chooser with the cart's products already chosen (with their add-ons); adding it puts
 * the bundle in the cart in their place. One hint at a time; ✕ hides it for this visit.
 */
export function CartBundleHint({ className, compact }: { className?: string; compact?: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const { items, activeBundles, liveProducts } = useCart();
  const clock = useSaleClock();
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [open, setOpen] = useState<BundleHint | null>(null);
  useEffect(() => setDismissed(readDismissed()), []);

  const hint = useMemo(() => {
    if (liveProducts.size === 0 || activeBundles.length === 0 || items.length === 0) return null;
    const now = clock || Date.now();
    const catalog = new Map<string, HintProduct>();
    liveProducts.forEach((p) => catalog.set(p.id, { id: p.id, categoryId: p.categoryId, priceNow: priceNow(p, now).price, orderable: orderable(p) }));
    const lines = items.map((i) => ({ lineId: i.lineId, productId: i.product.id, quantity: i.quantity, selections: i.selections, notes: i.notes }));
    return findBundleHint(activeBundles, lines, catalog, dismissed);
  }, [items, activeBundles, liveProducts, clock, dismissed]);

  const productList = useMemo(() => [...liveProducts.values()], [liveProducts]);
  const initialPicks: BundleInitialPick[] = useMemo(
    () => (open ? open.matched.map((m) => ({ slotId: m.slotId, productId: m.productId, selections: m.selections, notes: m.notes, sourceLineId: m.lineId })) : []),
    [open]
  );

  const dismiss = (id: string) => {
    const next = new Set(dismissed).add(id);
    setDismissed(next);
    try {
      sessionStorage.setItem(DISMISS_KEY, JSON.stringify([...next]));
    } catch {
      /* private mode: hidden until the page reloads */
    }
  };

  const sheet = (
    <BundleSheet bundle={open?.bundle ?? null} products={productList} open={!!open} onOpenChange={(o) => !o && setOpen(null)} initialPicks={initialPicks} />
  );
  if (!hint) return sheet;

  const name = bundleName(hint.bundle, locale);
  const switchOnly = hint.missingUnits === 0;
  return (
    <>
      <div
        className={cn(
          "relative flex items-start gap-3 rounded-2xl border border-[#9A2B1A]/20 bg-[#9A2B1A]/[0.06] p-3 text-start dark:border-[#FF8A73]/25 dark:bg-[#FF8A73]/10",
          className
        )}
        data-cart-bundle-hint={hint.bundle.id}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#9A2B1A]/10 text-[#9A2B1A] dark:bg-[#FF8A73]/15 dark:text-[#FF8A73]">
          <Package className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1 pe-8">
          <p className={cn("font-medium leading-snug text-dark-brown", compact ? "text-xs" : "text-sm")} data-cart-bundle-hint-text>
            {switchOnly ? (
              <HintText template={t("bundles.hint.switch")} name={name} price={displayPrice(hint.price)} />
            ) : (
              <HintText template={t("bundles.hint.add")} name={name} price={displayPrice(hint.price)}>
                {hint.missing.map((part, k) => (
                  <span key={part.slot.id} className="font-bold">
                    {k > 0 && " + "}
                    <MissingPart part={part} products={liveProducts} />
                  </span>
                ))}
              </HintText>
            )}
          </p>
          <p className="mt-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400" data-cart-bundle-hint-save>
            {t(hint.exactSave ? "bundles.save" : "bundles.saveAtLeast").replace("{amount}", displayPrice(hint.save))}
          </p>
          <button
            type="button"
            onClick={() => setOpen(hint)}
            className="mt-2 inline-flex min-h-10 items-center justify-center rounded-xl bg-turquoise px-4 text-sm font-semibold text-ivory hover:bg-turquoise/90"
            data-cart-bundle-hint-open
          >
            {t(switchOnly ? "bundles.hint.switchButton" : "bundles.hint.addButton")}
          </button>
        </div>
        <button
          type="button"
          onClick={() => dismiss(hint.bundle.id)}
          className="absolute end-1.5 top-1.5 inline-flex h-9 w-9 items-center justify-center rounded-full text-coffee/50 hover:bg-beige/50"
          aria-label={t("bundles.hint.dismiss")}
          data-cart-bundle-hint-dismiss
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {sheet}
    </>
  );
}

/**
 * The sentence with "{items}" as rich content (the missing products) and the bundle name in bold
 * (no quote marks: they turn around in Hebrew and Arabic).
 */
function HintText({ template, name, price, children }: { template: string; name: string; price: string; children?: ReactNode }) {
  return (
    <>
      {template
        .replace("{price}", price)
        .split(/(\{items\}|\{name\})/)
        .map((part, i) =>
          part === "{items}" ? <span key={i}>{children}</span> : part === "{name}" ? <strong key={i} className="font-bold" data-cart-bundle-hint-name>{name}</strong> : part
        )}
    </>
  );
}
