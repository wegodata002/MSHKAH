import { isOpenAt, localDateOf, localToDate } from "@/lib/fulfillment/availability";
import type { OpeningHours } from "@/lib/settings/opening-hours";
import { toMillis } from "@/lib/print-jobs/time";
import { AGENT_ONLINE_MS, type PrintAgentHeartbeat, type PrintJob } from "@/lib/print-jobs/types";

/**
 * Printing problems shown on the admin and staff screens (and in the outage email). Pure: the jobs,
 * the agent's last heartbeat, the opening hours and the time are passed in.
 *
 * - failed: an order's receipt failed 3 times (job FAILED), in the last 12 hours, not marked handled
 * - late: an order's receipt waits (PENDING / PRINTING) more than 2 minutes since it was queued or retried
 * - printer_offline: the agent says the printer does not answer (opening hours only)
 * - agent_offline: no heartbeat for 90 s from the print computer (opening hours only; never when no
 *   agent was ever seen, so a setup without printing shows nothing)
 */

export const PRINT_ALERT_WINDOW_MS = 12 * 60 * 60 * 1000;
export const PRINT_LATE_MS = 2 * 60 * 1000;

/** Most serious first: the strip shows them in this order. */
export const PRINT_ALERT_KINDS = ["agent_offline", "printer_offline", "failed", "late"] as const;
export type PrintAlertKind = (typeof PRINT_ALERT_KINDS)[number];

export type PrintAlertOrder = {
  orderId: string;
  state: "failed" | "late";
  /** Failed jobs of this order (what "print again" sends again). */
  failedJobIds: string[];
};

export type PrintAlertState = {
  kinds: PrintAlertKind[];
  /** Orders with a failed receipt. */
  failedCount: number;
  /** Orders whose receipt waits more than 2 minutes (and none failed). */
  lateCount: number;
  orders: PrintAlertOrder[];
  /** "connection": the printer did not answer (timeout / refused); "other": anything else. */
  failureHint: "connection" | "other" | null;
  /** The last error text, for the admin (shown small, as is). */
  lastError: string | null;
};

export const NO_PRINT_ALERTS: PrintAlertState = {
  kinds: [],
  failedCount: 0,
  lateCount: 0,
  orders: [],
  failureHint: null,
  lastError: null,
};

/** An order receipt the alert counts: not a test print, still in the 12-hour window, not marked handled. */
function counted(job: PrintJob, now: number): job is PrintJob & { orderId: string } {
  if (job.type === "TEST" || !job.orderId || job.alertDismissedAt) return false;
  const created = toMillis(job.createdAt);
  return created != null && now - created <= PRINT_ALERT_WINDOW_MS;
}

function isLate(job: PrintJob, now: number): boolean {
  if (job.status !== "PENDING" && job.status !== "PRINTING") return false;
  const from = Math.max(toMillis(job.createdAt) ?? now, toMillis(job.retriedAt) ?? 0);
  return now - from > PRINT_LATE_MS;
}

export function failureHintOf(error: string | null | undefined): "connection" | "other" | null {
  if (!error) return null;
  return /timeout|timed out|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET|connect|socket/i.test(error)
    ? "connection"
    : "other";
}

export function evaluatePrintAlerts(input: {
  jobs: readonly PrintJob[];
  heartbeat: PrintAgentHeartbeat | null;
  /** Null: no weekly schedule stored, treated as always open. */
  openingHours: OpeningHours | null;
  now: number;
}): PrintAlertState {
  const { jobs, heartbeat, openingHours, now } = input;
  const byOrder = new Map<string, PrintAlertOrder>();
  let lastError: string | null = null;
  let lastErrorAt = -1;

  for (const job of jobs) {
    if (!counted(job, now)) continue;
    if (job.status === "FAILED") {
      const entry = byOrder.get(job.orderId);
      if (entry) {
        entry.state = "failed";
        entry.failedJobIds.push(job.id);
      } else {
        byOrder.set(job.orderId, { orderId: job.orderId, state: "failed", failedJobIds: [job.id] });
      }
      const at = toMillis(job.createdAt) ?? 0;
      if (job.lastError && at > lastErrorAt) {
        lastError = job.lastError;
        lastErrorAt = at;
      }
    } else if (isLate(job, now) && !byOrder.has(job.orderId)) {
      byOrder.set(job.orderId, { orderId: job.orderId, state: "late", failedJobIds: [] });
    }
  }

  const orders = [...byOrder.values()];
  const failedCount = orders.filter((o) => o.state === "failed").length;
  const lateCount = orders.length - failedCount;

  const open = openingHours ? isOpenAt(openingHours, new Date(now)) : true;
  const seen = toMillis(heartbeat?.lastSeenAt);
  const agentOffline = open && heartbeat != null && (seen == null || now - seen >= AGENT_ONLINE_MS);
  const printerOffline = open && !agentOffline && heartbeat?.printerConnectionStatus === "disconnected";

  const present: Record<PrintAlertKind, boolean> = {
    agent_offline: agentOffline,
    printer_offline: printerOffline,
    failed: failedCount > 0,
    late: lateCount > 0,
  };

  return {
    kinds: PRINT_ALERT_KINDS.filter((kind) => present[kind]),
    failedCount,
    lateCount,
    orders,
    failureHint: failureHintOf(lastError),
    lastError,
  };
}

/** Midnight (Asia/Jerusalem) of the day of `now`. */
export function startOfBusinessDay(now: number): number {
  return localToDate(localDateOf(new Date(now)), 0).getTime();
}

/**
 * The failed jobs "try again" sends again: order receipts from the last 12 hours, not marked handled;
 * only one order's when `orderId` is given; only today's when `todayOnly` (the staff screen).
 */
export function retryableJobIds(
  jobs: readonly PrintJob[],
  now: number,
  options: { orderId?: string; todayOnly?: boolean } = {}
): string[] {
  const dayStart = options.todayOnly ? startOfBusinessDay(now) : -Infinity;
  return jobs
    .filter((job) => counted(job, now) && job.status === "FAILED")
    .filter((job) => !options.orderId || job.orderId === options.orderId)
    .filter((job) => (toMillis(job.createdAt) ?? 0) >= dayStart)
    .map((job) => job.id);
}

/**
 * Sound once per problem: the kinds that just appeared (not in the last known set). A kind that went
 * away and comes back counts as a new problem.
 */
export function newAlertKinds(previous: readonly string[] | null, current: readonly PrintAlertKind[]): PrintAlertKind[] {
  const before = new Set(previous ?? []);
  return current.filter((kind) => !before.has(kind));
}

/** The stored outage (`printAlerts/current`), for one email per outage. Times in ms. */
export type PrintOutage = {
  active: boolean;
  startedAt: number | null;
  kinds: PrintAlertKind[];
  emailStatus: "SENDING" | "SENT" | "FAILED" | null;
  emailClaimedAt: number | null;
  resolvedAt: number | null;
};

/** The email waits until a problem was seen on two checks at least 4 minutes apart (no email for a blip). */
export const PRINT_EMAIL_AFTER_MS = 4 * 60 * 1000;
const STALE_SENDING_MS = 2 * 60 * 1000;

/**
 * One step of the outage record on each scheduled check (every 5 minutes): start it, claim the email
 * once, or close it when printing works again. `patch` null = nothing to write.
 */
export function outageStep(
  current: PrintOutage | null,
  kinds: readonly PrintAlertKind[],
  now: number
): { patch: Partial<PrintOutage> | null; send: boolean } {
  if (kinds.length === 0) {
    return current?.active ? { patch: { active: false, resolvedAt: now }, send: false } : { patch: null, send: false };
  }
  if (!current?.active || current.startedAt == null) {
    return {
      patch: { active: true, startedAt: now, kinds: [...kinds], emailStatus: null, emailClaimedAt: null, resolvedAt: null },
      send: false,
    };
  }
  if (current.emailStatus === "SENT") return { patch: null, send: false };
  if (now - current.startedAt < PRINT_EMAIL_AFTER_MS) return { patch: null, send: false };
  if (current.emailStatus === "SENDING" && current.emailClaimedAt != null && now - current.emailClaimedAt < STALE_SENDING_MS) {
    return { patch: null, send: false };
  }
  return { patch: { emailStatus: "SENDING", emailClaimedAt: now, kinds: [...kinds] }, send: true };
}
