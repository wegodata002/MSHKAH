import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { readWaiterContext } from "@/lib/waiter/admin/context";
import { loadPrintAlerts, retryPrintAlerts } from "@/lib/print-jobs/alerts-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
const ID = /^[A-Za-z0-9_-]{4,128}$/;

/** Staff screen (tables + today's orders): is printing working? For a device that joined with the staff QR. */
export async function GET(request: NextRequest) {
  try {
    const ctx = await readWaiterContext(getAdminDb(), request);
    if (!ctx) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
    const { state } = await loadPrintAlerts();
    return NextResponse.json({ ok: true, alert: state }, { headers: NO_STORE });
  } catch (error) {
    console.error("[print-alerts] staff check failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}

/** POST { action: "retry" } or { action: "retry", orderId } — today's failed receipts only. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { action?: unknown; orderId?: unknown } | null;
  const orderId = typeof body?.orderId === "string" && ID.test(body.orderId) ? body.orderId : undefined;
  try {
    const ctx = await readWaiterContext(getAdminDb(), request);
    if (!ctx) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
    if (body?.action !== "retry" || (body?.orderId != null && !orderId)) {
      return NextResponse.json({ ok: false, code: "INVALID" }, { status: 400, headers: NO_STORE });
    }
    const count = await retryPrintAlerts({ orderId, todayOnly: true });
    const { state } = await loadPrintAlerts();
    return NextResponse.json({ ok: true, count, alert: state }, { headers: NO_STORE });
  } catch (error) {
    console.error("[print-alerts] staff action failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}
