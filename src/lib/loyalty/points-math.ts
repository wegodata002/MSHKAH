import type { LoyaltyRoundingMode, LoyaltySettings } from "@/lib/loyalty/types";

/**
 * Convert ILS (float) to minor units (agorot). We keep money in minor units
 * everywhere so a sequence of {100 ILS, 100 ILS, 100 ILS} orders never loses a
 * point to float rounding.
 */
export function toMinor(amountIls: number): number {
  if (!Number.isFinite(amountIls)) return 0;
  // Round at the agora boundary, independent of the earn rounding mode.
  return Math.round(amountIls * 100);
}

export function fromMinor(amountMinor: number): number {
  if (!Number.isFinite(amountMinor)) return 0;
  return Math.round(amountMinor) / 100;
}

/**
 * Qualifying amount for point earning on an order.
 *
 * Rules per spec:
 * - Based on the amount **paid**, after discounts.
 * - Points are **not** granted for the join fee.
 * - Points are **not** granted for the part paid with points (that would be
 *   "earning on your own redemption").
 */
export function qualifyingAmountMinor(input: {
  paidAmountMinor: number;
  joinFeePortionMinor?: number;
  redeemedValueMinor?: number;
}): number {
  const paid = Math.max(0, Math.floor(input.paidAmountMinor || 0));
  const join = Math.max(0, Math.floor(input.joinFeePortionMinor || 0));
  const redeemed = Math.max(0, Math.floor(input.redeemedValueMinor || 0));
  return Math.max(0, paid - join - redeemed);
}

/**
 * Points earned for a qualifying amount, using the configured rounding mode.
 *
 * Example at ratio 10 pts / 100 ILS:
 *   100 ILS → 10
 *   150 ILS → 15 (down) or 15 (nearest: 15.0)
 *   50  ILS → 5
 *   49  ILS → 4 (down) or 5 (nearest: 4.9 → 5)
 *
 * We compute in a pure integer domain (minor * ratio) and only round at the
 * very end — this is what lets a run of 50-agora orders eventually earn a
 * point instead of each one rounding to zero.
 *
 * The optional `carryMinor` lets callers accumulate the sub-point remainder
 * across a sequence of orders. Pass `0` for a one-off calculation.
 */
export function pointsForAmount(input: {
  qualifyingAmountMinor: number;
  /** Spend (agorot) that earns `pointsPerSpend` points, e.g. 10000 = every ₪100. */
  spendPerPointMinor: number;
  /** Points earned for every `spendPerPointMinor` (default 1): "every ₪100 = 5 points". */
  pointsPerSpend?: number;
  roundingMode?: LoyaltyRoundingMode;
  /** Unconverted spend (agorot) left from earlier orders, if the caller keeps it. 0 for stateless use. */
  carryMinor?: number;
}): { points: number; carryMinor: number } {
  const amount = Math.max(0, Math.floor(input.qualifyingAmountMinor || 0));
  const spend = Math.max(0, Math.floor(input.spendPerPointMinor || 0));
  const per = earnPointsOrOne(input.pointsPerSpend);
  const carry = input.carryMinor ?? 0;
  if (amount === 0 || spend === 0) {
    return { points: 0, carryMinor: carry };
  }
  // Integer domain: agorot × points per step. One point costs `spend` units.
  const total = (amount + carry) * per;
  const whole = Math.floor(total / spend);
  const remainderUnits = total - whole * spend;
  const mode = input.roundingMode ?? "down";
  if (mode === "nearest" && remainderUnits * 2 >= spend) {
    // Nearest: half a point or more rounds up; the carry becomes the (negative) borrowed part.
    return { points: whole + 1, carryMinor: -Math.ceil((spend - remainderUnits) / per) };
  }
  // Back to agorot, rounded to the nearest agora: when one point costs a fraction of an agora (₪100 / 3),
  // rounding down every order would lose a point over a run of orders; to the nearest keeps it (±½ agora).
  // With 1 point per step the remainder is already whole agorot, exactly as before.
  return { points: whole, carryMinor: Math.round(remainderUnits / per) };
}

/** Points per spend step: a whole number 1…1000; anything else counts as 1 (the old "₪X = 1 point"). */
export function earnPointsOrOne(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1000 ? value : 1;
}

/**
 * Points for one paid order on top of the member's saved remainder, and the new remainder.
 * Used inside the award transaction so two orders never read the same remainder.
 */
export function earnWithCarry(input: {
  qualifyingAmountMinor: number;
  carryMinor: number | undefined;
  spendPerPointMinor: number;
  pointsPerSpend?: number;
  roundingMode?: LoyaltyRoundingMode;
}): { points: number; carryMinor: number } {
  const carry = Number.isFinite(input.carryMinor) ? Math.max(0, Math.floor(input.carryMinor ?? 0)) : 0;
  // A remainder larger than one point (e.g. after the manager lowered ₪ per point) is converted now.
  return pointsForAmount({
    qualifyingAmountMinor: input.qualifyingAmountMinor,
    spendPerPointMinor: input.spendPerPointMinor,
    pointsPerSpend: input.pointsPerSpend,
    roundingMode: input.roundingMode,
    carryMinor: carry,
  });
}

/** Spend still needed for the next point (agorot, rounded up to a whole agora). */
export function spendToNextPoint(carryMinor: number | undefined, spendPerPointMinor: number, pointsPerSpend?: number): number {
  const spend = Math.max(1, Math.floor(spendPerPointMinor || 0));
  const per = earnPointsOrOne(pointsPerSpend);
  const units = (Math.max(0, Math.floor(carryMinor ?? 0)) * per) % spend;
  return Math.max(1, Math.ceil((spend - units) / per));
}

/** Spend (agorot) that buys one point: ₪100 for 5 points = 2000. May be fractional (₪100 / 3). */
export function spendPerSinglePointMinor(spendMinor: number, pointsPerSpend?: number): number {
  return Math.max(1, Math.floor(spendMinor || 0)) / earnPointsOrOne(pointsPerSpend);
}

// ──────────────────────────────────────────────────────────────────────
// Redemption
// ──────────────────────────────────────────────────────────────────────

export type RedemptionBlockedReason =
  | "redemption_disabled"
  | "point_value_unset"
  | "below_minimum"
  | "above_maximum"
  | "insufficient_balance"
  | "zero_points_requested";

export type RedemptionPlan =
  | {
      ok: true;
      requestedPoints: number;
      /** How many points we'll actually spend after clamping to balance/order total. */
      spentPoints: number;
      /** Discount value in minor units. */
      discountMinor: number;
    }
  | {
      ok: false;
      reason: RedemptionBlockedReason;
    };

/**
 * Compute a safe redemption plan given a request. **Pure** — no DB writes.
 *
 * Guarantees:
 * - Never returns `ok: true` when redemption is disabled or point value is 0.
 * - Clamps the requested amount to the member's balance and the per-order max.
 * - Clamps the discount so it never exceeds the order subtotal.
 */
export function planRedemption(input: {
  requestedPoints: number;
  balancePoints: number;
  orderSubtotalMinor: number;
  settings: Pick<
    LoyaltySettings,
    | "redemptionEnabled"
    | "pointValueMinor"
    | "pointValueApproved"
    | "redemptionMinPoints"
    | "redemptionMaxPoints"
  >;
}): RedemptionPlan {
  const requested = Math.max(0, Math.floor(input.requestedPoints || 0));
  if (requested === 0) {
    return { ok: false, reason: "zero_points_requested" };
  }
  if (!input.settings.redemptionEnabled) {
    return { ok: false, reason: "redemption_disabled" };
  }
  if (input.settings.pointValueMinor <= 0 || !input.settings.pointValueApproved) {
    return { ok: false, reason: "point_value_unset" };
  }
  const min = Math.max(0, input.settings.redemptionMinPoints);
  const max = input.settings.redemptionMaxPoints > 0
    ? input.settings.redemptionMaxPoints
    : Number.MAX_SAFE_INTEGER;
  if (min > 0 && requested < min) return { ok: false, reason: "below_minimum" };
  if (requested > max) return { ok: false, reason: "above_maximum" };
  if (requested > input.balancePoints) {
    return { ok: false, reason: "insufficient_balance" };
  }
  // Clamp the discount so a huge balance never gives a negative order total.
  const rawValue = requested * input.settings.pointValueMinor;
  const cappedValue = Math.min(rawValue, Math.max(0, input.orderSubtotalMinor));
  const spentPoints = cappedValue === rawValue
    ? requested
    : Math.max(1, Math.floor(cappedValue / input.settings.pointValueMinor));
  return {
    ok: true,
    requestedPoints: requested,
    spentPoints,
    discountMinor: spentPoints * input.settings.pointValueMinor,
  };
}

/**
 * Reverse (refund) a previously earned points entry. Returns the number of
 * points to subtract. Guards against negative refunds.
 */
export function pointsToReverseForRefund(input: {
  originalPointsEarned: number;
  refundedAmountMinor: number;
  qualifyingAmountMinor: number;
  roundingMode?: LoyaltyRoundingMode;
}): number {
  const original = Math.max(0, Math.floor(input.originalPointsEarned || 0));
  const refund = Math.max(0, Math.floor(input.refundedAmountMinor || 0));
  const qualifying = Math.max(0, Math.floor(input.qualifyingAmountMinor || 0));
  if (original === 0 || refund === 0 || qualifying === 0) return 0;
  const ratio = refund >= qualifying ? 1 : refund / qualifying;
  const raw = original * ratio;
  const points = input.roundingMode === "nearest" ? Math.round(raw) : Math.floor(raw);
  // Never remove more than was originally granted.
  return Math.min(original, Math.max(0, points));
}
