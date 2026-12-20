"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Banknote, CalendarX, CheckCircle2, Clock, CreditCard, Mail, MapPin, Phone, Search, Shield, User, UserCheck, UtensilsCrossed, X, XCircle } from "lucide-react";
import { BackLink } from "@/components/layout/back-link";
import { useAuth } from "@/components/providers/auth-provider";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { useAdminPath } from "@/hooks/useAdminPath";
import { useUnfinishedAttempts } from "@/hooks/useUnfinishedAttempts";
import { updateOrderStatus } from "@/services";
import { markOrderCounterPaid, subscribeToOrdersPaidSince } from "@/services/orderService";
import { canViewCosting } from "@/lib/auth/roles";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { PAY_COPY, PAY_TONE, payAmount, payLocale } from "@/lib/orders/payment-label";
import { operationalStatusOf } from "@/lib/orders/status";
import { formatDuration } from "@/lib/orders/format-age";
import { jerusalemToday, matchesOrderDate, orderDateBounds, type OrderDateFilter } from "@/lib/orders/list-filters";
import {
  BULK_CANCEL_REASON,
  isOpenAttempt,
  matchesAttemptSearch,
  paidElsewhereByAttempt,
  type BulkCancelRule,
} from "@/lib/orders/unfinished-payments";
import { formatJerusalemDateTime } from "@/lib/orders/time";
import { tableDisplayName } from "@/lib/fulfillment/settings";
import { cn } from "@/lib/utils";
import { AdminToastStack, createToast, type AdminToast } from "../components/admin-toast";
import { AdminPageHeader } from "../components/admin-page-header";
import { adminCard } from "../components/admin-styles";
import { CancelOrderDialog } from "../orders/cancel-order-dialog";
import { OrderDatePanel, OrderDatePopover, dateFilterLabel, filterTriggerClass } from "../orders/order-date-picker";
import { OrderItems } from "../orders/order-card";
import { UnfinishedBulkCancelDialog } from "./unfinished-bulk-cancel-dialog";
import { UnfinishedCount } from "./unfinished-payments-tile";
import type { Order } from "@/types";

/** Paid at the counter (cancel has its own dialog). */
type Choice = "cash" | "card";

/** Cancelled attempts shown (newest first): enough to look one up, never the whole history. */
export const CANCELLED_SHOWN = 30;

const ALL_DATES: OrderDateFilter = { kind: "all" };
const BULK_REASONS: readonly string[] = Object.values(BULK_CANCEL_REASON);

/**
 * Admin → Reports → "Unfinished payment attempts" (its own page; system Admin, like the reports page):
 * site card orders never paid. Besides the number on the tiles that open it, they are on no other
 * screen. Paid at the counter → an ordinary order (shows in Orders and prints); paid on the site → the
 * same, by itself; cancel → off the open list.
 */
export function UnfinishedPayments() {
  const t = useT();
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user || !canViewCosting(user.role)) {
    return (
      <div className="py-12 text-center" data-unfinished-no-access>
        <Shield className="mx-auto h-12 w-12 text-coffee/30" />
        <p className="mt-4 text-coffee/60">{t("admin.costing.noAccess")}</p>
      </div>
    );
  }
  return <UnfinishedPaymentsLive />;
}

function UnfinishedPaymentsLive() {
  const { orders, open, loading, error } = useUnfinishedAttempts();
  // Orders paid since the oldest open attempt: did the same phone pay in another order?
  const since = open.length ? open.reduce((oldest, o) => (o.createdAt < oldest ? o.createdAt : oldest), open[0]!.createdAt) : null;
  const [paidOrders, setPaidOrders] = useState<Order[]>([]);
  useEffect(() => {
    if (!since) return;
    return subscribeToOrdersPaidSince(since, setPaidOrders, () => setPaidOrders([]));
  }, [since]);
  return <UnfinishedPaymentsView orders={orders} paidOrders={paidOrders} loading={loading} error={error} />;
}

/** The page for given lists (live from Firestore above). */
export function UnfinishedPaymentsView({
  orders,
  paidOrders = [],
  loading,
  error,
  bulkFetcher,
}: {
  /** Newest first. */
  orders: Order[];
  paidOrders?: Order[];
  loading: boolean;
  error: string | null;
  bulkFetcher?: typeof clientAdminFetch;
}) {
  const t = useT();
  const { locale } = useLocale();
  const { user } = useAuth();
  const actor = user?.email ?? user?.uid ?? "admin";
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  /** A payment button tapped once: a second tap within a few seconds confirms it. */
  const [armed, setArmed] = useState<{ id: string; choice: Choice } | null>(null);
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [toasts, setToasts] = useState<AdminToast[]>([]);
  const payCopy = PAY_COPY[payLocale(locale)];

  const adminPath = useAdminPath();
  const [query, setQuery] = useState("");
  const [date, setDate] = useState<OrderDateFilter>(ALL_DATES);
  /** Phone: the calendar is open under its button. */
  const [dateOpen, setDateOpen] = useState(false);
  const [bulk, setBulk] = useState<BulkCancelRule["kind"] | null>(null);
  const today = jerusalemToday(new Date(now));
  const filtered = query.trim() !== "" || date.kind !== "all";

  const allOpen = useMemo(() => orders.filter(isOpenAttempt), [orders]);
  const paidElsewhere = useMemo(() => paidElsewhereByAttempt(allOpen, paidOrders), [allOpen, paidOrders]);
  const bounds = orderDateBounds(date, new Date(now));
  const shown = orders.filter((o) => matchesOrderDate(o, bounds) && matchesAttemptSearch(o, query));
  const open = shown.filter(isOpenAttempt);
  const allCancelled = shown.filter((o) => !isOpenAttempt(o));
  const cancelled = allCancelled.slice(0, CANCELLED_SHOWN);
  const clearFilters = () => {
    setQuery("");
    setDate(ALL_DATES);
  };

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(null), 4_000);
    return () => clearTimeout(timer);
  }, [armed]);

  const pushToast = (message: string, type: "success" | "error" = "success") =>
    setToasts((current) => [...current, createToast(message, type)]);

  const withBusy = async (order: Order, work: () => Promise<void>) => {
    if (busy.has(order.id)) return;
    setBusy((current) => new Set(current).add(order.id));
    try {
      await work();
    } finally {
      setBusy((current) => {
        const next = new Set(current);
        next.delete(order.id);
        return next;
      });
    }
  };

  /** Paid at the counter: an ordinary order now, so it prints (once; the server checks it is paid). */
  const pay = (order: Order, choice: Choice) => {
    if (armed?.id !== order.id || armed.choice !== choice) {
      setArmed({ id: order.id, choice });
      return;
    }
    setArmed(null);
    void withBusy(order, async () => {
      const paid = await markOrderCounterPaid(order.id, actor, choice);
      if (!paid.success) return pushToast(t("admin.orders.cashPaidError"), "error");
      // Club points once it is paid (the server checks; a failure never affects the payment).
      void clientAdminFetch("/api/admin/club/award-order", { orderId: order.id }).catch(() => undefined);
      void clientAdminFetch("/api/admin/orders/print-new", { orderId: order.id }).catch(() => undefined);
      pushToast(t("admin.unfinished.paidSaved"));
    });
  };

  const confirmCancel = (reason: string) => {
    const order = cancelOrder;
    if (!order) return;
    void withBusy(order, async () => {
      const result = await updateOrderStatus(order.id, "cancelled", { cancelReason: reason, cancelledBy: actor });
      if (!result.success) return pushToast(t("admin.orders.statusError"), "error");
      setCancelOrder(null);
      pushToast(t("admin.unfinished.cancelledSaved"));
    });
  };

  const details = (order: Order) => (
    <>
      <div className="mt-3 grid gap-1 rounded-xl bg-beige/30 p-3 text-sm text-dark-brown dark:bg-white/5 dark:text-white/85">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          <User className="h-4 w-4 shrink-0 text-coffee/60" aria-hidden />
          <span>{order.customerFullName || order.customerName || "—"}</span>
          <span className="rounded-full bg-turquoise/10 px-2 py-0.5 text-[11px] font-semibold text-turquoise">
            {t(`admin.orders.type.${order.orderType ?? "pickup"}`)}
          </span>
          {order.orderType === "dine_in" && order.tableArea && order.tableNumber ? (
            <span className="inline-flex items-center gap-1 text-xs">
              <UtensilsCrossed className="h-3 w-3" aria-hidden />
              {tableDisplayName({ area: order.tableArea, number: order.tableNumber }, locale)}
            </span>
          ) : null}
        </p>
        {order.customerPhone && (
          <a href={`tel:${order.customerPhone}`} className="flex items-center gap-2 hover:underline">
            <Phone className="h-4 w-4 shrink-0 text-coffee/60" aria-hidden />
            <bdi dir="ltr">{order.customerPhone}</bdi>
          </a>
        )}
        {order.customerEmail && (
          <p className="flex min-w-0 items-center gap-2">
            <Mail className="h-4 w-4 shrink-0 text-coffee/60" aria-hidden />
            <bdi dir="ltr" className="truncate">{order.customerEmail}</bdi>
          </p>
        )}
        {order.orderType === "delivery" && order.deliveryAddress && (
          <p className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-coffee/60" aria-hidden />
            <span>{order.deliveryAddress}</span>
          </p>
        )}
      </div>
      <div className="mt-3">
        <OrderItems order={order} />
      </div>
    </>
  );

  const head = (order: Order, badge: React.ReactNode) => {
    const age = now - new Date(order.createdAt).getTime();
    return (
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-display text-lg font-bold text-dark-brown dark:text-white">
            <bdi dir="ltr">#{order.orderNumber}</bdi>
            {badge}
            {order.paymentStatus === "failed" && (
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-red-200 dark:bg-red-500/15 dark:text-red-200 dark:ring-red-400/30">
                {t("admin.unfinished.failed")}
              </span>
            )}
            {/* Older orders: prepared or handed over without the payment. */}
            {["preparing", "ready", "delivered"].includes(operationalStatusOf(order)) && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-500/15 dark:text-amber-200" data-unfinished-status>
                {t(`admin.status.${operationalStatusOf(order)}`)}
              </span>
            )}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-coffee/70 dark:text-white/60">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            <span>
              {t("admin.unfinished.placed")} <bdi dir="ltr">{formatJerusalemDateTime(order.createdAt)}</bdi>
            </span>
            {age > 0 && <span>· {t("admin.unfinished.ago").replace("{age}", formatDuration(t, age))}</span>}
          </p>
        </div>
        <p className="shrink-0 text-xl font-bold tabular-nums text-dark-brown dark:text-white">{payAmount(order.total)}</p>
      </div>
    );
  };

  /** "The customer paid in another order" + a link to that order. */
  const paidNote = (order: Order) => {
    const paid = paidElsewhere.get(order.id);
    if (!paid) return null;
    return (
      <Link
        href={`${adminPath("orders")}?order=${encodeURIComponent(paid.id)}`}
        data-paid-elsewhere={paid.id}
        aria-label={`${t("admin.unfinished.openPaid")} #${paid.orderNumber}`}
        className="mt-3 flex min-h-11 items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 transition-colors hover:bg-emerald-100 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-100 dark:hover:bg-emerald-500/20"
      >
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0">
          <span className="block font-bold">{t("admin.unfinished.paidElsewhere")}</span>
          <span className="block">
            <bdi dir="ltr" className="font-semibold underline">#{paid.orderNumber}</bdi> · {payAmount(paid.total)} · {t("admin.unfinished.paidAt")}{" "}
            <bdi dir="ltr">{paid.paidAt ? formatJerusalemDateTime(paid.paidAt) : ""}</bdi>
          </span>
        </span>
      </Link>
    );
  };

  const button =
    "flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 px-3 py-2 text-sm font-bold transition-colors disabled:opacity-50";
  const bulkButton =
    "flex min-h-11 items-center justify-center gap-2 rounded-xl border border-beige-dark/40 px-3 py-2 text-sm font-semibold text-dark-brown transition-colors hover:border-red-300 hover:text-red-700 disabled:pointer-events-none disabled:opacity-50 dark:border-white/15 dark:text-white/85 dark:hover:border-red-400/40 dark:hover:text-red-300";

  return (
    <div className="space-y-5" data-unfinished-payments>
      <div>
        <BackLink href={adminPath("reports")} mode="href" label={t("admin.unfinished.back")} className="mb-1" />
        <AdminPageHeader
          title={
            <>
              {t("admin.unfinished.title")} <UnfinishedCount count={loading ? null : allOpen.length} className="ms-1 inline-block align-middle font-sans text-base" />
            </>
          }
          subtitle={<span data-unfinished-hint>{t("admin.unfinished.hint")}</span>}
        />
      </div>

      <div className={cn(adminCard, "space-y-3 !p-4")}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-coffee/45" aria-hidden />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("admin.unfinished.search")}
              aria-label={t("admin.unfinished.search")}
              data-unfinished-search
              className="h-11 w-full rounded-xl border border-beige-dark/40 bg-warm-white/80 pe-10 ps-9 text-base text-dark-brown focus:outline-none focus:ring-2 focus:ring-turquoise/30 sm:h-10 sm:text-sm dark:border-white/15 dark:bg-white/5"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label={t("admin.search.clear")} className="absolute end-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-coffee/60">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {/* First in the row: its pop-up opens towards the page, never past the edge. */}
          <div className="hidden w-64 shrink-0 sm:order-first sm:block">
            <OrderDatePopover value={date} onChange={setDate} today={today} active={date.kind !== "all"} />
          </div>
          <div className="sm:hidden">
            <button type="button" aria-expanded={dateOpen} onClick={() => setDateOpen((v) => !v)} className={cn(filterTriggerClass(date.kind !== "all"), "h-11")} data-unfinished-date-phone>
              <span>
                {t("admin.orders.filter.date")}: <span dir="auto">{dateFilterLabel(date, today, t)}</span>
              </span>
            </button>
            {dateOpen && <OrderDatePanel value={date} onChange={setDate} today={today} className="mt-2" />}
          </div>
        </div>
        {filtered && (
          <p className="flex flex-wrap items-center gap-3 text-sm text-coffee/75 dark:text-white/70" data-unfinished-showing>
            {t("admin.unfinished.showing").replace("{shown}", String(open.length)).replace("{count}", String(allOpen.length))}
            <button type="button" onClick={clearFilters} className="min-h-9 font-semibold text-turquoise hover:underline dark:text-teal-300" data-unfinished-clear>
              {t("admin.unfinished.clear")}
            </button>
          </p>
        )}
        {allOpen.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-beige-dark/15 pt-3 sm:flex-row sm:flex-wrap sm:items-center dark:border-white/10" role="group" aria-label={t("admin.unfinished.bulk.title")}>
            <span className="text-sm font-semibold text-coffee/75 dark:text-white/70">{t("admin.unfinished.bulk.title")}:</span>
            <button type="button" onClick={() => setBulk("before")} className={bulkButton} data-bulk-open="before">
              <CalendarX className="h-4 w-4 shrink-0" aria-hidden />
              {t("admin.unfinished.bulk.beforeButton")}
            </button>
            <button type="button" onClick={() => setBulk("paidElsewhere")} disabled={paidElsewhere.size === 0} className={bulkButton} data-bulk-open="paidElsewhere">
              <UserCheck className="h-4 w-4 shrink-0" aria-hidden />
              {t("admin.unfinished.bulk.paidButton").replace("{count}", String(paidElsewhere.size))}
            </button>
          </div>
        )}
      </div>

      {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{t("admin.unfinished.loadError")}</p>}

      {loading ? (
        <p className="mt-4 text-sm text-coffee/55">…</p>
      ) : open.length === 0 && allOpen.length > 0 ? (
        <p className="mt-4 text-sm text-coffee/70 dark:text-white/65" data-unfinished-no-match>
          {t("admin.unfinished.noMatch")}
        </p>
      ) : open.length === 0 && !error ? (
        <p className="mt-4 text-sm text-emerald-700 dark:text-emerald-300" data-unfinished-empty>
          {t("admin.unfinished.empty")}
        </p>
      ) : (
        <div className="mt-4 grid items-start gap-4 md:grid-cols-2" data-unfinished-list={open.length}>
          {open.map((order) => {
            const isBusy = busy.has(order.id);
            const armedHere = armed?.id === order.id ? armed.choice : null;
            const action = (choice: Choice, label: string, Icon: typeof Banknote) => (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => pay(order, choice)}
                data-unfinished-action={choice}
                data-armed={armedHere === choice ? "" : undefined}
                className={cn(
                  button,
                  "border-emerald-500 bg-emerald-50 text-emerald-800 ring-emerald-400 dark:bg-emerald-500/15 dark:text-emerald-200",
                  armedHere === choice && "ring-4 ring-offset-1 ring-offset-warm-white dark:ring-offset-[#1f1815]"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="min-w-0">{armedHere === choice ? t("admin.unfinished.confirm") : label}</span>
              </button>
            );
            return (
              <article
                key={order.id}
                data-unfinished-order={order.id}
                className="rounded-2xl border-2 border-red-300 bg-warm-white p-4 dark:border-red-400/40 dark:bg-[#1f1815]"
              >
                {head(
                  order,
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", PAY_TONE.siteCard)} data-unpaid-badge="siteCard">
                    {payCopy.siteCardShort}
                  </span>
                )}
                {paidNote(order)}
                {details(order)}
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {action("cash", payCopy.ask.paidCash, Banknote)}
                  {action("card", payCopy.ask.paidCard, CreditCard)}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setCancelOrder(order)}
                    data-unfinished-action="cancel"
                    className={cn(button, "border-red-300 text-red-700 hover:bg-red-50 dark:border-red-400/40 dark:text-red-300 dark:hover:bg-red-500/10")}
                  >
                    <XCircle className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="min-w-0">{t("admin.unfinished.cancel")}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {cancelled.length > 0 && (
        <details className="mt-5 rounded-xl border border-beige-dark/20 p-3 dark:border-white/10" data-unfinished-cancelled={allCancelled.length}>
          <summary className="cursor-pointer text-sm font-semibold text-coffee/75 dark:text-white/70">
            {t("admin.unfinished.cancelledTitle").replace("{count}", String(allCancelled.length))}
          </summary>
          {allCancelled.length > cancelled.length && (
            <p className="mt-2 text-xs text-coffee/65 dark:text-white/60" data-unfinished-cancelled-more>
              {t("admin.unfinished.cancelledShown").replace("{shown}", String(cancelled.length))}
            </p>
          )}
          <div className="mt-3 grid items-start gap-3 opacity-80 md:grid-cols-2">
            {cancelled.map((order) => (
              <article
                key={order.id}
                data-unfinished-cancelled-order={order.id}
                className="rounded-2xl border border-beige-dark/30 bg-warm-white p-4 dark:border-white/10 dark:bg-[#1f1815]"
              >
                {head(
                  order,
                  <span className="rounded-full bg-beige/60 px-2 py-0.5 text-[11px] font-bold text-coffee/80 dark:bg-white/10 dark:text-white/70">
                    {t("admin.unfinished.cancelledBadge")}
                  </span>
                )}
                {(order.cancelledBy || order.cancelReason) && (
                  <p className="mt-2 text-xs text-coffee/75 dark:text-white/65" data-unfinished-cancelled-by>
                    {order.cancelledBy && (
                      <>
                        {t("admin.unfinished.cancelledBy")} <bdi>{order.cancelledBy}</bdi>
                      </>
                    )}
                    {order.cancelledAt && (
                      <>
                        {" · "}
                        <bdi dir="ltr">{formatJerusalemDateTime(order.cancelledAt)}</bdi>
                      </>
                    )}
                    {order.cancelReason && (
                      <>
                        {" · "}
                        {BULK_REASONS.includes(order.cancelReason) ? t(`admin.unfinished.reason.${order.cancelReason}`) : order.cancelReason}
                      </>
                    )}
                  </p>
                )}
                {details(order)}
              </article>
            ))}
          </div>
        </details>
      )}

      <CancelOrderDialog
        order={cancelOrder}
        open={cancelOrder != null}
        saving={cancelOrder ? busy.has(cancelOrder.id) : false}
        onOpenChange={(isOpen) => !isOpen && setCancelOrder(null)}
        onConfirm={confirmCancel}
      />
      <UnfinishedBulkCancelDialog
        kind={bulk}
        attempts={allOpen}
        paidElsewhere={paidElsewhere}
        onClose={() => setBulk(null)}
        onDone={({ cancelled: done, skipped }) => {
          setBulk(null);
          pushToast(
            t(skipped > 0 ? "admin.unfinished.bulk.partial" : "admin.unfinished.bulk.done")
              .replace("{count}", String(done))
              .replace("{skipped}", String(skipped)),
            done > 0 ? "success" : "error"
          );
        }}
        fetcher={bulkFetcher}
      />
      <AdminToastStack toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
    </div>
  );
}
