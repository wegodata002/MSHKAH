import type { Firestore } from "firebase-admin/firestore";
import {
  addCoffeeCups,
  findMemberForScan,
  redeemCoffeeGift,
  redeemCouponAtCounter,
  scanSummary,
  undoCoffeeEntry,
  type StaffActor,
} from "@/lib/loyalty/admin/coffee";

/**
 * The club card at the counter — shared by the admin's scan page and the staff screen, so both do
 * exactly the same: find a member, then add cups / the free cup / mark the 10% code used / undo the
 * last action. Who did it (`actor`) comes from the caller's sign-in, never from the body.
 */

export type ScanBody = { qr?: unknown; memberNumber?: unknown; memberId?: unknown } | null;
export type CounterBody = {
  memberId?: unknown;
  action?: unknown;
  count?: unknown;
  requestId?: unknown;
  confirm?: unknown;
  code?: unknown;
  entryId?: unknown;
} | null;

export type CounterAnswer = { status: number; body: Record<string, unknown> };

export async function scanMember(db: Firestore, body: ScanBody, actor: StaffActor, now = new Date()): Promise<CounterAnswer> {
  let memberId = typeof body?.memberId === "string" ? body.memberId : "";
  if (!memberId) {
    const member = await findMemberForScan(db, {
      qr: typeof body?.qr === "string" ? body.qr.slice(0, 500) : undefined,
      memberNumber: typeof body?.memberNumber === "string" ? body.memberNumber.slice(0, 40) : undefined,
    });
    if (!member) return { status: 404, body: { ok: false, reason: "not_found" } };
    memberId = member.id;
  }
  const summary = await scanSummary(db, memberId, actor, now);
  if (!summary) return { status: 404, body: { ok: false, reason: "not_found" } };
  return { status: 200, body: { ok: true, summary } };
}

export async function counterAction(db: Firestore, body: CounterBody, actor: StaffActor, now = new Date()): Promise<CounterAnswer> {
  const memberId = typeof body?.memberId === "string" ? body.memberId : "";
  const action = body?.action;
  if (!memberId || (action !== "add" && action !== "gift" && action !== "coupon" && action !== "undo")) {
    return { status: 400, body: { ok: false, reason: "bad_request" } };
  }
  const requestId = typeof body?.requestId === "string" ? body.requestId : "";
  const result =
    action === "add"
      ? await addCoffeeCups(db, { memberId, count: Number(body?.count), requestId, confirm: body?.confirm === true, actor, now })
      : action === "gift"
        ? await redeemCoffeeGift(db, { memberId, requestId, actor, now })
        : action === "coupon"
          ? await redeemCouponAtCounter(db, { memberId, code: String(body?.code ?? ""), requestId, actor, now })
          : await undoCoffeeEntry(db, { memberId, entryId: String(body?.entryId ?? ""), actor, now });
  const summary = await scanSummary(db, memberId, actor, new Date());
  return { status: result.ok ? 200 : 409, body: { ...result, summary } };
}
