import { readWelcomeGift } from "@/lib/loyalty/gift";
import { readCoffeeCupsForGift } from "@/lib/loyalty/coffee";
import {
  DEFAULT_LOYALTY_SETTINGS,
  type LoyaltyRoundingMode,
  type LoyaltySettings,
} from "@/lib/loyalty/types";

/** Boolean coercion that treats missing values as the safe default. */
function toBool(value: unknown, fallback: boolean): boolean {
  if (value === true || value === false) return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

/** Non-negative integer coercion (rejects NaN, Infinity, negatives). */
function toNonNegativeInt(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

/** A category id (Admin → Categories); anything else → the default ("hot-drinks"). */
export const COFFEE_CATEGORY_ID = /^[A-Za-z0-9_-]{1,128}$/;
export function readCoffeeCategoryId(value: unknown): string {
  const id = typeof value === "string" ? value.trim() : "";
  return COFFEE_CATEGORY_ID.test(id) ? id : DEFAULT_LOYALTY_SETTINGS.coffeeCategoryId;
}

function toRoundingMode(value: unknown, fallback: LoyaltyRoundingMode): LoyaltyRoundingMode {
  return value === "nearest" ? "nearest" : value === "down" ? "down" : fallback;
}

/**
 * Merge a Firestore document (or partial admin patch) with the defaults.
 *
 * Guarantees:
 * - If the document is `undefined` we fall back entirely to defaults.
 * - Negative / non-numeric values never persist (they fall back to the default).
 * - Booleans never become `undefined`; the earn/redeem/enroll triplet always resolves.
 */
/** Earning spend step: ₪1 … ₪10,000 (whole agorot). */
export const EARN_SPEND_LIMITS = { minMinor: 100, maxMinor: 1_000_000 } as const;
/** Points per step: 1 … 1000. */
export const EARN_POINTS_LIMITS = { min: 1, max: 1000 } as const;

export function isValidEarnSpendMinor(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= EARN_SPEND_LIMITS.minMinor && value <= EARN_SPEND_LIMITS.maxMinor;
}

export function isValidEarnPoints(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= EARN_POINTS_LIMITS.min && value <= EARN_POINTS_LIMITS.max;
}

/**
 * "Every ₪S = N points". A document that has the pair uses it; an older one has only
 * spendPerPointMinor ("₪X = 1 point") and is read as S = X, N = 1, so the value saved today shows unchanged.
 * Out of range falls back to the default ₪100 = 1 point.
 */
function readEarnRate(d: Record<string, unknown>): { earnSpendMinor: number; earnPoints: number } {
  if (d.earnSpendMinor !== undefined) {
    const spend = Number(d.earnSpendMinor);
    const points = d.earnPoints === undefined ? 1 : Number(d.earnPoints);
    return isValidEarnSpendMinor(spend) && isValidEarnPoints(points)
      ? { earnSpendMinor: spend, earnPoints: points }
      : { earnSpendMinor: DEFAULT_LOYALTY_SETTINGS.earnSpendMinor, earnPoints: DEFAULT_LOYALTY_SETTINGS.earnPoints };
  }
  const legacy = toNonNegativeInt(d.spendPerPointMinor, DEFAULT_LOYALTY_SETTINGS.earnSpendMinor);
  return {
    earnSpendMinor: isValidEarnSpendMinor(legacy) ? legacy : DEFAULT_LOYALTY_SETTINGS.earnSpendMinor,
    earnPoints: 1,
  };
}

export function parseLoyaltySettings(
  data: Partial<LoyaltySettings> | Record<string, unknown> | undefined
): LoyaltySettings {
  if (!data) return { ...DEFAULT_LOYALTY_SETTINGS };
  const d = data as Record<string, unknown>;
  const pointValueMinor = toNonNegativeInt(d.pointValueMinor, DEFAULT_LOYALTY_SETTINGS.pointValueMinor);
  const pointValueApproved = toBool(d.pointValueApproved, DEFAULT_LOYALTY_SETTINGS.pointValueApproved);
  const redemptionEnabledRaw = toBool(d.redemptionEnabled, DEFAULT_LOYALTY_SETTINGS.redemptionEnabled);
  // Guardrail: redemption cannot be ON when point value is 0 or not approved
  // (per spec: "אל תפעיל מימוש הנחות עד שהוגדר ואושר שווי הנקודות").
  const redemptionEnabled =
    redemptionEnabledRaw && pointValueMinor > 0 && pointValueApproved;
  const gift = readWelcomeGift(d);
  return {
    enrollmentEnabled: toBool(d.enrollmentEnabled, DEFAULT_LOYALTY_SETTINGS.enrollmentEnabled),
    earnEnabled: toBool(d.earnEnabled, DEFAULT_LOYALTY_SETTINGS.earnEnabled),
    redemptionEnabled,
    ...readEarnRate(d),
    pointValueMinor,
    redemptionMinPoints: toNonNegativeInt(d.redemptionMinPoints, DEFAULT_LOYALTY_SETTINGS.redemptionMinPoints),
    redemptionMaxPoints: toNonNegativeInt(d.redemptionMaxPoints, DEFAULT_LOYALTY_SETTINGS.redemptionMaxPoints),
    roundingMode: toRoundingMode(d.roundingMode, DEFAULT_LOYALTY_SETTINGS.roundingMode),
    pointValueApproved,
    welcomeCouponEnabled: toBool(d.welcomeCouponEnabled, DEFAULT_LOYALTY_SETTINGS.welcomeCouponEnabled),
    welcomeGiftType: gift.type,
    welcomeGiftValue: gift.value,
    welcomeGiftDays: gift.days,
    welcomeGiftMinOrder: gift.minOrder,
    coffeeCardEnabled: toBool(d.coffeeCardEnabled, DEFAULT_LOYALTY_SETTINGS.coffeeCardEnabled),
    coffeeCupsForGift: readCoffeeCupsForGift(d.coffeeCupsForGift),
    coffeeAutoEnabled: toBool(d.coffeeAutoEnabled, DEFAULT_LOYALTY_SETTINGS.coffeeAutoEnabled),
    coffeeCategoryId: readCoffeeCategoryId(d.coffeeCategoryId),
    termsHe: typeof d.termsHe === "string" ? d.termsHe : "",
    termsAr: typeof d.termsAr === "string" ? d.termsAr : "",
    termsEn: typeof d.termsEn === "string" ? d.termsEn : "",
    updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : undefined,
    updatedBy: typeof d.updatedBy === "string" ? d.updatedBy : undefined,
  };
}

/**
 * Describe which capabilities are currently paused.
 * Used by the admin UI to render the "which options are stopped" summary.
 */
export function pausedCapabilities(settings: LoyaltySettings): Array<"enrollment" | "earn" | "redemption"> {
  const stopped: Array<"enrollment" | "earn" | "redemption"> = [];
  if (!settings.enrollmentEnabled) stopped.push("enrollment");
  if (!settings.earnEnabled) stopped.push("earn");
  if (!settings.redemptionEnabled) stopped.push("redemption");
  return stopped;
}

/** Returns true when redemption is ready to be enabled (value approved + >0). */
export function isRedemptionConfigured(settings: Pick<LoyaltySettings, "pointValueMinor" | "pointValueApproved">): boolean {
  return settings.pointValueMinor > 0 && settings.pointValueApproved;
}
