"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/providers/locale-provider";
import {
  AdminModal,
  AdminModalBody,
  AdminModalFooter,
  AdminModalHeader,
  AdminModalTitle,
} from "@/features/admin/components/admin-modal";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { isDay, jerusalemToday } from "@/lib/orders/list-filters";
import { payAmount } from "@/lib/orders/payment-label";
import { formatJerusalemDateTime } from "@/lib/orders/time";
import { BULK_CANCEL_LIMIT, planBulkCancel, type BulkCancelRule } from "@/lib/orders/unfinished-payments";
import type { Order } from "@/types";

/**
 * Bulk cancel of unfinished payment attempts: the list first, then one confirm. "Before a date" (that
 * day not included) or "paid in another order". The server checks each one again and logs the action.
 */
export function UnfinishedBulkCancelDialog({
  kind,
  attempts,
  paidElsewhere,
  onClose,
  onDone,
  fetcher = clientAdminFetch,
}: {
  /** Which rule; null = closed. */
  kind: BulkCancelRule["kind"] | null;
  /** Every open attempt (not only those the page filter shows). */
  attempts: Order[];
  paidElsewhere: ReadonlyMap<string, Order>;
  onClose: () => void;
  onDone: (result: { cancelled: number; skipped: number }) => void;
  /** How it talks to the server (replaced only in previews). */
  fetcher?: typeof clientAdminFetch;
}) {
  const t = useT();
  const [day, setDay] = useState(() => jerusalemToday());
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!kind) return;
    setDay(jerusalemToday());
    setOpenedAt(Date.now());
    setFailed(false);
  }, [kind]);

  const plan = useMemo(() => {
    if (!kind || (kind === "before" && !isDay(day))) return { toCancel: [], tooRecent: 0, workedOn: 0 };
    const rule: BulkCancelRule = kind === "before" ? { kind, day } : { kind };
    return planBulkCancel(attempts, rule, paidElsewhere, openedAt);
  }, [kind, day, attempts, paidElsewhere, openedAt]);

  // Oldest go first when there are more than one action handles.
  const list = plan.toCancel.slice(-BULK_CANCEL_LIMIT);
  const total = list.reduce((sum, o) => sum + o.total, 0);
  const count = (key: string, value: number) => t(key).replace("{count}", String(value));

  const confirm = async () => {
    if (!kind || list.length === 0 || saving) return;
    setSaving(true);
    setFailed(false);
    const result = await fetcher<{ ok?: boolean; cancelled?: number; skipped?: unknown[] }>("/api/admin/orders/cancel-unfinished", {
      rule: kind === "before" ? { kind, day } : { kind },
      items: list.map((o) => {
        const paid = kind === "paidElsewhere" ? paidElsewhere.get(o.id) : undefined;
        return { id: o.id, ...(paid ? { paidOrderId: paid.id } : {}) };
      }),
    }).catch(() => null);
    setSaving(false);
    if (!result?.ok || !result.data?.ok) return setFailed(true);
    onDone({ cancelled: result.data.cancelled ?? 0, skipped: result.data.skipped?.length ?? 0 });
  };

  return (
    <AdminModal open={kind != null} onOpenChange={(next) => !next && !saving && onClose()} size="lg">
      <AdminModalHeader onClose={saving ? undefined : onClose}>
        <AdminModalTitle>{t(kind === "paidElsewhere" ? "admin.unfinished.bulk.paidTitle" : "admin.unfinished.bulk.beforeTitle")}</AdminModalTitle>
      </AdminModalHeader>
      <AdminModalBody className="space-y-4">
        {kind === "before" ? (
          <label className="block text-sm font-semibold text-dark-brown">
            {t("admin.unfinished.bulk.day")}
            <input
              type="date"
              value={day}
              max={jerusalemToday()}
              disabled={saving}
              onChange={(event) => setDay(event.target.value)}
              data-bulk-day
              className="mt-1 block h-11 w-full max-w-56 rounded-xl border border-beige-dark/40 bg-warm-white px-3 text-base font-normal dark:border-white/15 dark:bg-white/5 dark:[color-scheme:dark]"
            />
            <span className="mt-1 block text-xs font-normal text-coffee/65 dark:text-white/60">{t("admin.unfinished.bulk.dayHint")}</span>
          </label>
        ) : (
          <p className="text-sm text-coffee/80 dark:text-white/75">{t("admin.unfinished.bulk.paidHint")}</p>
        )}
        <p className="text-sm text-coffee/75 dark:text-white/65">{t("admin.unfinished.bulk.scope")}</p>

        {list.length === 0 ? (
          <p className="rounded-xl bg-beige/50 px-3 py-4 text-center text-sm text-coffee/70 dark:bg-white/5 dark:text-white/70" data-bulk-empty>
            {t("admin.unfinished.bulk.none")}
          </p>
        ) : (
          <section>
            <h3 className="mb-2 flex items-center justify-between gap-2 text-sm font-bold text-dark-brown">
              {count("admin.unfinished.bulk.list", list.length)}
              <span className="tabular-nums text-coffee/70 dark:text-white/70">{payAmount(total)}</span>
            </h3>
            <ul className="max-h-72 space-y-1.5 overflow-y-auto" data-bulk-list={list.length}>
              {list.map((order) => {
                const paid = paidElsewhere.get(order.id);
                return (
                  <li
                    key={order.id}
                    data-bulk-item={order.id}
                    className="rounded-xl border border-beige-dark/20 bg-warm-white px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5"
                  >
                    <div className="flex items-center justify-between gap-2 font-bold text-dark-brown">
                      <bdi dir="ltr">#{order.orderNumber}</bdi>
                      <span className="tabular-nums">{payAmount(order.total)}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap justify-between gap-x-3 text-xs text-coffee/70 dark:text-white/60">
                      <span>
                        {order.customerFullName || order.customerName || "—"}
                        {order.customerPhone && (
                          <>
                            {" · "}
                            <bdi dir="ltr">{order.customerPhone}</bdi>
                          </>
                        )}
                      </span>
                      <bdi dir="ltr">{formatJerusalemDateTime(order.createdAt)}</bdi>
                    </div>
                    {paid && (
                      <p className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        {t("admin.unfinished.paidElsewhere")}: <bdi dir="ltr">#{paid.orderNumber}</bdi> · {payAmount(paid.total)}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {(plan.tooRecent > 0 || plan.workedOn > 0 || plan.toCancel.length > list.length) && (
          <ul className="space-y-1 text-xs text-coffee/70 dark:text-white/60" data-bulk-left-out>
            {plan.tooRecent > 0 && <li>{count("admin.unfinished.bulk.tooRecent", plan.tooRecent)}</li>}
            {plan.workedOn > 0 && <li>{count("admin.unfinished.bulk.workedOn", plan.workedOn)}</li>}
            {plan.toCancel.length > list.length && <li>{count("admin.unfinished.bulk.limit", BULK_CANCEL_LIMIT)}</li>}
          </ul>
        )}
        {failed && (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300" role="alert" data-bulk-error>
            {t("admin.unfinished.bulk.error")}
          </p>
        )}
      </AdminModalBody>
      <AdminModalFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose} disabled={saving} className="min-h-11 w-full sm:w-auto">
          {t("admin.unfinished.bulk.back")}
        </Button>
        <Button type="button" variant="destructive" onClick={() => void confirm()} disabled={saving || list.length === 0} className="min-h-11 w-full sm:w-auto" data-bulk-confirm>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
          {count("admin.unfinished.bulk.confirm", list.length)}
        </Button>
      </AdminModalFooter>
    </AdminModal>
  );
}
