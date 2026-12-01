import { NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { CLUB_COOKIE_NAME, readClubSession } from "@/lib/loyalty/session";
import { readSessionMember } from "@/lib/loyalty/admin/session-member";
import { isClubMember, memberCheckoutDetails, memberDetailsEdit } from "@/lib/loyalty/admin/checkout-details";
import { consumeRateLimit, rateLimitKey } from "@/lib/loyalty/admin/rate-limit";
import { loadFulfillmentContext } from "@/lib/orders/server-context";
import type { LoyaltyMember } from "@/lib/loyalty/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store, private" };

/**
 * "My account" → "Order details": the logged-in club member saves their own phone, delivery area,
 * address and location link. The member is found by the signed club cookie only (never by the
 * body); only that member's document is changed.
 */
export async function PUT(request: NextRequest) {
  const cookie = request.cookies.get(CLUB_COOKIE_NAME)?.value;
  if (!readClubSession(cookie)) return Response.json({ ok: false, reason: "not_member" }, { status: 401, headers: NO_STORE });
  const body = (await request.json().catch(() => null)) as unknown;
  try {
    const db = getAdminDb();
    const member = await readSessionMember(db, cookie);
    if (!member || !isClubMember(member.status)) {
      return Response.json({ ok: false, reason: "not_member" }, { status: 401, headers: NO_STORE });
    }
    const bucket = await consumeRateLimit(db, { key: rateLimitKey(["member-details", member.id]), windowSeconds: 600, limit: 20 });
    if (!bucket.ok) return Response.json({ ok: false, reason: "throttled" }, { status: 429, headers: NO_STORE });

    const { fulfillment } = await loadFulfillmentContext(db);
    const edit = memberDetailsEdit(body, fulfillment.delivery.zones.map((zone) => zone.id));
    if (!edit.ok) return Response.json({ ok: false, reason: edit.reason }, { status: 400, headers: NO_STORE });

    const ref = db.collection(COLLECTIONS.loyaltyMembers).doc(member.id);
    await ref.update(edit.update);
    const after = (await ref.get()).data() as Omit<LoyaltyMember, "id"> | undefined;
    return Response.json({ ok: true, details: memberCheckoutDetails(after ?? member) }, { headers: NO_STORE });
  } catch (error) {
    console.error("[club/me/checkout-details] save failed:", error instanceof Error ? error.message : error);
    return Response.json({ ok: false, reason: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
