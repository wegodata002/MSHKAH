import { NextRequest } from "next/server";
import { requireAdminOnly } from "@/lib/auth/verify-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { cancelUnfinishedAttempts, type CancelUnfinishedItem } from "@/lib/orders/admin/cancel-unfinished";
import { isDay } from "@/lib/orders/list-filters";
import { BULK_CANCEL_LIMIT, type BulkCancelRule } from "@/lib/orders/unfinished-payments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "cache-control": "no-store" };
const ID = /^[A-Za-z0-9]{8,64}$/;
const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

function readRule(value: unknown): BulkCancelRule | null {
  const rule = value as { kind?: unknown; day?: unknown } | null;
  if (rule?.kind === "paidElsewhere") return { kind: "paidElsewhere" };
  if (rule?.kind === "before" && typeof rule.day === "string" && isDay(rule.day)) return { kind: "before", day: rule.day };
  return null;
}

function readItems(value: unknown): CancelUnfinishedItem[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > BULK_CANCEL_LIMIT) return null;
  const items: CancelUnfinishedItem[] = [];
  for (const raw of value as ({ id?: unknown; paidOrderId?: unknown } | null)[]) {
    if (!isId(raw?.id) || (raw.paidOrderId !== undefined && !isId(raw.paidOrderId))) return null;
    items.push({ id: raw.id, ...(raw.paidOrderId ? { paidOrderId: raw.paidOrderId } : {}) });
  }
  return items;
}

/**
 * Admin → Reports → "Unfinished payment attempts" → bulk cancel — the admin only (role Admin).
 * POST { rule: { kind: "before", day } | { kind: "paidElsewhere" }, items: [{ id, paidOrderId? }] } →
 * cancels the attempts the manager saw and confirmed (each checked again here) and logs it.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdminOnly(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as { rule?: unknown; items?: unknown } | null;
  const rule = readRule(body?.rule);
  const items = readItems(body?.items);
  if (!rule || !items) return Response.json({ ok: false, code: "INVALID" }, { status: 400, headers: NO_STORE });
  try {
    const result = await cancelUnfinishedAttempts(getAdminDb(), {
      rule,
      items,
      actor: { uid: auth.uid, email: auth.email ?? "", name: auth.displayName ?? "" },
    });
    return Response.json(result, { headers: NO_STORE });
  } catch (error) {
    console.error("[admin/orders/cancel-unfinished] failed:", error instanceof Error ? error.message : error);
    return Response.json({ ok: false, code: "UNAVAILABLE" }, { status: 500, headers: NO_STORE });
  }
}
