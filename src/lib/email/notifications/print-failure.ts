import { getAdminDb } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { getPortalAdminPageUrl } from "@/lib/email/config";
import { sendPrintFailureEmail } from "@/lib/email/send";
import { loadPrintAlerts } from "@/lib/print-jobs/alerts-server";
import { outageStep, PRINT_ALERT_KINDS, type PrintAlertKind, type PrintOutage } from "@/lib/print-jobs/alerts";

/**
 * Scheduled check (the check-overdue cron, every 5 minutes): one email to the owner per printing
 * outage, only when Settings → "Email when printing fails" is on (off by default). With the switch
 * off nothing is read beyond the settings, and nothing is written.
 */

function readOutage(data: FirebaseFirestore.DocumentData | undefined): PrintOutage | null {
  if (!data) return null;
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  return {
    active: data.active === true,
    startedAt: num(data.startedAt),
    kinds: Array.isArray(data.kinds)
      ? (data.kinds.filter((k: unknown) => (PRINT_ALERT_KINDS as readonly unknown[]).includes(k)) as PrintAlertKind[])
      : [],
    emailStatus: data.emailStatus === "SENDING" || data.emailStatus === "SENT" || data.emailStatus === "FAILED" ? data.emailStatus : null,
    emailClaimedAt: num(data.emailClaimedAt),
    resolvedAt: num(data.resolvedAt),
  };
}

export async function checkPrintFailureAlert(options: { dryRun?: boolean } = {}) {
  const db = getAdminDb();
  const settings = await db.collection(COLLECTIONS.settings).doc("app").get();
  if (settings.data()?.printFailureEmail !== true) return { status: "disabled" as const };

  const now = Date.now();
  const { state } = await loadPrintAlerts(now);
  if (options.dryRun) return { status: "dry_run" as const, kinds: state.kinds };

  const ref = db.collection(COLLECTIONS.printAlerts).doc("current");
  const step = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = readOutage(snap.data());
    const next = outageStep(current, state.kinds, now);
    if (next.patch) tx.set(ref, next.patch, { merge: true });
    return { ...next, startedAt: next.patch?.startedAt ?? current?.startedAt ?? now };
  });
  if (!step.send) return { status: step.patch ? ("updated" as const) : ("unchanged" as const), kinds: state.kinds };

  // Order numbers of the failed receipts (at most 10 reads).
  const failedIds = state.orders.filter((o) => o.state === "failed").slice(0, 10).map((o) => o.orderId);
  const snaps = failedIds.length ? await db.getAll(...failedIds.map((id) => db.collection(COLLECTIONS.orders).doc(id))) : [];
  const orderNumbers = snaps.map((s) => (typeof s.data()?.orderNumber === "string" ? (s.data()!.orderNumber as string) : s.id));

  const result = await sendPrintFailureEmail({
    kinds: state.kinds,
    failedCount: state.failedCount,
    lateCount: state.lateCount,
    orderNumbers,
    lastError: state.lastError,
    startedAt: new Date(step.startedAt).toISOString(),
    printerUrl: getPortalAdminPageUrl("printer"),
  });
  await ref.set({ emailStatus: result.ok ? "SENT" : "FAILED", emailSentAt: result.ok ? Date.now() : null }, { merge: true });
  return { status: result.ok ? ("sent" as const) : ("send_failed" as const), kinds: state.kinds };
}
