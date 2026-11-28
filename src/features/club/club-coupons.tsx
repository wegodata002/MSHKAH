"use client";

import { useState } from "react";
import { Check, Copy, Gift, ShoppingBag, Sparkles } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { ClubCard } from "@/features/club/club-ui";
import { useCart } from "@/features/cart/cart-context";
import { couponDisplayName } from "@/lib/coupons/store-coupons";
import type { MemberCouponView } from "@/lib/coupons/admin/store";
import type { LoyaltyCouponView } from "@/lib/loyalty/coupons";
import { couponMessageKey } from "@/lib/orders/coupons";
import { giftLabel, type GiftTerms } from "@/lib/loyalty/gift";
import { cn, formatPrice } from "@/lib/utils";

const DATE_LOCALES = { he: "he-IL", ar: "ar-u-nu-latn", en: "en-GB" } as const;

/** One benefit to show: the member's own code (welcome gift) or a coupon for club members. */
type Ticket = {
  code: string;
  terms: GiftTerms;
  state: "active" | "used" | "expired";
  /** ISO end, or null (no end). */
  until: string | null;
  firstPurchaseOnly: boolean;
  /** A coupon for club members: its name. */
  name?: string;
  kind: "personal" | "members";
};

/** "YYYY-MM-DD" (valid through that day, Israel time) → an instant inside that day, for the date text. */
const dayToIso = (day: string) => `${day}T12:00:00.000Z`;

/**
 * "My benefits" on the member page: the welcome code (% or ₪, its minimum, until when) and the
 * coupons for club members on now (Admin → Coupons, "club members only"), each with its code,
 * "Copy" and "Use" (applies it in the cart and opens the cart). Used / expired codes are greyed.
 * The order route checks every code again.
 */
export function ClubCoupons({ coupons, memberCoupons = [] }: { coupons: LoyaltyCouponView[]; memberCoupons?: MemberCouponView[] }) {
  const t = useT();
  const { locale } = useLocale();
  const tickets: Ticket[] = [
    ...coupons.map((c) => ({
      code: c.code,
      terms: c.terms ?? { type: "percent" as const, value: c.percent, minOrder: 0 },
      state: c.state,
      until: c.expiresAt,
      firstPurchaseOnly: c.firstPurchaseOnly,
      kind: "personal" as const,
    })),
    ...memberCoupons.map((c) => ({
      code: c.code,
      terms: { type: c.type, value: c.value, minOrder: c.minOrder },
      state: "active" as const,
      until: c.expiresOn ? dayToIso(c.expiresOn) : null,
      firstPurchaseOnly: false,
      name: couponDisplayName(c.name, locale) || undefined,
      kind: "members" as const,
    })),
  ];
  if (tickets.length === 0) return null;
  return (
    <ClubCard compact>
      <h2 className="flex items-center gap-1.5 font-display text-base font-bold text-dark-brown">
        <Gift className="h-4 w-4 text-turquoise" strokeWidth={1.75} />
        {t("club2.coupon.sectionTitle")}
      </h2>
      <div className="mt-2.5 space-y-2" data-my-benefits>
        {tickets.map((ticket) => (
          <CouponTicket key={`${ticket.kind}-${ticket.code}`} ticket={ticket} />
        ))}
      </div>
    </ClubCard>
  );
}

function CouponTicket({ ticket }: { ticket: Ticket }) {
  const t = useT();
  const { locale } = useLocale();
  const { applyCoupon, openCart, lastCouponMinOrder } = useCart();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = ticket.state === "active";
  const until = ticket.until
    ? new Date(ticket.until).toLocaleDateString(DATE_LOCALES[locale] ?? "he-IL", { day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Jerusalem" })
    : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(ticket.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked: the code is still visible to copy by hand.
    }
  }

  /** "Use": the code goes into the cart (the server checks it there too) and the cart opens. */
  async function use() {
    setBusy(true);
    setError(null);
    const check = await applyCoupon(ticket.code);
    setBusy(false);
    if (check === "ok") openCart();
    else setError(t(couponMessageKey(check)).replace("{min}", formatPrice(lastCouponMinOrder())));
  }

  return (
    <div
      className={cn("rounded-xl border-2 border-dashed p-3", active ? "border-turquoise/50 bg-turquoise/5" : "border-beige-dark/30 bg-beige/30 opacity-75")}
      data-coupon={ticket.state}
      data-coupon-kind={ticket.kind}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm text-coffee/70">
          {ticket.kind === "members" && <Sparkles className="me-1 inline h-3.5 w-3.5 text-turquoise" />}
          <span className="text-base font-extrabold text-dark-brown" data-coupon-gift>
            {t("club2.coupon.giftOff").replace("{gift}", giftLabel(ticket.terms, formatPrice))}
          </span>
          {ticket.name ? ` · ${ticket.name}` : null}
          {ticket.firstPurchaseOnly ? ` · ${t("club2.coupon.firstPurchase")}` : null}
          {ticket.terms.minOrder > 0 ? ` · ${t("club2.coupon.minOrder").replace("{min}", formatPrice(ticket.terms.minOrder))}` : null}
        </p>
        {!active ? (
          <span className="rounded-full bg-coffee/10 px-2 py-0.5 text-[11px] font-bold text-coffee/70" data-coupon-badge>
            {t(ticket.state === "used" ? "club2.coupon.used" : "club2.coupon.expired")}
          </span>
        ) : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          dir="ltr"
          className={cn("rounded-lg bg-white px-2.5 py-1 font-mono text-base font-bold tracking-wider text-dark-brown shadow-sm", !active && "line-through decoration-coffee/40")}
          data-coupon-code
        >
          {ticket.code}
        </span>
        {active ? (
          <>
            <button type="button" onClick={() => void copy()} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-turquoise hover:bg-turquoise/10">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {t(copied ? "club2.coupon.copied" : "club2.coupon.copy")}
            </button>
            <button
              type="button"
              onClick={() => void use()}
              disabled={busy}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-turquoise px-3 text-xs font-semibold text-warm-white hover:bg-turquoise/90 disabled:opacity-60"
              data-coupon-use
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              {t("club2.coupon.use")}
            </button>
          </>
        ) : null}
        {active && until ? (
          <span className="ms-auto text-xs font-semibold text-coffee/70" data-coupon-until>
            {t("club2.coupon.validUntil").replace("{date}", until)}
          </span>
        ) : null}
      </div>
      {error && <p className="mt-1.5 text-xs text-red-700" role="alert">{error}</p>}
      {active ? (
        <ul className="mt-1.5 space-y-0.5 text-[11px] leading-snug text-coffee/65">
          <li>• {t("club2.coupon.howSite")}</li>
          {ticket.kind === "personal" && <li>• {t("club2.coupon.howCounter")}</li>}
        </ul>
      ) : null}
    </div>
  );
}
