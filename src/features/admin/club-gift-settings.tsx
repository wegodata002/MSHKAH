"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Coffee, Gift, Loader2, Plus, Sparkles } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { useAdminPath } from "@/hooks/useAdminPath";
import { AdminCard } from "@/features/admin/components/admin-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ADMIN_TRANSLATIONS } from "@/data/admin-translations";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { couponDisplayName, couponStatus, type StoreCoupon } from "@/lib/coupons/store-coupons";
import { welcomeGiftLine } from "@/lib/email/loyalty-templates";
import { giftLabel, GIFT_LIMITS, readWelcomeGift, welcomeGiftError } from "@/lib/loyalty/gift";
import { COFFEE_CUPS_LIMITS } from "@/lib/loyalty/coffee";
import type { LoyaltySettings } from "@/lib/loyalty/types";
import { cn, displayPrice } from "@/lib/utils";
import { useCategories } from "@/hooks/useProducts";
import { getLocalizedName } from "@/lib/i18n/localized-content";

type Lang = "he" | "ar" | "en";
const LANGS: Array<{ id: Lang; label: string; dir: "rtl" | "ltr" }> = [
  { id: "he", label: "עברית", dir: "rtl" },
  { id: "ar", label: "العربية", dir: "rtl" },
  { id: "en", label: "English", dir: "ltr" },
];

/** A text in a given language (the preview shows all three, whatever the admin's own language). */
const tIn = (lang: Lang, key: string) => ADMIN_TRANSLATIONS[lang]?.[key] ?? ADMIN_TRANSLATIONS.he[key] ?? key;

/**
 * Club settings → "Welcome gift": % or ₪, value, days valid, optional minimum order, with a live
 * preview of what a new member sees (member card and email) in Hebrew, Arabic and English. New
 * members only: codes already sent keep their terms.
 */
export function WelcomeGiftCard({ draft, patch }: { draft: LoyaltySettings; patch: (update: Partial<LoyaltySettings>) => void }) {
  const t = useT();
  const [lang, setLang] = useState<Lang>("he");
  const error = welcomeGiftError({ type: draft.welcomeGiftType, value: draft.welcomeGiftValue, days: draft.welcomeGiftDays, minOrder: draft.welcomeGiftMinOrder });
  // The preview shows what will be saved (an invalid value shows the default, as the server would).
  const gift = readWelcomeGift(draft);
  const limits = GIFT_LIMITS[draft.welcomeGiftType];
  const dir = LANGS.find((l) => l.id === lang)!.dir;
  const label = giftLabel(gift, displayPrice);
  return (
    <AdminCard title={t("admin.club.gift.title")}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" data-welcome-gift>
        <div className="space-y-4">
          <fieldset>
            <legend className="text-sm font-medium">{t("admin.club.gift.type")}</legend>
            <div className="mt-1.5 flex gap-2">
              {(["percent", "fixed"] as const).map((type) => (
                <label key={type} className={cn("flex h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm", draft.welcomeGiftType === type ? "border-turquoise bg-turquoise/10 font-semibold text-turquoise" : "border-beige-dark/40")}>
                  <input
                    type="radio"
                    name="gift-type"
                    checked={draft.welcomeGiftType === type}
                    onChange={() => patch({ welcomeGiftType: type, welcomeGiftValue: type === "percent" ? 10 : 15 })}
                    className="accent-[#007A80]"
                    data-gift-type={type}
                  />
                  {t(type === "percent" ? "admin.club.gift.percent" : "admin.club.gift.fixed")}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="gift-value">{t(draft.welcomeGiftType === "percent" ? "admin.club.gift.valuePercent" : "admin.club.gift.valueFixed")}</Label>
              <Input
                id="gift-value"
                type="number"
                min={limits.min}
                max={limits.max}
                step={draft.welcomeGiftType === "percent" ? 1 : 0.5}
                value={draft.welcomeGiftValue}
                onChange={(e) => patch({ welcomeGiftValue: Number(e.target.value) })}
                dir="ltr"
                className="mt-1"
                data-gift-value
              />
              <p className="mt-1 text-xs text-coffee/55">{t("admin.club.gift.range").replace("{min}", String(limits.min)).replace("{max}", String(limits.max))}</p>
            </div>
            <div>
              <Label htmlFor="gift-days">{t("admin.club.gift.days")}</Label>
              <Input id="gift-days" type="number" min={GIFT_LIMITS.days.min} max={GIFT_LIMITS.days.max} step={1} value={draft.welcomeGiftDays} onChange={(e) => patch({ welcomeGiftDays: Number(e.target.value) })} dir="ltr" className="mt-1" data-gift-days />
              <p className="mt-1 text-xs text-coffee/55">{t("admin.club.gift.range").replace("{min}", String(GIFT_LIMITS.days.min)).replace("{max}", String(GIFT_LIMITS.days.max))}</p>
            </div>
          </div>
          <div>
            <Label htmlFor="gift-min">{t("admin.club.gift.minOrder")}</Label>
            <div className="mt-1 flex items-center gap-1">
              <span className="text-sm text-coffee/60">₪</span>
              <Input id="gift-min" type="number" min={0} max={GIFT_LIMITS.minOrder.max} step={1} value={draft.welcomeGiftMinOrder || ""} onChange={(e) => patch({ welcomeGiftMinOrder: Number(e.target.value || 0) })} dir="ltr" className="w-28" data-gift-min />
              <span className="text-xs text-coffee/55">({t("admin.bundles.optional")})</span>
            </div>
          </div>
          {error && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900" role="alert" data-gift-error={error}>{t(`admin.club.gift.error.${error}`)}</p>}
          <p className="text-xs text-coffee/60">ⓘ {t("admin.club.gift.newOnly")}</p>
          {!draft.welcomeCouponEnabled && <p className="text-xs text-amber-800">{t("admin.club.gift.off")}</p>}
        </div>

        <div className="space-y-2" data-gift-preview>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">{t("admin.club.gift.preview")}</p>
            <div className="flex gap-1" role="tablist">
              {LANGS.map((l) => (
                <button key={l.id} type="button" role="tab" aria-selected={lang === l.id} onClick={() => setLang(l.id)} className={cn("h-8 rounded-full px-3 text-xs", lang === l.id ? "bg-turquoise text-ivory" : "bg-beige/50 text-coffee/70")} data-gift-preview-lang={l.id}>
                  {l.label}
                </button>
              ))}
            </div>
          </div>
          <div dir={dir} className="space-y-3 rounded-2xl bg-cream p-3" lang={lang}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-coffee/50">{tIn(lang, "admin.club.gift.previewCard")}</p>
            <div className="rounded-xl border-2 border-dashed border-turquoise/50 bg-turquoise/5 p-3" data-gift-preview-card>
              <p className="text-sm text-coffee/70">
                <span className="text-base font-extrabold text-dark-brown">🎁 {tIn(lang, "club2.coupon.giftOff").replace("{gift}", label)}</span>
                {` · ${tIn(lang, "club2.coupon.firstPurchase")}`}
                {gift.minOrder > 0 ? ` · ${tIn(lang, "club2.coupon.minOrder").replace("{min}", displayPrice(gift.minOrder))}` : ""}
              </p>
              <p className="mt-1 flex items-center gap-2 text-xs text-coffee/65">
                <span dir="ltr" className="rounded bg-warm-white px-2 py-0.5 font-mono font-bold">MK-XXXX-XXXX</span>
                {tIn(lang, "admin.club.gift.validDays").replace("{days}", String(gift.days))}
              </p>
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-coffee/50">{tIn(lang, "admin.club.gift.previewEmail")}</p>
            <p className="rounded-xl bg-warm-white p-3 text-sm font-semibold text-turquoise" data-gift-preview-email>🎁 {welcomeGiftLine(gift, lang)}</p>
          </div>
        </div>
      </div>
    </AdminCard>
  );
}

/** Club settings → "Coffee card": cups for a free cup (2–20). Cups already collected are kept. */
export function CoffeeCupsCard({ draft, patch }: { draft: LoyaltySettings; patch: (update: Partial<LoyaltySettings>) => void }) {
  const t = useT();
  const n = draft.coffeeCupsForGift;
  const ok = Number.isInteger(n) && n >= COFFEE_CUPS_LIMITS.min && n <= COFFEE_CUPS_LIMITS.max;
  return (
    <AdminCard title={t("admin.club.coffee.title")}>
      <div className="flex flex-wrap items-end gap-4" data-coffee-settings>
        <div>
          <Label htmlFor="coffee-cups">{t("admin.club.coffee.cups")}</Label>
          <Input id="coffee-cups" type="number" min={COFFEE_CUPS_LIMITS.min} max={COFFEE_CUPS_LIMITS.max} step={1} value={n} onChange={(e) => patch({ coffeeCupsForGift: Number(e.target.value) })} dir="ltr" className="mt-1 w-24" data-coffee-cups />
        </div>
        <p className="flex items-center gap-1 pb-2 text-turquoise" aria-hidden>
          {Array.from({ length: ok ? n : 5 }, (_, i) => (
            <Coffee key={i} className="h-4 w-4" />
          ))}
          <span className="px-1">→</span>
          <Gift className="h-4 w-4 text-[#C9A24A]" />
        </p>
      </div>
      <p className="mt-2 text-xs text-coffee/60">
        {ok ? t("admin.club.coffee.rule").replace("{cups}", String(n)).replace("{gift}", String(n + 1)) : t("admin.club.coffee.range").replace("{min}", String(COFFEE_CUPS_LIMITS.min)).replace("{max}", String(COFFEE_CUPS_LIMITS.max))}
      </p>
      <p className="mt-1 text-xs text-coffee/60">ⓘ {t("admin.club.coffee.kept")}</p>
      <CoffeeFromOrders draft={draft} patch={patch} />
    </AdminCard>
  );
}

/**
 * Cups from orders (off by default): every hot drink of a club member's paid order (site or staff
 * screen) is a cup, and the free cup comes off in the same order. The category whose products count
 * (its subcategories too).
 */
function CoffeeFromOrders({ draft, patch }: { draft: LoyaltySettings; patch: (update: Partial<LoyaltySettings>) => void }) {
  const t = useT();
  const { locale } = useLocale();
  const { categories } = useCategories();
  const roots = categories.filter((c) => !c.parentId).sort((a, b) => a.sortOrder - b.sortOrder);
  const known = roots.some((c) => c.id === draft.coffeeCategoryId);
  return (
    <div className="mt-4 space-y-3 border-t border-beige-dark/20 pt-4" data-coffee-auto>
      <label className="flex cursor-pointer items-start gap-2 rounded-2xl border border-beige-dark/30 bg-warm-white p-3 text-sm hover:bg-beige/40">
        <input
          type="checkbox"
          className="mt-1"
          checked={draft.coffeeAutoEnabled}
          disabled={!draft.coffeeCardEnabled}
          onChange={(e) => patch({ coffeeAutoEnabled: e.target.checked })}
          data-coffee-auto-toggle
        />
        <span>
          <span className="font-semibold">{t("admin.club.coffee.auto")}</span>
          <span className="mt-1 block text-xs opacity-80">{t("admin.club.coffee.autoHint").replace("{cups}", String(draft.coffeeCupsForGift))}</span>
        </span>
      </label>
      <div>
        <Label htmlFor="coffee-category">{t("admin.club.coffee.category")}</Label>
        <select
          id="coffee-category"
          className="mt-1 h-10 w-full rounded-xl border border-beige-dark/40 bg-warm-white px-3 text-sm"
          value={draft.coffeeCategoryId}
          onChange={(e) => patch({ coffeeCategoryId: e.target.value })}
          data-coffee-category
        >
          {!known ? <option value={draft.coffeeCategoryId}>{draft.coffeeCategoryId}</option> : null}
          {roots.map((c) => (
            <option key={c.id} value={c.id}>
              {getLocalizedName(c, locale)}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-coffee/60">{t("admin.club.coffee.categoryHint")}</p>
        {!known && roots.length > 0 ? (
          <p className="mt-1 text-xs font-semibold text-amber-800" data-coffee-category-missing>
            {t("admin.club.coffee.categoryMissing")}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Club settings → "Discounts for club members": the coupons for club members on now (Admin →
 * Coupons, audience "club members only") and "New coupon for members", which opens the coupons
 * page with that audience already chosen. No second mechanism: the coupons page is where they live.
 */
export function MemberDiscountsCard() {
  const t = useT();
  const { locale } = useLocale();
  const adminPath = useAdminPath();
  const [items, setItems] = useState<StoreCoupon[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void clientAdminFetch<{ coupons: StoreCoupon[] }>("/api/admin/coupons", { action: "list" }).then((result) => {
      if (!alive) return;
      if (result.ok && result.data) setItems(result.data.coupons.filter((c) => c.audience === "members" && couponStatus(c, new Date()) === "active"));
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <AdminCard title={t("admin.club.memberDiscounts.title")}>
      <p className="mb-3 text-xs text-coffee/60">{t("admin.club.memberDiscounts.hint")}</p>
      {failed ? (
        <p className="text-sm text-red-700">{t("admin.coupons.error.generic")}</p>
      ) : items === null ? (
        <Loader2 className="h-5 w-5 animate-spin text-coffee/40" />
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-beige-dark/40 p-3 text-center text-sm text-coffee/60" data-member-discounts-empty>{t("admin.club.memberDiscounts.empty")}</p>
      ) : (
        <ul className="divide-y divide-beige-dark/15" data-member-discounts>
          {items.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" data-member-discount={c.code}>
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-turquoise" />
                <span className="font-mono font-semibold" dir="ltr">{c.code}</span>
                {couponDisplayName(c.name, locale) ? <span className="text-coffee/65">· {couponDisplayName(c.name, locale)}</span> : null}
              </span>
              <span className="text-xs text-coffee/70">
                {giftLabel(c, displayPrice)}
                {c.minOrder > 0 ? ` · ${t("club2.coupon.minOrder").replace("{min}", displayPrice(c.minOrder))}` : ""}
                {` · ${c.expiresOn ? t("admin.club.memberDiscounts.until").replace("{date}", c.expiresOn.split("-").reverse().join(".")) : t("admin.club.memberDiscounts.noEnd")}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href={`${adminPath("coupons")}?new=members`} data-member-discount-new>
            <Plus className="h-3.5 w-3.5" />
            {t("admin.club.memberDiscounts.new")}
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href={adminPath("coupons")}>{t("admin.club.memberDiscounts.all")}</Link>
        </Button>
      </div>
    </AdminCard>
  );
}
