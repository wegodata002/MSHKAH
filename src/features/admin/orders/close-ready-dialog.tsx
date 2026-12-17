"use client";

import { useEffect, useState } from "react";
import { CheckCheck, CircleSlash, Loader2, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdminModal,
  AdminModalBody,
  AdminModalFooter,
  AdminModalHeader,
  AdminModalTitle,
} from "@/features/admin/components/admin-modal";
import { useT } from "@/components/providers/locale-provider";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { cn, displayPrice } from "@/lib/utils";
import type { CloseReadyItem, CloseReadyPreview } from "@/lib/orders/close-ready";
import type { Order } from "@/types";

/** "17.12 · 11:24" in Jerusalem time (older days need the date). */
function whenLabel(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const date = d.toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit", timeZone: "Asia/Jerusalem" });
  const time = d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jerusalem" });
  return `${date} · ${time}`;
}

function Row({ item }: { item: CloseReadyItem }) {
  const t = useT();
  const payment = item.paid
    ? item.paidVia === "online"
      ? t("admin.closeReady.paidOnline")
      : `${t("admin.closeReady.paid")} · ${t(`admin.payment.via.${item.paidVia ?? "cash_counter"}`)}`
    : t("admin.closeReady.notPaid");
  return (
    <li
      className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl border border-beige-dark/20 bg-warm-white px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5 sm:grid-cols-[1.5fr_1fr_0.8fr_1.4fr_1.1fr] sm:items-center"
      data-close-ready-item={item.id}
      data-paid={item.paid ? "yes" : "no"}
    >
      <bdi dir="ltr" className="font-bold text-dark-brown">
        {item.orderNumber}
      </bdi>
      <span className="text-coffee/75">{item.type ? t(`admin.orders.type.${item.type}`) : "—"}</span>
      <span className="font-semibold tabular-nums text-dark-brown">{displayPrice(item.total)}</span>
      <span className={cn("text-xs font-semibold", item.paid ? "text-emerald-700 dark:text-emerald-300" : "text-orange-800 dark:text-orange-300")}>{payment}</span>
      <span className="col-span-2 text-xs text-coffee/60 sm:col-span-1" dir="ltr">
        {whenLabel(item.readyAt ?? item.createdAt)}
      </span>
    </li>
  );
}

type Phase = "loading" | "error" | "ready" | "closing";

/**
 * Admin → Orders → "Close ready orders" (the admin only): the list first — paid orders that will be
 * closed as delivered, and unpaid ones that stay open ("not paid — not closed") — then one confirm.
 * Every order still ready is listed, older days included. The server checks each order again and logs
 * the close (who, when, how many).
 */
export function CloseReadyDialog({
  open,
  onClose,
  onClosed,
  fetcher = clientAdminFetch,
}: {
  open: boolean;
  /** How it talks to the server (the admin's signed-in fetch; replaced only in previews). */
  fetcher?: typeof clientAdminFetch;
  onClose: () => void;
  /** After a close: how many were closed and how many were left (changed meanwhile). */
  onClosed: (result: { closed: number; skipped: number }) => void;
}) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("loading");
  const [preview, setPreview] = useState<CloseReadyPreview | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setPhase("loading");
    setPreview(null);
    void fetcher<{ ok?: boolean } & CloseReadyPreview>("/api/admin/orders/close-ready", { action: "preview" }).then((result) => {
      if (!alive) return;
      if (!result.ok || !result.data?.toClose) return setPhase("error");
      setPreview({ toClose: result.data.toClose, unpaid: result.data.unpaid ?? [] });
      setPhase("ready");
    });
    return () => {
      alive = false;
    };
  }, [open, fetcher]);

  const close = async () => {
    if (!preview || preview.toClose.length === 0) return;
    setPhase("closing");
    const result = await fetcher<{ ok?: boolean; closed?: number; skipped?: unknown[] }>("/api/admin/orders/close-ready", {
      action: "close",
      orderIds: preview.toClose.map((o) => o.id),
    });
    if (!result.ok || !result.data?.ok) {
      setPhase("error");
      return;
    }
    onClosed({ closed: result.data.closed ?? 0, skipped: result.data.skipped?.length ?? 0 });
  };

  const count = preview?.toClose.length ?? 0;
  const total = preview ? Math.round(preview.toClose.reduce((s, o) => s + o.total, 0) * 100) / 100 : 0;

  return (
    <AdminModal open={open} onOpenChange={(next) => !next && phase !== "closing" && onClose()} size="lg">
      <AdminModalHeader onClose={phase === "closing" ? undefined : onClose}>
        <AdminModalTitle>{t("admin.closeReady.title")}</AdminModalTitle>
      </AdminModalHeader>
      <AdminModalBody>
        <p className="text-sm text-coffee/75" data-close-ready-intro>
          {t("admin.closeReady.intro")}
        </p>
        {phase === "loading" && (
          <p className="mt-6 flex items-center justify-center gap-2 text-sm text-coffee/60">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("admin.closeReady.loading")}
          </p>
        )}
        {phase === "error" && (
          <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300" role="alert" data-close-ready-error>
            {t("admin.closeReady.error")}
          </p>
        )}
        {preview && (phase === "ready" || phase === "closing") && (
          <>
            {preview.toClose.length === 0 && preview.unpaid.length === 0 && (
              <p className="mt-4 rounded-xl bg-beige/50 px-3 py-4 text-center text-sm text-coffee/70 dark:bg-white/5" data-close-ready-empty>
                {t("admin.closeReady.empty")}
              </p>
            )}
            {preview.toClose.length > 0 && (
              <section className="mt-4" data-close-ready-section="close">
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-dark-brown">
                  <PackageCheck className="h-4 w-4 text-emerald-600" />
                  {t("admin.closeReady.toClose").replace("{count}", String(preview.toClose.length))}
                  <span className="ms-auto font-semibold tabular-nums text-coffee/70">{displayPrice(total)}</span>
                </h3>
                <ul className="max-h-72 space-y-1.5 overflow-y-auto">
                  {preview.toClose.map((item) => (
                    <Row key={item.id} item={item} />
                  ))}
                </ul>
              </section>
            )}
            {preview.unpaid.length > 0 && (
              <section className="mt-5" data-close-ready-section="unpaid">
                <h3 className="mb-1 flex items-center gap-1.5 text-sm font-bold text-orange-800 dark:text-orange-300">
                  <CircleSlash className="h-4 w-4" />
                  {t("admin.closeReady.unpaid").replace("{count}", String(preview.unpaid.length))}
                </h3>
                <p className="mb-2 text-xs text-coffee/65">{t("admin.closeReady.unpaidHint")}</p>
                <ul className="max-h-56 space-y-1.5 overflow-y-auto opacity-90">
                  {preview.unpaid.map((item) => (
                    <Row key={item.id} item={item} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </AdminModalBody>
      <AdminModalFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose} disabled={phase === "closing"} className="min-h-11">
          {t("admin.closeReady.cancel")}
        </Button>
        <Button
          type="button"
          variant="turquoise"
          onClick={() => void close()}
          disabled={phase !== "ready" || count === 0}
          className="min-h-11"
          data-close-ready-confirm
        >
          {phase === "closing" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />}
          {t("admin.closeReady.confirm").replace("{count}", String(count))}
        </Button>
      </AdminModalFooter>
    </AdminModal>
  );
}

/** After "Paid" on a table / pickup order that is already ready: "Mark delivered too?" (yes / no). */
export function DeliveredTooDialog({ order, onAnswer }: { order: Order | null; onAnswer: (yes: boolean) => void }) {
  const t = useT();
  return (
    <AdminModal open={order != null} onOpenChange={(next) => !next && onAnswer(false)} size="sm">
      <AdminModalHeader onClose={() => onAnswer(false)}>
        <AdminModalTitle>{t("admin.deliveredToo.title")}</AdminModalTitle>
      </AdminModalHeader>
      <AdminModalBody>
        <p className="text-sm text-coffee/80" data-delivered-too-body>
          {t(order?.orderType === "dine_in" ? "admin.deliveredToo.bodyTable" : "admin.deliveredToo.body").replace("{number}", order?.orderNumber ?? "")}
        </p>
      </AdminModalBody>
      <AdminModalFooter className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button type="button" variant="turquoise" className="min-h-11" onClick={() => onAnswer(true)} data-delivered-too="yes">
          <PackageCheck className="h-4 w-4" />
          {t(order?.orderType === "dine_in" ? "admin.deliveredToo.yesTable" : "admin.deliveredToo.yes")}
        </Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => onAnswer(false)} data-delivered-too="no">
          {t("admin.deliveredToo.no")}
        </Button>
      </AdminModalFooter>
    </AdminModal>
  );
}
