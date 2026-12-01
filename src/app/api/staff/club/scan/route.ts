import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { readWaiterContext } from "@/lib/waiter/admin/context";
import { consumeRateLimit, rateLimitKey } from "@/lib/loyalty/admin/rate-limit";
import { scanMember, type ScanBody } from "@/lib/loyalty/admin/counter-actions";
import { deviceClubActor, STAFF_CLUB_LIMIT } from "@/lib/staff/admin/club-actor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/** Staff screen → scan a club card: the same answer as the admin's scan page, for a joined device only. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as ScanBody;
  try {
    const db = getAdminDb();
    const ctx = await readWaiterContext(db, request);
    if (!ctx) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
    const bucket = await consumeRateLimit(db, { key: rateLimitKey(["staff-club", ctx.device.id]), ...STAFF_CLUB_LIMIT });
    if (!bucket.ok) return NextResponse.json({ ok: false, reason: "throttled" }, { status: 429, headers: NO_STORE });
    const answer = await scanMember(db, body, deviceClubActor(ctx));
    return NextResponse.json(answer.body, { status: answer.status, headers: NO_STORE });
  } catch (error) {
    console.error("[staff/club/scan] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
