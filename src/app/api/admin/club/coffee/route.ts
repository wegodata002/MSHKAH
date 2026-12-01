import { NextRequest } from "next/server";
import { requireStaff } from "@/lib/auth/verify-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { counterAction, type CounterBody } from "@/lib/loyalty/admin/counter-actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Counter actions on a member card, staff only (Admin / Manager / Employee): add cups, redeem the
 * free cup, mark the 10% code used, undo the last action. Answers with the updated card.
 */
export async function POST(request: NextRequest) {
  const auth = await requireStaff(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as CounterBody;
  try {
    const answer = await counterAction(getAdminDb(), body, { uid: auth.uid, name: auth.displayName || auth.email, role: auth.role });
    return Response.json(answer.body, { status: answer.status });
  } catch (error) {
    console.error("[loyalty] coffee action failed", { message: error instanceof Error ? error.message : String(error) });
    return Response.json({ ok: false, reason: "server_error" }, { status: 500 });
  }
}
