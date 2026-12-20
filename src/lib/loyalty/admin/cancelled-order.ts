import type { Firestore } from "firebase-admin/firestore";
import { restoreCouponForCancelledOrder } from "@/lib/loyalty/admin/coupons";
import { releaseOrderPoints } from "@/lib/loyalty/admin/redemption";
import { reverseCoffeeForOrder } from "@/lib/loyalty/admin/coffee-orders";

/**
 * Server-only: what a cancelled order gives back to the club member. Each part is done once (safe to
 * call again) and on its own: one that fails is logged and never stops the others.
 */
export async function releaseCancelledOrderBenefits(db: Firestore, orderId: string, couponCode?: string | null): Promise<void> {
  const failed = (what: string) => (error: unknown) =>
    console.error(`[loyalty] ${what} failed on cancel`, {
      orderId,
      message: error instanceof Error ? error.message : "unknown",
    });

  // The club points paid with on this order go back to the member, once (`unredeem:<orderId>`).
  await releaseOrderPoints(db, orderId, "cancelled").catch(failed("points release"));

  // Coffee card: the card goes back as before this order, once (cups added come off, never below 0;
  // cups used for a free cup come back).
  await reverseCoffeeForOrder(db, orderId, "cancelled").catch(failed("coffee reverse"));

  // The manager cancelled: the personal club code used on it goes back to the member
  // (at least 3 more days).
  if (couponCode) {
    await restoreCouponForCancelledOrder(db, { orderId, code: couponCode, now: new Date() }).catch(failed("coupon restore"));
  }
}
