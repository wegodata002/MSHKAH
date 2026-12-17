import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { actorFor, readWaiterContext } from "@/lib/waiter/admin/context";
import { actOnPickup, listTodayStaffOrders } from "@/lib/staff/admin/today-orders";
import { applyStaffDeliveryAction } from "@/lib/couriers/admin/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
const ID = /^[A-Za-z0-9]{8,64}$/;

/**
 * Staff screen → "Today's orders" (every 10 seconds): today's orders of every type, for a device
 * that joined with the staff QR only. Table actions go through /api/staff/tables.
 */
export async function GET(request: NextRequest) {
  try {
    const db = getAdminDb();
    const ctx = await readWaiterContext(db, request);
    if (!ctx) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
    const orders = await listTodayStaffOrders(db);
    return NextResponse.json({ ok: true, orders }, { headers: NO_STORE });
  } catch (error) {
    console.error("[staff/orders] list failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}

/**
 * Pickup orders: { action: "ready", orderId, paidWith?: "cash" | "card" } (a site card order never paid:
 * only with a counter payment), { action: "picked_up", orderId, paidWith?: "cash" | "card" | "none" }
 * (from any stage; an unpaid order: how it was settled at hand-over) or { action: "paid", orderId,
 * paidWith: "cash" | "card" }.
 * Delivery orders: { action: "out" | "delivered", orderId, paidWith?: "cash" | "card" } (money taken at
 * the door, needed on "delivered" for an unpaid cash order) — any delivery, with or without a courier.
 * Recorded under the device's name.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { action?: unknown; orderId?: unknown; paidWith?: unknown } | null;
  const action = body?.action;
  const paidWith = body?.paidWith;
  const counterOrNone = paidWith === undefined || paidWith === "cash" || paidWith === "card";
  const validId = typeof body?.orderId === "string" && ID.test(body.orderId);
  const delivery = validId && (action === "out" || action === "delivered") && counterOrNone;
  const valid =
    validId &&
    ((action === "ready" && counterOrNone) ||
      (action === "picked_up" && (counterOrNone || paidWith === "none")) ||
      (action === "paid" && (paidWith === "cash" || paidWith === "card")));
  try {
    const db = getAdminDb();
    const ctx = await readWaiterContext(db, request);
    if (!ctx) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE });
    if (delivery) {
      const result = await applyStaffDeliveryAction(db, {
        orderId: body!.orderId as string,
        action: action as "out" | "delivered",
        paidWith: paidWith === "cash" || paidWith === "card" ? paidWith : null,
        actor: actorFor(ctx),
      });
      const status = result.ok ? 200 : result.code === "ORDER_NOT_FOUND" ? 404 : result.code === "PAYMENT_REQUIRED" ? 400 : 409;
      return NextResponse.json(result, { status, headers: NO_STORE });
    }
    if (!valid) return NextResponse.json({ ok: false, code: "INVALID" }, { status: 400, headers: NO_STORE });
    const result = await actOnPickup(db, {
      orderId: body!.orderId as string,
      action: action as "ready" | "picked_up" | "paid",
      actor: actorFor(ctx),
      paidWith: paidWith === "card" || paidWith === "cash" || paidWith === "none" ? paidWith : undefined,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 409, headers: NO_STORE });
  } catch (error) {
    console.error("[staff/orders] action failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}
