/**
 * The welcome gift (Club settings → "Welcome gift") and the terms of a personal club code. Pure:
 * the admin preview, the member card, the emails, the cart, the order route and the card charge
 * use the same functions.
 *
 * A personal code keeps the terms it was created with (`loyaltyCoupons/{code}`), so changing the
 * settings only changes the codes of members who join afterwards. Codes created before this had
 * only `percent`: they read as a percent gift without a minimum.
 */

export type GiftType = "percent" | "fixed";

/** What a code takes off: `value` % or ₪ `value`, from `minOrder` ₪ of products (0 = any). */
export type GiftTerms = { type: GiftType; value: number; minOrder: number };

export const GIFT_LIMITS = {
  percent: { min: 1, max: 50 },
  fixed: { min: 1, max: 200 },
  days: { min: 1, max: 365 },
  minOrder: { min: 0, max: 1000 },
} as const;

export const DEFAULT_WELCOME_GIFT: GiftTerms & { days: number } = { type: "percent", value: 10, minOrder: 0, days: 30 };

const money = (n: number) => Math.round(n * 100) / 100;

function inRange(n: number, lim: { min: number; max: number }): boolean {
  return Number.isFinite(n) && n >= lim.min && n <= lim.max;
}

/** The welcome gift from the settings, each field checked (a bad value falls back to the default). */
export function readWelcomeGift(raw: { welcomeGiftType?: unknown; welcomeGiftValue?: unknown; welcomeGiftDays?: unknown; welcomeGiftMinOrder?: unknown } | undefined): GiftTerms & { days: number } {
  const d = DEFAULT_WELCOME_GIFT;
  const type: GiftType = raw?.welcomeGiftType === "fixed" ? "fixed" : "percent";
  const value = type === "percent" ? Math.round(Number(raw?.welcomeGiftValue)) : money(Number(raw?.welcomeGiftValue));
  const days = Math.round(Number(raw?.welcomeGiftDays));
  const min = money(Number(raw?.welcomeGiftMinOrder ?? 0));
  const valueOk = inRange(value, GIFT_LIMITS[type]);
  return {
    type: valueOk ? type : d.type,
    value: valueOk ? value : d.value,
    days: inRange(days, GIFT_LIMITS.days) ? days : d.days,
    minOrder: inRange(min, GIFT_LIMITS.minOrder) ? min : d.minOrder,
  };
}

/** Why a welcome gift typed in the admin can't be saved (null = fine). Pure. */
export function welcomeGiftError(input: { type: unknown; value: unknown; days: unknown; minOrder: unknown }): "type" | "value" | "days" | "minOrder" | null {
  if (input.type !== "percent" && input.type !== "fixed") return "type";
  const value = Number(input.value);
  if (!inRange(value, GIFT_LIMITS[input.type]) || (input.type === "percent" && !Number.isInteger(value))) return "value";
  const days = Number(input.days);
  if (!inRange(days, GIFT_LIMITS.days) || !Number.isInteger(days)) return "days";
  if (!inRange(Number(input.minOrder ?? 0), GIFT_LIMITS.minOrder)) return "minOrder";
  return null;
}

/** A code's terms: new codes carry type/value/minOrder; older ones only `percent`. */
export function couponTerms(coupon: { type?: unknown; value?: unknown; percent?: unknown; minOrder?: unknown }): GiftTerms {
  const minOrder = money(Number(coupon.minOrder ?? 0));
  const min = Number.isFinite(minOrder) && minOrder > 0 ? minOrder : 0;
  if (coupon.type === "fixed") {
    const value = money(Number(coupon.value));
    return { type: "fixed", value: Number.isFinite(value) && value > 0 ? value : 0, minOrder: min };
  }
  const value = Number(coupon.type === "percent" ? coupon.value ?? coupon.percent : coupon.percent);
  return { type: "percent", value: Number.isFinite(value) && value > 0 ? value : 0, minOrder: min };
}

/** "10%" or "₪15" (the {gift} in the texts). `formatIls` = the site's price format. */
export function giftLabel(terms: Pick<GiftTerms, "type" | "value">, formatIls: (n: number) => string): string {
  return terms.type === "fixed" ? formatIls(terms.value) : `${terms.value}%`;
}

/**
 * What a personal code takes off this order (server: order route; browser: the cart). Same rules as
 * the store coupons: the minimum on all the products, the discount on what a coupon may take off
 * (`base`), and never the whole of it.
 */
export function personalCouponDiscount(
  terms: GiftTerms,
  amounts: { subtotal: number; base: number }
): { ok: true; discount: number } | { ok: false; reason: "min_order" | "too_large"; minOrder?: number } {
  if (terms.minOrder > 0 && amounts.subtotal < terms.minOrder) return { ok: false, reason: "min_order", minOrder: terms.minOrder };
  const discount = terms.type === "percent" ? money((amounts.base * terms.value) / 100) : money(terms.value);
  if (discount <= 0) return { ok: false, reason: "too_large" };
  if (terms.type === "fixed" && discount >= amounts.base) return { ok: false, reason: "too_large" };
  return { ok: true, discount: Math.min(discount, money(amounts.base)) };
}
