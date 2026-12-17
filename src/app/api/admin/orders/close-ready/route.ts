import { NextRequest } from "next/server";
import { requireAdminOnly } from "@/lib/auth/verify-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { closeReadyOrders, listCloseReady } from "@/lib/orders/admin/close-ready";
import { CLOSE_READY_LIMIT } from "@/lib/orders/close-ready";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
const ID = /^[A-Za-z0-9]{8,64}$/;

/**
 * Admin → Orders → "Close ready orders" — the admin only (role Admin).
 * POST { action: "preview" } → { toClose, unpaid }: every order still ready, any day.
 * POST { action: "close", orderIds } → closes the paid ones as delivered (each checked again here)
 * and logs the close (who, when, how many).
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdminOnly(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as { action?: unknown; orderIds?: unknown } | null;
  try {
    const db = getAdminDb();
    if (body?.action === "preview") {
      const preview = await listCloseReady(db);
      return Response.json({ ok: true, ...preview }, { headers: NO_STORE });
    }
    if (
      body?.action === "close" &&
      Array.isArray(body.orderIds) &&
      body.orderIds.length > 0 &&
      body.orderIds.length <= CLOSE_READY_LIMIT &&
      body.orderIds.every((id) => typeof id === "string" && ID.test(id))
    ) {
      const result = await closeReadyOrders(db, {
        orderIds: body.orderIds as string[],
        actor: { uid: auth.uid, email: auth.email ?? "", name: auth.displayName ?? "" },
      });
      return Response.json(result, { headers: NO_STORE });
    }
    return Response.json({ ok: false, code: "INVALID" }, { status: 400, headers: NO_STORE });
  } catch (error) {
    console.error("[admin/orders/close-ready] failed:", error instanceof Error ? error.message : error);
    return Response.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}
