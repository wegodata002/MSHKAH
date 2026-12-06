import { getAdminDb } from "@/lib/firebase/admin";
import { loadFulfillmentContext } from "@/lib/orders/server-context";
import { getLatestHeartbeat } from "@/lib/print-jobs/heartbeat";
import { dismissPrintJobAlert, listPrintJobsSince, retryFailedPrintJob } from "@/lib/print-jobs/jobs";
import {
  evaluatePrintAlerts,
  PRINT_ALERT_WINDOW_MS,
  retryableJobIds,
  type PrintAlertState,
} from "@/lib/print-jobs/alerts";
import type { PrintJob } from "@/lib/print-jobs/types";

/**
 * Server side of the print alert: one check reads the agent's heartbeat (1), the store settings (1)
 * and the print jobs of the last 12 hours.
 */
export async function loadPrintAlerts(now = Date.now()): Promise<{ state: PrintAlertState; jobs: PrintJob[] }> {
  const [jobs, heartbeat, context] = await Promise.all([
    listPrintJobsSince(now - PRINT_ALERT_WINDOW_MS),
    getLatestHeartbeat(),
    loadFulfillmentContext(getAdminDb()),
  ]);
  return { state: evaluatePrintAlerts({ jobs, heartbeat, openingHours: context.openingHours, now }), jobs };
}

/** Sends failed receipts again (all, or one order's). Each job once, even on two quick taps. */
export async function retryPrintAlerts(options: { orderId?: string; todayOnly?: boolean } = {}): Promise<number> {
  const now = Date.now();
  const jobs = await listPrintJobsSince(now - PRINT_ALERT_WINDOW_MS);
  const ids = retryableJobIds(jobs, now, options);
  const results = await Promise.all(ids.map((id) => retryFailedPrintJob(id)));
  return results.filter((r) => r.status === "created").length;
}

/** "Printed another way": every failed receipt of the order stops raising the alert. */
export async function dismissOrderPrintAlert(orderId: string, by: string): Promise<number> {
  const now = Date.now();
  const jobs = await listPrintJobsSince(now - PRINT_ALERT_WINDOW_MS);
  const ids = retryableJobIds(jobs, now, { orderId });
  const results = await Promise.all(ids.map((id) => dismissPrintJobAlert(id, by)));
  return results.filter(Boolean).length;
}
