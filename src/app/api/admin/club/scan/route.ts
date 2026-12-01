import { NextRequest } from "next/server";
import { requireStaff } from "@/lib/auth/verify-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { scanMember, type ScanBody } from "@/lib/loyalty/admin/counter-actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Staff scan screen: find a member by the scanned card link (signed) or a typed member number.
 * Answers only the name, member number and a masked email (no points, no full email).
 */
export async function POST(request: NextRequest) {
  const auth = await requireStaff(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as ScanBody;
  try {
    const answer = await scanMember(getAdminDb(), body, { uid: auth.uid, name: auth.displayName || auth.email, role: auth.role });
    return Response.json(answer.body, { status: answer.status });
  } catch (error) {
    console.error("[loyalty] scan failed", { message: error instanceof Error ? error.message : String(error) });
    return Response.json({ ok: false, reason: "server_error" }, { status: 500 });
  }
}
