import { NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { CLUB_COOKIE_NAME } from "@/lib/loyalty/session";
import { readSessionMember } from "@/lib/loyalty/admin/session-member";
import { readLoyaltySettings } from "@/lib/loyalty/admin/members";
import { readCoffeeOrderContext } from "@/lib/loyalty/admin/coffee-orders";
import { normalizeCups } from "@/lib/loyalty/coffee";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store, private" };

/**
 * Checkout: the coffee card of the member logged in here (read only) — cups on the card, cups for a
 * free cup and the coffee categories, so the checkout can show the free cup. `ready: false` while
 * cups from orders is off, or no active member is logged in. The order route decides again.
 */
export async function GET(request: NextRequest) {
  try {
    const db = getAdminDb();
    const [member, settings] = await Promise.all([
      readSessionMember(db, request.cookies.get(CLUB_COOKIE_NAME)?.value),
      readLoyaltySettings(db),
    ]);
    if (!member || member.status !== "active") return Response.json({ ok: true, ready: false }, { headers: NO_STORE });
    const context = await readCoffeeOrderContext(db, settings);
    if (!context) return Response.json({ ok: true, ready: false }, { headers: NO_STORE });
    return Response.json(
      { ok: true, ready: true, cups: normalizeCups(member.coffeeCups), size: context.size, categoryIds: context.categoryIds },
      { headers: NO_STORE }
    );
  } catch {
    return Response.json({ ok: false, ready: false }, { status: 500, headers: NO_STORE });
  }
}
