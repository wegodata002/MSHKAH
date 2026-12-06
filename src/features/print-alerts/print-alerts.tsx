"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Loader2, Printer, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useT } from "@/components/providers/locale-provider";
import { useAuthFetch } from "@/lib/auth/auth-fetch";
import { useAdminPath } from "@/hooks/useAdminPath";
import { useStaffPolling, useWorkAlerts } from "@/features/staff/use-work-alerts";
import { newAlertKinds, type PrintAlertKind, type PrintAlertState } from "@/lib/print-jobs/alerts";
import { cn } from "@/lib/utils";

/**
 * "Printing does not work" on the admin (every page) and the staff screen: a red strip, a sound once
 * per problem, and a "not printed" tag on the order. Works while the screen is open: checked every
 * minute (every 2 minutes while the tab is hidden). The strip goes away by itself once printing works.
 */

/** Seen: every minute; hidden: every 2 minutes. */
export const PRINT_ALERT_POLL_MS = 60_000;
export const PRINT_ALERT_POLL_HIDDEN_MS = 120_000;

type Mode = "admin" | "staff";
type Send = (input: string, init?: RequestInit) => Promise<Response>;

type PrintAlertsValue = {
  mode: Mode;
  alert: PrintAlertState | null;
  /** "all" or an order id while a request runs (the buttons stay locked until the answer). */
  busy: string | null;
  notice: "sent" | "failed" | null;
  retry: (orderId?: string) => Promise<void>;
  /** Admin only: "printed another way". */
  dismiss: ((orderId: string) => Promise<void>) | null;
};

const PrintAlertsContext = createContext<PrintAlertsValue | null>(null);

/** Problems already sounded on this device, kept across reloads (one sound per problem). */
const SOUNDED_KEY = "mishkat-print-alert-kinds";

function readSounded(mode: Mode): string[] | null {
  try {
    const raw = window.localStorage.getItem(`${SOUNDED_KEY}:${mode}`);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : null;
  } catch {
    return null;
  }
}

function writeSounded(mode: Mode, kinds: readonly PrintAlertKind[]) {
  try {
    window.localStorage.setItem(`${SOUNDED_KEY}:${mode}`, JSON.stringify(kinds));
  } catch {
    // kept for this visit only
  }
}

function PrintAlertsCore({ mode, send, notify, children }: { mode: Mode; send: Send; notify: () => void; children: ReactNode }) {
  const [alert, setAlert] = useState<PrintAlertState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<"sent" | "failed" | null>(null);
  const busyRef = useRef(false);
  const noticeTimer = useRef<number | undefined>(undefined);
  const url = mode === "admin" ? "/api/admin/print-alerts" : "/api/staff/print-alerts";

  const apply = useCallback(
    (next: PrintAlertState) => {
      const fresh = newAlertKinds(readSounded(mode), next.kinds);
      writeSounded(mode, next.kinds);
      if (fresh.length) notify();
      setAlert(next);
    },
    [mode, notify]
  );

  const load = useCallback(async () => {
    const res = await send(url, { cache: "no-store" });
    if (!res.ok) return; // signed out / offline: the screen itself shows that
    const json = (await res.json().catch(() => null)) as { ok?: boolean; alert?: PrintAlertState } | null;
    if (json?.ok && json.alert) apply(json.alert);
  }, [apply, send, url]);

  useStaffPolling(load, PRINT_ALERT_POLL_MS, PRINT_ALERT_POLL_HIDDEN_MS);

  const act = useCallback(
    async (key: string, body: Record<string, string>) => {
      // One request at a time: a second quick tap does nothing until the answer comes back.
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(key);
      window.clearTimeout(noticeTimer.current);
      let ok = false;
      try {
        const res = await send(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; alert?: PrintAlertState } | null;
        ok = res.ok && !!json?.ok;
        if (ok && json?.alert) {
          writeSounded(mode, json.alert.kinds);
          setAlert(json.alert);
        }
      } catch {
        ok = false;
      } finally {
        busyRef.current = false;
        setBusy(null);
      }
      setNotice(ok ? "sent" : "failed");
      noticeTimer.current = window.setTimeout(() => setNotice(null), 5000);
    },
    [mode, send, url]
  );

  const retry = useCallback((orderId?: string) => act(orderId ?? "all", orderId ? { action: "retry", orderId } : { action: "retry" }), [act]);
  const dismissAdmin = useCallback((orderId: string) => act(orderId, { action: "dismiss", orderId }), [act]);

  const value = useMemo<PrintAlertsValue>(
    () => ({ mode, alert, busy, notice, retry, dismiss: mode === "admin" ? dismissAdmin : null }),
    [alert, busy, dismissAdmin, mode, notice, retry]
  );
  return <PrintAlertsContext.Provider value={value}>{children}</PrintAlertsContext.Provider>;
}

/** Admin: signed-in user; its own sound (unlocked by the first tap on the page). */
export function AdminPrintAlertsProvider({ children }: { children: ReactNode }) {
  const authFetch = useAuthFetch();
  const { notify } = useWorkAlerts();
  const send = useCallback<Send>((input, init) => authFetch(input, init), [authFetch]);
  const sound = useCallback(() => notify(1), [notify]);
  return (
    <PrintAlertsCore mode="admin" send={send} notify={sound}>
      {children}
    </PrintAlertsCore>
  );
}

/** Staff screen: the device cookie; the screen's one sound (`notify` from its work alerts). */
export function StaffPrintAlertsProvider({ notify, children }: { notify: (count?: number) => void; children: ReactNode }) {
  const send = useCallback<Send>((input, init) => fetch(input, init), []);
  const sound = useCallback(() => notify(1), [notify]);
  return (
    <PrintAlertsCore mode="staff" send={send} notify={sound}>
      {children}
    </PrintAlertsCore>
  );
}

function kindLine(kind: PrintAlertKind, alert: PrintAlertState, t: ReturnType<typeof useT>): string {
  if (kind === "failed") {
    const base = t("printAlert.failed").replace("{count}", String(alert.failedCount));
    // The printer did not answer, and no "printer / computer off" line explains it already.
    const explained = alert.kinds.includes("agent_offline") || alert.kinds.includes("printer_offline");
    return alert.failureHint === "connection" && !explained ? `${base} ${t("printAlert.failed.connection")}` : base;
  }
  if (kind === "late") return t("printAlert.late").replace("{count}", String(alert.lateCount));
  return t(`printAlert.${kind}`);
}

/** The red strip: what is wrong in plain words, "try again" (when receipts failed), and on the admin the printer page. */
export function PrintAlertStrip({ className }: { className?: string }) {
  const t = useT();
  const ctx = useContext(PrintAlertsContext);
  const adminPath = useAdminPath();
  if (!ctx?.alert || ctx.alert.kinds.length === 0) {
    return ctx?.notice === "sent" ? (
      <p role="status" className={cn("flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white print:hidden", className)} data-print-alert-sent>
        <Check className="h-4 w-4 shrink-0" />
        {t("printAlert.sent")}
      </p>
    ) : null;
  }
  const { alert, busy, notice, retry, mode } = ctx;
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col gap-2 rounded-xl bg-red-600 px-3 py-2.5 text-white shadow-soft sm:flex-row sm:items-center sm:gap-3 dark:bg-red-700 print:hidden",
        className
      )}
      data-print-alert={alert.kinds.join(" ")}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0 text-sm">
          <p className="font-bold">{t("printAlert.title")}</p>
          {alert.kinds.map((kind) => (
            <p key={kind} data-print-alert-kind={kind}>
              {kindLine(kind, alert, t)}
            </p>
          ))}
          {notice === "failed" && <p className="font-semibold">{t("printAlert.actionFailed")}</p>}
          {notice === "sent" && <p className="font-semibold">{t("printAlert.sent")}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {alert.failedCount > 0 && (
          <button
            type="button"
            onClick={() => void retry()}
            disabled={busy !== null}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-bold text-red-700 disabled:opacity-60"
            data-print-alert-retry
          >
            {busy === "all" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
            {busy === "all" ? t("printAlert.retrying") : t("printAlert.retry")}
          </button>
        )}
        {mode === "admin" && (
          <Link
            href={adminPath("printer")}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/70 px-3 text-sm font-bold text-white hover:bg-white/10"
            data-print-alert-printer-link
          >
            <Printer className="h-4 w-4" />
            {t("printAlert.printerPage")}
          </Link>
        )}
      </div>
    </div>
  );
}

/** "Not printed" on an order card, with "print again" (and on the admin "printed another way"). */
export function OrderPrintTag({ orderId, className }: { orderId: string; className?: string }) {
  const t = useT();
  const ctx = useContext(PrintAlertsContext);
  const entry = ctx?.alert?.orders.find((o) => o.orderId === orderId);
  if (!ctx || !entry) return null;
  const { busy, retry, dismiss } = ctx;
  const failed = entry.state === "failed";
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)} data-print-tag={entry.state}>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold",
          failed ? "bg-red-600 text-white dark:bg-red-700" : "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100"
        )}
      >
        <Printer className="h-3 w-3" aria-hidden />
        {t(failed ? "printAlert.badge.failed" : "printAlert.badge.late")}
      </span>
      {failed && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void retry(orderId);
          }}
          disabled={busy !== null}
          className="inline-flex min-h-8 items-center gap-1 rounded-full border border-red-600 px-2 text-[11px] font-bold text-red-700 disabled:opacity-60 dark:border-red-400 dark:text-red-300"
          data-print-reprint
        >
          {busy === orderId ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
          {t("printAlert.reprint")}
        </button>
      )}
      {failed && dismiss && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void dismiss(orderId);
          }}
          disabled={busy !== null}
          title={t("printAlert.dismissHint")}
          className="inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-coffee/70 underline-offset-2 hover:underline disabled:opacity-60 dark:text-stone-300"
          data-print-dismiss
        >
          {t("printAlert.dismiss")}
        </button>
      )}
    </span>
  );
}
