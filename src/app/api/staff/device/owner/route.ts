import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { DEVICE_COOKIE_NAME } from "@/lib/staff/device";
import { listDeviceOwners, readStaffDevice, setDeviceOwner } from "@/lib/staff/admin/devices";
import { cleanOwnerName } from "@/lib/staff/device-owner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * "Whose phone is this?" on a device that joined with the staff QR (that device only).
 * GET → names already given on other devices (suggestions). POST { ownerName: string | null } →
 * the worker's name (the device takes it) or null = a shared cafe device.
 */
export async function GET(request: NextRequest) {
  try {
    const db = getAdminDb();
    const device = await readStaffDevice(db, request.cookies.get(DEVICE_COOKIE_NAME)?.value);
    if (!device) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
    return NextResponse.json(
      { ok: true, owners: await listDeviceOwners(db), current: { name: device.name, ownerName: device.ownerName, ownerSet: device.ownerSet } },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error("[staff/device/owner] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { ownerName?: unknown } | null;
  const shared = body !== null && body.ownerName === null;
  const ownerName = shared ? null : cleanOwnerName(body?.ownerName);
  if (!shared && !ownerName) return NextResponse.json({ ok: false, code: "NAME" }, { status: 400, headers: NO_STORE });
  try {
    const db = getAdminDb();
    const device = await readStaffDevice(db, request.cookies.get(DEVICE_COOKIE_NAME)?.value);
    if (!device) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
    const result = await setDeviceOwner(db, { deviceId: device.id, ownerName });
    if (!result.ok) {
      const status = result.code === "NAME" ? 400 : 401;
      return NextResponse.json({ ok: false, code: result.code }, { status, headers: NO_STORE });
    }
    return NextResponse.json(
      { ok: true, device: { name: result.device.name, ownerName: result.device.ownerName, ownerSet: result.device.ownerSet } },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error("[staff/device/owner] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}
