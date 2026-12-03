"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Coffee, Gift } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { hasClubHint } from "@/lib/loyalty/club-hint";
import { cartCoffee, cartCoffeeLines, chooseGift, type CartCoffee } from "@/lib/loyalty/coffee-cart";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { cn, displayPrice } from "@/lib/utils";
import type { Product } from "@/types";
import type { Bundle } from "@/lib/bundles/bundle";

/**
 * Checkout / staff screen: the coffee card (club member, while "cups from orders" is on). Shows what the
 * order does to the card and, when a cup is free, which one — the cheapest hot drink unless the member
 * taps another. The server works it all out again.
 */

export type CoffeeCard = { cups: number; size: number; categoryIds: string[] };

type CartLike = {
  items: ReadonlyArray<{ product: Product; quantity: number; unitPrice: number }>;
  bundles: ReadonlyArray<{
    quantity: number;
    bundle?: Bundle;
    picks: ReadonlyArray<{ slotId: string; product: Product; selections: ReadonlyArray<{ priceDelta: number; quantity: number }> }>;
  }>;
};

export type CoffeeAtCheckoutState = {
  card: CoffeeCard | null;
  /** The order's coffee card (null: no card, or no hot drinks). */
  coffee: CartCoffee | null;
  /** The free cups' value (₪). */
  discount: number;
  /** The part of `discount` a coupon could have taken off (bundles without coupons left out). */
  couponPart: number;
  /** Sent with the order (the free cups chosen; empty = the cheapest). */
  requestKeys: string[];
  choose: (key: string) => void;
  /** The order was refused because the card changed: read it again. */
  reload: () => void;
};

/** The card of the member logged in here (checkout), from /api/club/coffee. */
export function useClubCoffeeCard(allowed: boolean): { card: CoffeeCard | null; reload: () => void } {
  const [card, setCard] = useState<CoffeeCard | null>(null);
  const load = useCallback(() => {
    if (!hasClubHint()) {
      setCard(null);
      return;
    }
    void fetch("/api/club/coffee", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ({ ready?: boolean } & Partial<CoffeeCard>) | null) =>
        setCard(data?.ready && Array.isArray(data.categoryIds) ? { cups: Number(data.cups) || 0, size: Number(data.size) || 5, categoryIds: data.categoryIds } : null)
      )
      .catch(() => setCard(null));
  }, []);
  useEffect(load, [load]);
  return { card: allowed ? card : null, reload: load };
}

export function useCoffeeAtCheckout(cart: CartLike, card: CoffeeCard | null, reload: () => void = () => undefined): CoffeeAtCheckoutState {
  const [prefer, setPrefer] = useState<string[]>([]);
  const lines = useMemo(
    () => (card ? cartCoffeeLines({ items: cart.items, bundles: cart.bundles, categoryIds: card.categoryIds, now: Date.now() }) : []),
    [card, cart.items, cart.bundles]
  );
  const coffee = card ? cartCoffee(lines, card, prefer) : null;
  const free = coffee?.plan.free ?? 0;
  const couponPart = useMemo(() => {
    if (!coffee) return 0;
    const value = new Map(coffee.lines.map((l) => [l.key, l.value]));
    const sum = coffee.giftKeys.reduce((s, key) => {
      const bundleIndex = key.startsWith("b:") ? Number(key.split(":")[1]) : -1;
      const couponable = bundleIndex < 0 || cart.bundles[bundleIndex]?.bundle?.couponsAllowed === true;
      return s + (couponable ? value.get(key) ?? 0 : 0);
    }, 0);
    return Math.round(sum * 100) / 100;
  }, [coffee, cart.bundles]);
  return {
    card,
    coffee,
    discount: free > 0 && coffee ? coffee.discount : 0,
    couponPart: free > 0 ? couponPart : 0,
    requestKeys: free > 0 && coffee ? coffee.giftKeys : [],
    choose: (key) => setPrefer(chooseGift(coffee?.giftKeys ?? [], key, free)),
    reload: () => {
      setPrefer([]);
      reload();
    },
  };
}

/** "· הפוך, אמריקנו" — the free cups' names (for the summary line). */
export function CoffeeGiftNames({ state, className }: { state: CoffeeAtCheckoutState; className?: string }) {
  const { locale } = useLocale();
  if (!state.coffee || state.requestKeys.length === 0) return null;
  const byKey = new Map(state.coffee.lines.map((l) => [l.key, l]));
  const names = [...new Set(state.requestKeys.map((k) => byKey.get(k)).filter(Boolean).map((l) => getLocalizedName(l!.product as Product, locale)))];
  return <span className={className}>· {names.join(", ")}</span>;
}

export function CoffeeAtCheckout({ state, className }: { state: CoffeeAtCheckoutState; className?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const { coffee, card } = state;
  if (!card || !coffee) return null;
  const { plan } = coffee;
  const chosen = new Map<string, number>();
  for (const key of coffee.giftKeys) chosen.set(key, (chosen.get(key) ?? 0) + 1);
  // A choice is shown only when there is something to choose between.
  const canChoose = plan.free > 0 && (coffee.lines.length > 1 || plan.free < plan.hotUnits);
  const toGift = Math.max(0, plan.size - plan.cupsAfter);

  return (
    <section className={cn("rounded-2xl border border-[#E9C46A]/60 bg-[#E9C46A]/10 p-3 text-sm", className)} data-coffee-checkout>
      <p className="flex items-center gap-1.5 font-semibold text-dark-brown">
        <Coffee className="h-4 w-4 text-turquoise" strokeWidth={1.75} />
        {t("coffeeOrder.title")}
      </p>
      {plan.free > 0 ? (
        <p className="mt-1 flex items-center gap-1.5 font-semibold text-emerald-700" data-coffee-free={plan.free}>
          <Gift className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          {plan.free === 1 ? t("coffeeOrder.freeOne") : t("coffeeOrder.freeMany").replace("{n}", String(plan.free))}
          <span dir="ltr" className="ms-auto">{displayPrice(-state.discount)}</span>
        </p>
      ) : null}
      {canChoose ? (
        <div className="mt-2" data-coffee-choose>
          <p className="text-xs text-coffee/65">{plan.free === 1 ? t("coffeeOrder.chooseOne") : t("coffeeOrder.chooseMany")}</p>
          <ul className="mt-1.5 space-y-1.5">
            {coffee.lines.map((line) => {
              const count = chosen.get(line.key) ?? 0;
              return (
                <li key={line.key}>
                  <button
                    type="button"
                    onClick={() => state.choose(line.key)}
                    aria-pressed={count > 0}
                    className={cn(
                      "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start",
                      count > 0 ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-beige-dark/40 bg-warm-white text-dark-brown"
                    )}
                    data-coffee-option={line.key}
                    data-chosen={count > 0 ? "yes" : "no"}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {count > 0 ? <Gift className="h-4 w-4 shrink-0" strokeWidth={1.75} /> : <Coffee className="h-4 w-4 shrink-0 opacity-60" strokeWidth={1.75} />}
                      <span className="truncate">{getLocalizedName(line.product as Product, locale)}</span>
                      {count > 1 ? <span className="text-xs font-bold">×{count}</span> : null}
                    </span>
                    <span dir="ltr" className="shrink-0 tabular-nums">{displayPrice(line.value)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      <p className="mt-2 text-xs text-coffee/70" data-coffee-after={plan.cupsAfter}>
        {[
          plan.paid === 0 ? "" : plan.paid === 1 ? t("coffeeOrder.addsOne") : t("coffeeOrder.addsMany").replace("{n}", String(plan.paid)),
          plan.cupsAfter >= plan.size
            ? t("coffeeOrder.nextFree")
            : t("coffeeOrder.after").replace("{cups}", String(plan.cupsAfter)).replace("{size}", String(plan.size)).replace("{left}", String(toGift)),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="mt-0.5 text-[11px] text-coffee/50">{t("coffeeOrder.whenPaid")}</p>
    </section>
  );
}
