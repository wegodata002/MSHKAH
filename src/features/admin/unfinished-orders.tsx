"use client";

import { useEffect, useRef, useState } from "react";
import { AlertOctagon, Banknote, ChefHat, Clock, CreditCard, Mail, MapPin, Phone, User, UtensilsCrossed, XCircle } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { useAwaitingSitePayment } from "@/hooks/useAwaitingSitePayment";
import { updateOrderStatus } from "@/services";
import { markOrderCounterPaid, markOrderPreparedUnpaid } from "@/services/orderService";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { PAY_COPY, PAY_TONE, payAmount, payLocale } from "@/lib/orders/payment-label";
import { formatDuration } from "@/lib/orders/format-age";
import { formatJerusalemDateTime } from "@/lib/orders/time";
import { tableDisplayName } from "@/lib/fulfillment/settings";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPageHeader } from "./components/admin-page-header";
import { AdminToastStack, createToast, type AdminToast } from "./components/admin-toast";
import { CancelOrderDialog } from "./orders/cancel-order-dialog";
import { OrderItems } from "./orders/order-card";
import { OrderNamesProvider } from "./orders/order-names";
import type { Order } from "@/types";

/** What can be done with an unfinished order (cancel has its own dialog). */
type Choice = "cash" | "card" | "prepare";

/**
 * Admin → "Unfinished orders": site card orders the customer did not finish paying. They are not
 * work: not in Orders (any tab), not in the counts, the kitchen, the staff screen or the printer.
 * Paid at the counter / "prepare anyway" moves one to Orders and prints it; paid on the site it
 * moves by itself; cancelled it goes to History.
 */
export function UnfinishedOrders() {
  const live = useAwaitingSitePayment();
  return (
    <OrderNamesProvider>
      <UnfinishedOrdersView {...live} />
    </OrderNamesProvider>
  );
}

/** The page body for a given list (live from Firestore above). */
export function UnfinishedOrdersView({ orders, loading, error }: { orders: Order[]; loading: boolean; error: string | null }) {
  const t = useT();
  const { locale } = useLocale();
  const { user } = useAuth();
  const actor = user?.email ?? user?.uid ?? "admin";
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  /** A money / prepare button tapped once: a second tap within a few seconds confirms it. */
  const [armed, setArmed] = useState<{ id: string; choice: Choice } | null>(null);
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [toasts, setToasts] = useState<AdminToast[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const scrolled = useRef(false);
  const payCopy = PAY_COPY[payLocale(locale)];

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(null), 4_000);
    return () => clearTimeout(timer);
  }, [armed]);

  // From the admin search / an old link: ?order=<id> marks that order and scrolls to it.
  useEffect(() => {
    setFocusId(new URLSearchParams(window.location.search).get("order"));
  }, []);
  useEffect(() => {
    if (!focusId || scrolled.current || !orders.some((o) => o.id === focusId)) return;
    scrolled.current = true;
    window.setTimeout(() => document.querySelector(`[data-unfinished-order="${CSS.escape(focusId)}"]`)?.scrollIntoView({ block: "center" }), 300);
  }, [focusId, orders]);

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

  /** Paid at the counter / prepare anyway: it becomes work, so it prints now (once; the server checks). */
  const choose = (order: Order, choice: Choice) => {
    if (armed?.id !== order.id || armed.choice !== choice) {
      setArmed({ id: order.id, choice });
      return;
    }
    setArmed(null);
    void withBusy(order, async () => {
      if (choice === "prepare") {
        const marked = await markOrderPreparedUnpaid(order, actor);
        if (!marked.success) return pushToast(t("admin.orders.statusError"), "error");
      } else {
        const paid = await markOrderCounterPaid(order.id, actor, choice);
        if (!paid.success) return pushToast(t("admin.orders.cashPaidError"), "error");
        // Club points once it is paid (the server checks; a failure never affects the payment).
        void clientAdminFetch("/api/admin/club/award-order", { orderId: order.id }).catch(() => undefined);
      }
      void clientAdminFetch("/api/admin/orders/print-new", { orderId: order.id }).catch(() => undefined);
      pushToast(t(choice === "prepare" ? "admin.unfinished.preparedSaved" : "admin.unfinished.paidSaved"));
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

  return (
    <div data-unfinished-orders-page>
      <AdminPageHeader title={t("admin.unfinished.title")} subtitle={t("admin.unfinished.subtitle")} />

      <div className="mt-4 flex items-start gap-3 rounded-2xl border-2 border-red-300 bg-red-50 p-4 dark:border-red-400/40 dark:bg-red-500/10" data-unfinished-hint>
        <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-300" aria-hidden />
        <div className="min-w-0">
          <p className="font-bold text-red-800 dark:text-red-200">{t("admin.unfinished.hint")}</p>
          <p className="mt-1 text-sm text-red-800/80 dark:text-red-200/80">{t("admin.unfinished.followUp")}</p>
        </div>
      </div>

      {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{t("admin.unfinished.loadError")}</p>}

      {loading ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {Array.from({ length: 2 }).map((_, index) => (
            <Skeleton key={index} className="h-56 rounded-2xl" />
          ))}
        </div>
      ) : orders.length === 0 && !error ? (
        <p className="mt-6 rounded-2xl border border-beige-dark/30 bg-warm-white p-8 text-center text-coffee/70 dark:border-white/10 dark:bg-white/5 dark:text-white/70" data-unfinished-empty>
          {t("admin.unfinished.empty")}
        </p>
      ) : (
        <div className="mt-5 grid items-start gap-4 md:grid-cols-2" data-unfinished-list={orders.length}>
          {orders.map((order) => {
            const isBusy = busy.has(order.id);
            const armedHere = armed?.id === order.id ? armed.choice : null;
            const age = now - new Date(order.createdAt).getTime();
            const button =
              "flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 px-3 py-2 text-sm font-bold transition-colors disabled:opacity-50";
            const action = (choice: Choice, label: string, Icon: typeof Banknote, tone: string) => (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => choose(order, choice)}
                data-unfinished-action={choice}
                data-armed={armedHere === choice ? "" : undefined}
                className={cn(button, tone, armedHere === choice && "ring-4 ring-offset-1 ring-offset-warm-white dark:ring-offset-[#1f1815]")}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="min-w-0">{armedHere === choice ? t("admin.unfinished.confirm") : label}</span>
              </button>
            );
            return (
              <article
                key={order.id}
                data-unfinished-order={order.id}
                className={cn(
                  "rounded-2xl border-2 border-red-300 bg-warm-white p-4 shadow-soft dark:border-red-400/40 dark:bg-[#1f1815]",
                  focusId === order.id && "ring-4 ring-red-400/50"
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-display text-lg font-bold text-dark-brown dark:text-white">
                      <bdi dir="ltr">#{order.orderNumber}</bdi>
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", PAY_TONE.siteCard)} data-unpaid-badge="siteCard">
                        {payCopy.siteCardShort}
                      </span>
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

                <div className="mt-4 grid grid-cols-2 gap-2">
                  {action("cash", payCopy.ask.paidCash, Banknote, "border-emerald-500 bg-emerald-50 text-emerald-800 ring-emerald-400 dark:bg-emerald-500/15 dark:text-emerald-200")}
                  {action("card", payCopy.ask.paidCard, CreditCard, "border-emerald-500 bg-emerald-50 text-emerald-800 ring-emerald-400 dark:bg-emerald-500/15 dark:text-emerald-200")}
                  {action("prepare", payCopy.ask.prepare, ChefHat, "border-orange-400 bg-orange-50 text-orange-900 ring-orange-400 dark:bg-orange-500/15 dark:text-orange-200")}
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
                <p className="mt-2 text-center text-[11px] text-coffee/60 dark:text-white/50">{payCopy.ask.prepareNote}</p>
              </article>
            );
          })}
        </div>
      )}

      <CancelOrderDialog
        order={cancelOrder}
        open={cancelOrder != null}
        saving={cancelOrder ? busy.has(cancelOrder.id) : false}
        onOpenChange={(open) => !open && setCancelOrder(null)}
        onConfirm={confirmCancel}
      />
      <AdminToastStack toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
    </div>
  );
}
