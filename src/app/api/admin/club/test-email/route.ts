import { NextRequest } from "next/server";
import { requireAdminOnly } from "@/lib/auth/verify-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { sendMishkahEmail } from "@/lib/email/send";
import { clubEmailLocale } from "@/lib/email/loyalty-templates";
import { readLoyaltySettings } from "@/lib/loyalty/admin/members";
import { renderWelcomeTestEmail } from "@/lib/loyalty/welcome";

export const runtime = "nodejs";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Preview the welcome email by sending a copy to an admin-provided address.
 * The spec is explicit: a template test MUST NOT create a membership, charge,
 * coupon or ledger entry. Settings are only read; we only call `sendMishkahEmail` here.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdminOnly(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as { to?: string; locale?: string } | null;
  const to = body?.to?.trim();
  if (!to || !EMAIL_REGEX.test(to)) {
    return Response.json({ error: "INVALID_EMAIL", code: "INVALID_EMAIL" }, { status: 400 });
  }
  const settings = await readLoyaltySettings(getAdminDb());
  const content = renderWelcomeTestEmail(settings, clubEmailLocale(body?.locale), new Date());
  const result = await sendMishkahEmail({
    to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    kind: "test",
  });
  if (!result.ok) {
    return Response.json({ error: result.error ?? "EMAIL_FAILED", code: "EMAIL_FAILED" }, { status: 502 });
  }
  return Response.json({ ok: true, messageId: result.messageId });
}
