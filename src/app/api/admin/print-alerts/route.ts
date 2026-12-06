import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/verify-admin";
import { dismissOrderPrintAlert, loadPrintAlerts, retryPrintAlerts } from "@/lib/print-jobs/alerts-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
const ID = /^[A-Za-z0-9_-]{4,128}$/;

/** Admin (every page): is printing working? Checked every minute while an admin page is open. */
export async function GET(request: NextRequest) {
  const auth = await requireStaff(request);
  if (auth instanceof Response) return auth;
  try {
    const { state } = await loadPrintAlerts();
    return NextResponse.json({ ok: true, alert: state }, { headers: NO_STORE });
  } catch (error) {
    console.error("[print-alerts] admin check failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}

/**
 * POST { action: "retry" } — failed receipts of the last 12 hours, again;
 * { action: "retry", orderId } — one order's; { action: "dismiss", orderId } — printed another way.
 */
export async function POST(request: NextRequest) {
  const auth = await requireStaff(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as { action?: unknown; orderId?: unknown } | null;
  const orderId = typeof body?.orderId === "string" && ID.test(body.orderId) ? body.orderId : undefined;
  const action = body?.action;
  if ((action !== "retry" && action !== "dismiss") || (action === "dismiss" && !orderId) || (body?.orderId != null && !orderId)) {
    return NextResponse.json({ ok: false, code: "INVALID" }, { status: 400, headers: NO_STORE });
  }
  try {
    const count =
      action === "retry"
        ? await retryPrintAlerts({ orderId })
        : await dismissOrderPrintAlert(orderId!, auth.email || auth.uid);
    const { state } = await loadPrintAlerts();
    return NextResponse.json({ ok: true, count, alert: state }, { headers: NO_STORE });
  } catch (error) {
    console.error("[print-alerts] admin action failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}
