"use client";

import { useEffect, useMemo, useState } from "react";
import { Banknote, Clock, CreditCard, Mail, MapPin, Phone, User, UtensilsCrossed, XCircle } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { useUnfinishedSitePayments } from "@/hooks/useUnfinishedSitePayments";
import { updateOrderStatus } from "@/services";
import { markOrderCounterPaid, subscribeToPaymentFacts } from "@/services/orderService";
import type { VerifiedPayment } from "@/lib/orders/dashboard";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { PAY_COPY, PAY_TONE, payAmount, payLocale } from "@/lib/orders/payment-label";
import { operationalStatusOf } from "@/lib/orders/status";
import { formatDuration } from "@/lib/orders/format-age";
import { formatJerusalemDateTime } from "@/lib/orders/time";
import { tableDisplayName } from "@/lib/fulfillment/settings";
import { cn } from "@/lib/utils";
import { AdminToastStack, createToast, type AdminToast } from "../components/admin-toast";
import { CancelOrderDialog } from "../orders/cancel-order-dialog";
import { OrderItems } from "../orders/order-card";
import type { Order } from "@/types";

/** Paid at the counter (cancel has its own dialog). */
type Choice = "cash" | "card";

/** Cancelled attempts shown (newest first): enough to look one up, never the whole history. */
export const CANCELLED_SHOWN = 30;

/**
 * Admin → Reports → "Unfinished payment attempts" (system Admin, like the reports page): site card
 * orders never paid. They are on no other screen. Paid at the counter → an ordinary order (shows in
 * Orders and prints); paid on the site → the same, by itself; cancel → off the open list.
 */
export function UnfinishedPayments() {
  const live = useUnfinishedSitePayments();
  // A payment record for the order (HYP confirmed, the order not updated yet) = paid: not an attempt.
  const [payments, setPayments] = useState<VerifiedPayment[]>([]);
  useEffect(() => subscribeToPaymentFacts(setPayments, () => setPayments([])), []);
  const orders = useMemo(() => {
    const paid = new Set(payments.filter((p) => p.status === "paid").map((p) => p.orderId));
    return live.orders.filter((o) => !paid.has(o.id));
  }, [live.orders, payments]);
  return <UnfinishedPaymentsView orders={orders} loading={live.loading} error={live.error} />;
}

/** The section for a given list (live from Firestore above). */
export function UnfinishedPaymentsView({ orders, loading, error }: { orders: Order[]; loading: boolean; error: string | null }) {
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

  const open = orders.filter((o) => operationalStatusOf(o) !== "cancelled");
  const cancelled = orders.filter((o) => operationalStatusOf(o) === "cancelled").slice(0, CANCELLED_SHOWN);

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

  const button =
    "flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 px-3 py-2 text-sm font-bold transition-colors disabled:opacity-50";

  return (
    <section
      className="rounded-2xl border border-beige-dark/20 bg-warm-white p-4 shadow-soft md:p-5 dark:border-white/10 dark:bg-[#1a1412]"
      aria-labelledby="unfinished-payments-title"
      data-unfinished-payments
    >
      <h2 id="unfinished-payments-title" className="flex flex-wrap items-center gap-2 font-semibold text-dark-brown dark:text-white">
        <CreditCard className="h-5 w-5 shrink-0 text-red-600 dark:text-red-300" aria-hidden />
        {t("admin.unfinished.title")}
        {!loading && (
          <span className="rounded-full bg-beige/60 px-2 py-0.5 text-xs font-bold tabular-nums text-coffee dark:bg-white/10 dark:text-white/80" data-unfinished-count>
            {open.length}
          </span>
        )}
      </h2>
      <p className="mt-1 text-sm text-coffee/70 dark:text-white/65" data-unfinished-hint>
        {t("admin.unfinished.hint")}
      </p>

      {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{t("admin.unfinished.loadError")}</p>}

      {loading ? (
        <p className="mt-4 text-sm text-coffee/55">…</p>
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
        <details className="mt-5 rounded-xl border border-beige-dark/20 p-3 dark:border-white/10" data-unfinished-cancelled={cancelled.length}>
          <summary className="cursor-pointer text-sm font-semibold text-coffee/75 dark:text-white/70">
            {t("admin.unfinished.cancelledTitle").replace("{count}", String(cancelled.length))}
          </summary>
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
      <AdminToastStack toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
    </section>
  );
}
