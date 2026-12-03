import type { Firestore } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { clubEmailLocale, renderClubWelcomeEmail, type ClubEmailLocale } from "@/lib/email/loyalty-templates";
import { ensureWelcomeCoupon, readCoupon } from "@/lib/loyalty/admin/coupons";
import { couponTerms, readWelcomeGift, type GiftTerms } from "@/lib/loyalty/gift";
import { emailBadgeLabel } from "@/lib/email/templates";
import { sendMishkahEmail } from "@/lib/email/send";
import { getPublicSiteUrl } from "@/lib/email/config";
import { readLoyaltySettings, setWelcomeEmailStatus } from "@/lib/loyalty/admin/members";
import { fromMinor } from "@/lib/loyalty/points-math";
import { loyaltyLog } from "@/lib/loyalty/admin/log";
import type { LoyaltyMember, LoyaltySettings } from "@/lib/loyalty/types";
import type { LoyaltyCoupon } from "@/lib/loyalty/coupons";
import { isRedemptionConfigured } from "@/lib/loyalty/settings";

/** The rate lines of the welcome email, from Club settings: "N points for every ₪S", and the point value while points can be used. */
export function welcomeEmailRate(
  settings: Pick<LoyaltySettings, "earnSpendMinor" | "earnPoints" | "pointValueMinor" | "pointValueApproved" | "redemptionEnabled">
): { earn: { spendIls: number; points: number }; pointValueIls?: number } {
  return {
    earn: { spendIls: fromMinor(settings.earnSpendMinor), points: settings.earnPoints },
    pointValueIls: settings.redemptionEnabled && isRedemptionConfigured(settings) ? fromMinor(settings.pointValueMinor) : undefined,
  };
}

/** The coffee-card lines of the welcome email, only while the card is on: N cups → the next free; cups from orders when that is on. */
export function welcomeEmailCoffee(
  settings: Pick<LoyaltySettings, "coffeeCardEnabled" | "coffeeCupsForGift" | "coffeeAutoEnabled">
): { cupsForGift: number; fromOrders: boolean } | undefined {
  return settings.coffeeCardEnabled ? { cupsForGift: settings.coffeeCupsForGift, fromOrders: settings.coffeeAutoEnabled } : undefined;
}

/**
 * The welcome email from Club settings — one place for both the email a new member gets and the
 * Admin test copy, so the two never drift: points rule, point value, coffee card, the welcome code.
 */
export function renderWelcomeFromSettings(
  settings: LoyaltySettings,
  input: {
    locale: ClubEmailLocale;
    memberNumber: string;
    displayName?: string;
    showMarketingConsent: boolean;
    coupon?: { code: string; terms: GiftTerms; expiresAt: string };
  }
): { subject: string; html: string; text: string } {
  return renderClubWelcomeEmail({
    ...input,
    ...welcomeEmailRate(settings),
    coffee: welcomeEmailCoffee(settings),
    accountUrl: `${getPublicSiteUrl()}/club/me`,
  });
}

/** A sample code, shown only in the test copy; never saved, so it cannot be used. */
export const SAMPLE_WELCOME_CODE = "MK-TEST-0000";

const SAMPLE_NAME: Record<ClubEmailLocale, string> = { he: "בדיקה", ar: "اختبار", en: "Test" };

/**
 * The welcome email exactly as a new member would get it now, in the chosen language, from the
 * saved Club settings: points rule, point value, coffee card, and — while the welcome gift is on —
 * a sample welcome code with the gift's terms and its validity counted from today.
 */
export function renderWelcomeTestEmail(settings: LoyaltySettings, locale: ClubEmailLocale, now: Date) {
  const gift = readWelcomeGift(settings);
  const content = renderWelcomeFromSettings(settings, {
    locale,
    memberNumber: "M-0000-TEST",
    displayName: SAMPLE_NAME[locale],
    showMarketingConsent: true,
    coupon: settings.welcomeCouponEnabled
      ? {
          code: SAMPLE_WELCOME_CODE,
          terms: { type: gift.type, value: gift.value, minOrder: gift.minOrder },
          expiresAt: new Date(now.getTime() + gift.days * 24 * 60 * 60 * 1000).toISOString(),
        }
      : undefined,
  });
  return { ...content, subject: `[${emailBadgeLabel("test", locale)}] ${content.subject}` };
}

/** The member's welcome code for the email: only an active one. */
function couponForEmail(coupon: LoyaltyCoupon | null): { code: string; terms: GiftTerms; expiresAt: string } | undefined {
  return coupon && coupon.status === "active" ? { code: coupon.code, terms: couponTerms(coupon), expiresAt: coupon.expiresAt } : undefined;
}

/**
 * Welcome email after a member becomes active (free sign-up, or the older paid flow).
 * Idempotent via the member's `welcomeEmailStatus`; a failed email never undoes the membership.
 */
export async function sendClubWelcomeEmail(db: Firestore, memberId: string): Promise<void> {
  try {
    const memberSnap = await db.collection(COLLECTIONS.loyaltyMembers).doc(memberId).get();
    if (!memberSnap.exists) return;
    const member = { id: memberId, ...(memberSnap.data() as Omit<LoyaltyMember, "id">) };
    if (member.welcomeEmailStatus === "sent") return;
    const settings = await readLoyaltySettings(db);
    // The welcome code (when one was given) is spelled out in the email. If giving it failed at
    // sign-up while the welcome gift is on, one more try here, so the email does not go out without it.
    let coupon = member.welcomeCouponCode ? await readCoupon(db, member.welcomeCouponCode) : null;
    if (!member.welcomeCouponCode && settings.welcomeCouponEnabled) {
      coupon = await ensureWelcomeCoupon(db, memberId, { now: new Date(), requireNoPurchase: false }).catch((error) => {
        console.error("[loyalty] welcome coupon retry failed", { message: error instanceof Error ? error.message : String(error) });
        return null;
      });
    }
    const content = renderWelcomeFromSettings(settings, {
      locale: clubEmailLocale(member.locale),
      coupon: couponForEmail(coupon),
      memberNumber: member.memberNumber,
      displayName: member.displayName,
      showMarketingConsent: !member.consentMarketing,
    });
    const email = await sendMishkahEmail({
      to: member.email,
      subject: content.subject,
      html: content.html,
      text: content.text,
      kind: "loyalty_welcome",
    });
    await setWelcomeEmailStatus(db, memberId, email.ok ? "sent" : "failed");
    loyaltyLog(email.ok ? "email.welcome.sent" : "email.welcome.failed", { memberId });
  } catch (error) {
    console.error("[loyalty] welcome email dispatch failed", {
      memberId,
      message: error instanceof Error ? error.message : "unknown",
    });
    await setWelcomeEmailStatus(db, memberId, "failed").catch(() => undefined);
  }
}
