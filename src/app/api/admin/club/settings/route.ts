import { NextRequest } from "next/server";
import { requireAdminOnly } from "@/lib/auth/verify-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { readLoyaltySettings, writeLoyaltySettings } from "@/lib/loyalty/admin/members";
import { welcomeGiftError } from "@/lib/loyalty/gift";
import { COFFEE_CUPS_LIMITS } from "@/lib/loyalty/coffee";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const auth = await requireAdminOnly(request);
  if (auth instanceof Response) return auth;
  const settings = await readLoyaltySettings(getAdminDb());
  return Response.json({ ok: true, settings });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminOnly(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as { patch?: Record<string, unknown> } | null;
  if (!body?.patch) {
    return Response.json({ error: "PATCH_REQUIRED", code: "VALIDATION" }, { status: 400 });
  }
  // Welcome gift and coffee card: a value out of range is refused (not silently replaced by the default).
  const db = getAdminDb();
  const p = body.patch;
  if (["welcomeGiftType", "welcomeGiftValue", "welcomeGiftDays", "welcomeGiftMinOrder"].some((k) => k in p)) {
    const current = await readLoyaltySettings(db);
    const error = welcomeGiftError({
      type: p.welcomeGiftType ?? current.welcomeGiftType,
      value: p.welcomeGiftValue ?? current.welcomeGiftValue,
      days: p.welcomeGiftDays ?? current.welcomeGiftDays,
      minOrder: p.welcomeGiftMinOrder ?? current.welcomeGiftMinOrder,
    });
    if (error) return Response.json({ error: "WELCOME_GIFT", code: "VALIDATION", field: error }, { status: 400 });
  }
  if ("coffeeCupsForGift" in p) {
    const n = Number(p.coffeeCupsForGift);
    if (!Number.isInteger(n) || n < COFFEE_CUPS_LIMITS.min || n > COFFEE_CUPS_LIMITS.max) return Response.json({ error: "COFFEE_CUPS", code: "VALIDATION" }, { status: 400 });
  }
  // Joining is free: a join fee can't be set (an old value in the database is never read).
  delete p.joinFeeMinor;
  const settings = await writeLoyaltySettings(db, p, auth.email);
  return Response.json({ ok: true, settings });
}
