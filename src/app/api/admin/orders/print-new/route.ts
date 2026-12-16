import { NextRequest } from "next/server";
import { requireStaff } from "@/lib/auth/verify-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { enqueueNewOrderPrintJob } from "@/lib/print-jobs/jobs";
import { shouldPrintSiteCardNow } from "@/lib/orders/payment-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A site card order prints when its card payment goes through. Paid at the counter instead, or
 * "prepared anyway" in the admin, it prints now — once (the job id is unique per order). Checked
 * here from the stored order, never trusted from the browser; any other order: nothing to do.
 */
export async function POST(request: NextRequest) {
  const auth = await requireStaff(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as { orderId?: unknown } | null;
  const orderId = typeof body?.orderId === "string" ? body.orderId.trim() : "";
  if (!/^[A-Za-z0-9]{8,64}$/.test(orderId)) return Response.json({ ok: false, code: "ORDER_REQUIRED" }, { status: 400 });

  const snap = await getAdminDb().collection(COLLECTIONS.orders).doc(orderId).get();
  if (!snap.exists) return Response.json({ ok: false, code: "ORDER_NOT_FOUND" }, { status: 404 });
  if (!shouldPrintSiteCardNow(snap.data() ?? {})) return Response.json({ ok: true, status: "skipped" });
  try {
    const result = await enqueueNewOrderPrintJob(orderId, { ignoreAutoPrintGate: true });
    return Response.json({ ok: true, status: result.status });
  } catch (error) {
    console.error("[admin/orders/print-new] failed:", error instanceof Error ? error.message : error);
    return Response.json({ ok: false, code: "PRINT_FAILED" }, { status: 500 });
  }
}
