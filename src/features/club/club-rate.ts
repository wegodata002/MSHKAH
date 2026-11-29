import { formatIlsShort } from "@/features/club/club-ui";

type Translate = (key: string) => string;

/** The club's earning rate and point value, as the customer sees them (Club settings). */
export type ClubRate = {
  earnSpendMinor?: number;
  earnPoints?: number;
  pointValueMinor?: number;
  pointValueApproved?: boolean;
  redemptionEnabled?: boolean;
};

/** "Every ₪S = N points" as plain values; missing settings = the default ₪100 = 1 point. */
export function clubEarnRate(rate: ClubRate | null | undefined): { spendMinor: number; points: number } {
  const spendMinor = rate?.earnSpendMinor && rate.earnSpendMinor > 0 ? rate.earnSpendMinor : 10000;
  const points = rate?.earnPoints && Number.isInteger(rate.earnPoints) && rate.earnPoints >= 1 ? rate.earnPoints : 1;
  return { spendMinor, points };
}

/**
 * "1 point for every ₪100" / "5 points for every ₪100".
 * Arabic: 2–10 takes نقاط, 11+ takes نقطة (separate key; Hebrew and English read the same as 2–10).
 */
export function earnRateText(t: Translate, rate: ClubRate | null | undefined): string {
  const { spendMinor, points } = clubEarnRate(rate);
  const key = points === 1 ? "club4.rate.earnOne" : points <= 10 ? "club4.rate.earnFew" : "club4.rate.earnMany";
  return t(key).replace("{points}", String(points)).replace("{ils}", formatIlsShort(spendMinor));
}

/** "₪100 = ⭐" / "₪100 = 5⭐" for the join page perk. */
export function earnRateBadge(rate: ClubRate | null | undefined): string {
  const { spendMinor, points } = clubEarnRate(rate);
  return `${formatIlsShort(spendMinor)} = ${points === 1 ? "" : points}⭐`;
}

/**
 * "Each point is worth ₪0.50" — only while points can actually be used
 * (redemption on, value approved and above zero); otherwise null, so no promise is shown.
 */
export function pointValueText(t: Translate, rate: ClubRate | null | undefined): string | null {
  if (!rate?.redemptionEnabled || !rate.pointValueApproved || !rate.pointValueMinor || rate.pointValueMinor <= 0) return null;
  return t("club4.rate.pointValue").replace("{value}", formatIlsShort(rate.pointValueMinor));
}
