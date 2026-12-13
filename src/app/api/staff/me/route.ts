import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { readStaffSession, signStaffSession, STAFF_COOKIE_NAME, STAFF_SESSION_TTL_SECONDS, staffCookieOptions } from "@/lib/staff/session";
import { DEVICE_COOKIE_NAME, deviceCookieOptions } from "@/lib/staff/device";
import { readStaffMember } from "@/lib/staff/admin/store";
import { readStaffDevice } from "@/lib/staff/admin/devices";
import { shouldRenewSignIn } from "@/lib/staff/renewal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Who is signed in to /staff: a staff member with a personal code ({ member }), and / or a cafe
 * device that joined with the staff QR ({ device }); 401 when neither. An ended sign-in also clears
 * its cookie. A sign-in more than a day old is renewed here to 90 days from now (the staff screens
 * ask again when opened, when they come back into view and every few hours), so a courier or a
 * device in use never has to sign in again; 90 days with no use and it ends.
 */
export async function GET(request: NextRequest) {
  const memberCookie = request.cookies.get(STAFF_COOKIE_NAME)?.value;
  const deviceCookie = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
  if (!memberCookie && !deviceCookie) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
  try {
    const db = getAdminDb();
    const now = new Date();
    const member = memberCookie ? await readStaffMember(db, memberCookie) : null;
    const device = deviceCookie ? await readStaffDevice(db, deviceCookie, now, { renew: true }) : null;
    if (!member && !device) {
      const response = NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
      if (memberCookie) response.cookies.set({ ...staffCookieOptions(0), value: "" });
      if (deviceCookie) response.cookies.set({ ...deviceCookieOptions(0), value: "" });
      return response;
    }
    const response = NextResponse.json(
      {
        ok: true,
        ...(member ? { member: { name: member.name, role: member.role, worksToday: member.worksToday } } : {}),
        ...(device ? { device: { name: device.name, ownerName: device.ownerName, ownerSet: device.ownerSet } } : {}),
      },
      { headers: NO_STORE }
    );
    if (member) {
      const session = readStaffSession(memberCookie, now.getTime());
      if (session && shouldRenewSignIn(session.expiresAt, STAFF_SESSION_TTL_SECONDS, now.getTime())) {
        const renewed = signStaffSession({ staffId: session.staffId, sessionVersion: session.sessionVersion, now: now.getTime() });
        response.cookies.set({ ...staffCookieOptions(renewed.maxAgeSeconds), value: renewed.value });
      }
    } else if (memberCookie) {
      response.cookies.set({ ...staffCookieOptions(0), value: "" });
    }
    if (device?.renewal) response.cookies.set({ ...deviceCookieOptions(device.renewal.maxAgeSeconds), value: device.renewal.value });
    else if (deviceCookie && !device) response.cookies.set({ ...deviceCookieOptions(0), value: "" });
    return response;
  } catch (error) {
    console.error("[staff/me] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}
