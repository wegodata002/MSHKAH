"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDeepLinkParams } from "@/hooks/useDeepLinkParams";
import { AlertOctagon, BadgeCheck, ChefHat, ChevronDown, Inbox, PackageCheck, Timer, Wallet } from "lucide-react";
import { BackLink } from "@/components/layout/back-link";
import { useAdminPath } from "@/hooks/useAdminPath";
import { useOrders } from "@/hooks/useOrders";
import { useClubMembers } from "@/hooks/useClubMembers";
import { updateOrderStatus } from "@/services";
import { logDeliveredUnpaid, markOrderCounterPaid, markOrderOutForDelivery, markOrderPreparedUnpaid, subscribeToPaymentFacts } from "@/services/orderService";
import { UnpaidCardDialog, type UnpaidCardChoice } from "@/components/orders/unpaid-card-dialog";
import { PAY_COPY, payLocale } from "@/lib/orders/payment-label";
import { useAuth } from "@/components/providers/auth-provider";
import { OrderItemExtrasDialog } from "@/features/admin/orders/order-item-extras-dialog";
import { OrderCard } from "@/features/admin/orders/order-card";
import type { CourierOption } from "@/features/admin/orders/order-courier-picker";
import { CancelOrderDialog } from "@/features/admin/orders/cancel-order-dialog";
import { PaymentReceivedDialog } from "@/features/admin/orders/payment-received-dialog";
import { dateFilterLabel } from "@/features/admin/orders/order-date-picker";
import { isAwaitingSitePayment, isCardMethod, isUnpaidCardOrder, isUnpaidOrder, type CounterPaidWith } from "@/lib/orders/payment-state";
import { PermanentDeleteOrderDialog } from "@/features/admin/orders/permanent-delete-dialog";
import { isAdminRole } from "@/lib/auth/roles";
import { KitchenView } from "@/features/admin/orders/kitchen-view";
import { AdminToastStack, createToast, type AdminToast } from "@/features/admin/components/admin-toast";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { displayPrice, cn } from "@/lib/utils";
import {
  isActiveOrder,
  orderSearchText,
} from "@/lib/orders/operations";
import {
  computeOrderDashboard,
  matchesOperationalFilter,
  PAYMENT_BUCKETS,
  type PaymentBucket,
  type VerifiedPayment,
} from "@/lib/orders/dashboard";

/** Always shown in the revenue box; the waiter / courier lines only when they took money. */
const MAIN_BUCKETS = new Set<PaymentBucket>(["counterCash", "counterCard", "online"]);
import { formatDuration } from "@/lib/orders/format-age";
import { kitchenTicketHtml, printKitchenTicket } from "@/lib/orders/kitchen-ticket";
import { exportHtmlAsPdf } from "@/lib/export-pdf";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { useAuthFetch } from "@/lib/auth/auth-fetch";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { AdminPageHeader } from "./components/admin-page-header";
import { KpiChevron } from "./components/admin-kpi-card";
import { adminKpiCard, adminKpiCardActive, adminKpiCardClickable, adminKpiLine, adminKpiLineActive } from "./components/admin-styles";
import { ORDERS_LINK_KEYS, readOrdersLink, type OrdersTab } from "@/lib/orders/orders-link";
import type { Order, OrderStatus } from "@/types";
import { OrderNamesProvider } from "@/features/admin/orders/order-names";
import { OrdersFilterBar, type StatusFilter } from "@/features/admin/orders/orders-filter-bar";
import {
  countByKind,
  jerusalemToday,
  matchesEnteredBy,
  matchesOrderDate,
  matchesOrderKind,
  matchesPaymentFilter,
  orderPaymentKind,
  paidDocsByOrder,
  orderDateBounds,
  type OrderDateFilter,
  type OrderEnteredByFilter,
  type OrderKindFilter,
  type OrderPaymentFilter,
  type OrderPaymentKind,
} from "@/lib/orders/list-filters";

const ORDERS_PAGE_SIZE = 20;



export function OrdersAdmin() {
  return (
    <OrderNamesProvider>
      <OrdersAdminInner />
    </OrderNamesProvider>
  );
}

function OrdersAdminInner() {
  const t = useT();
  const { user } = useAuth();
  const authFetch = useAuthFetch();
  const { orders, loading, error } = useOrders();
  const { byEmail: clubMembersByEmail } = useClubMembers();
  const [tab, setTab] = useState<OrdersTab>("active");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<OrderDateFilter>({ kind: "today" });
  const [payments, setPayments] = useState<VerifiedPayment[] | null>(null);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [now, setNow] = useState(() => Date.now());
  const [paymentFilter, setPaymentFilter] = useState<OrderPaymentFilter>("all");
  const [typeFilter, setTypeFilter] = useState<OrderKindFilter>("all");
  const [enteredByFilter, setEnteredByFilter] = useState<OrderEnteredByFilter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const adminPath = useAdminPath();
  // Opened from a club member (Admin → Club → Members): ?order=<id>&from=club shows that order
  // (filters opened up so it is in the list) and a "Back to club members" button.
  const [focusOrderId, setFocusOrderId] = useState<string | null>(null);
  const [fromClub, setFromClub] = useState(false);
  const focusedOrder = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setFocusOrderId(params.get("order"));
    setFromClub(params.get("from") === "club");
  }, []);
  const [optimistic, setOptimistic] = useState<Record<string, OrderStatus>>({});
  const [updatingIds, setUpdatingIds] = useState<Set<string>>(new Set());
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [deleteOrder, setDeleteOrder] = useState<Order | null>(null);
  /** Unpaid order (cash, or a card payment not finished) being marked "delivered". */
  const [paymentAsk, setPaymentAsk] = useState<Order | null>(null);
  const [kitchenOpen, setKitchenOpen] = useState(false);
  const [toasts, setToasts] = useState<AdminToast[]>([]);
  const [extrasDialog, setExtrasDialog] = useState<{ order: Order; itemIndex: number } | null>(null);
  /** Couriers marked "working today" (for the courier field on delivery orders); null while loading. */
  const [couriers, setCouriers] = useState<CourierOption[] | null>(null);
  const [courierSavingId, setCourierSavingId] = useState<string | null>(null);
  const knownOrderIds = useRef<Set<string>>(new Set());
  const realtimeReady = useRef(false);
  const updatesInFlight = useRef<Set<string>>(new Set());

  // From the admin search ("All results"): ?q=… fills the search.
  const deepLink = useDeepLinkParams(["q"]);
  useEffect(() => {
    if (deepLink?.q) setSearchInput(deepLink.q);
  }, [deepLink]);

  // From a card / line / chart day elsewhere in the admin: ?tab=&status=&payment=&date=&from=&to=&type=
  // (read once, then taken out of the address).
  const filterLink = useDeepLinkParams(ORDERS_LINK_KEYS);
  useEffect(() => {
    if (!filterLink || Object.keys(filterLink).length === 0) return;
    const link = readOrdersLink(filterLink, jerusalemToday());
    if (link.tab) setTab(link.tab);
    if (link.status) setStatusFilter(link.status);
    if (link.payment) setPaymentFilter(link.payment);
    if (link.date) setDateFilter(link.date);
    if (link.type) setTypeFilter(link.type);
  }, [filterLink]);

  /** A revenue / payment line: shows those orders (every tab); a second click clears it. */
  const togglePayment = (value: OrderPaymentFilter) => {
    if (paymentFilter === value) {
      setPaymentFilter("all");
      return;
    }
    setPaymentFilter(value);
    setTab("all");
  };

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim().toLocaleLowerCase()), 275);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Who works today: on open, every minute, and when the window gets focus again (after marking on Staff).
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      void clientAdminFetch<{ couriers: CourierOption[] }>("/api/admin/couriers", { action: "list" }).then((result) => {
        if (!cancelled && result.ok && result.data) setCouriers(result.data.couriers);
      });
    load();
    const timer = setInterval(load, 60_000);
    window.addEventListener("focus", load);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, []);

  const assignCourier = async (order: Order, courierId: string | null) => {
    setCourierSavingId(order.id);
    const result = await clientAdminFetch("/api/admin/couriers", { action: "assign", orderId: order.id, courierId });
    setCourierSavingId(null);
    pushToast(
      t(result.ok ? "admin.orders.courier.saved" : result.code === "COURIER_NOT_AVAILABLE" ? "admin.orders.courier.notAvailable" : "admin.orders.statusError"),
      result.ok ? "success" : "error"
    );
  };

  useEffect(() => {
    return subscribeToPaymentFacts(
      (rows) => {
        setPayments(rows);
        setPaymentsError(null);
      },
      (message) => {
        setPayments(null);
        setPaymentsError(message);
      }
    );
  }, []);

  useEffect(() => {
    if (!realtimeReady.current) {
      knownOrderIds.current = new Set(orders.map((order) => order.id));
      if (!loading) realtimeReady.current = true;
      return;
    }
    const newOrders = orders.filter((order) => !knownOrderIds.current.has(order.id));
    newOrders.forEach((order) => {
      setToasts((current) => [
        ...current,
        createToast(
          `${t("admin.orders.newReceived")} — ${order.orderNumber} · ${displayPrice(order.total)}`
        ),
      ]);
    });
    knownOrderIds.current = new Set(orders.map((order) => order.id));
  }, [orders, loading, t]);

  useEffect(() => {
    setOptimistic((current) => {
      const next = { ...current };
      let changed = false;
      orders.forEach((order) => {
        if (next[order.id] === order.status) {
          delete next[order.id];
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [orders]);

  const effectiveOrders = useMemo(
    () => orders.map((order) => ({ ...order, status: optimistic[order.id] ?? order.status })),
    [orders, optimistic]
  );

  const statsUnavailable = Boolean(error) && orders.length === 0;

  // Show the order opened from a club member: its tab, every date / status / payment / type, its number
  // in the search, opened, and scrolled to.
  useEffect(() => {
    if (!focusOrderId || focusedOrder.current || loading) return;
    const order = orders.find((o) => o.id === focusOrderId);
    if (!order) return;
    focusedOrder.current = true;
    setTab(isActiveOrder(order) ? "active" : "history");
    setDateFilter({ kind: "all" });
    setStatusFilter("all");
    setPaymentFilter("all");
    setTypeFilter("all");
    setEnteredByFilter("all");
    setSearchInput(order.orderNumber);
    setSearch(order.orderNumber.trim().toLocaleLowerCase());
    setExpanded(order.id);
    window.setTimeout(() => document.querySelector(`[data-admin-order="${CSS.escape(order.id)}"]`)?.scrollIntoView({ block: "center" }), 400);
  }, [focusOrderId, loading, orders]);

  // Date bounds (Israel time, by when the order was placed); the day changes with `now`.
  const today = jerusalemToday(new Date(now));
  const dateBounds = useMemo(() => orderDateBounds(dateFilter, new Date(now)), [dateFilter, now]);

  // The cards follow the list's date (one date for both); "overdue" stays live.
  const stats = useMemo(
    () => computeOrderDashboard(effectiveOrders, new Date(now), { bounds: dateBounds, payments }),
    [dateBounds, effectiveOrders, now, payments]
  );

  // How each order was paid (counter / site / waiter / courier, cash or card) or its payment state,
  // the same split as the revenue card; shown on the card and used by the "Payment" filter.
  const paymentKinds = useMemo(() => {
    const docs = paidDocsByOrder(payments);
    return new Map<string, OrderPaymentKind>(effectiveOrders.map((order) => [order.id, orderPaymentKind(order, docs.get(order.id))]));
  }, [effectiveOrders, payments]);

  // Every filter but the type: the chips count from this list, then the type chip narrows it.
  const beforeType = useMemo(() => {
    return effectiveOrders
      // Active = the work: a site card order still waiting for the customer to pay is apart (below).
      .filter((order) => (tab === "all" ? true : tab === "active" ? isActiveOrder(order) && !isAwaitingSitePayment(order) : !isActiveOrder(order)))
      .filter((order) => matchesOrderDate(order, dateBounds))
      .filter((order) => matchesOperationalFilter(order, statusFilter))
      .filter((order) => matchesPaymentFilter(paymentKinds.get(order.id) ?? "pending", paymentFilter, order))
      .filter((order) => matchesEnteredBy(order, enteredByFilter))
      .filter((order) => !search || orderSearchText(order).includes(search));
  }, [dateBounds, effectiveOrders, enteredByFilter, paymentFilter, paymentKinds, search, statusFilter, tab]);
  const kindCounts = useMemo(() => countByKind(beforeType), [beforeType]);

  const filtered = useMemo(
    () =>
      beforeType
        .filter((order) => matchesOrderKind(order, typeFilter))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [beforeType, typeFilter]
  );

  /** Active orders outside the chosen dates (so none is forgotten). */
  const otherDatesActiveCount = useMemo(() => {
    if (tab !== "active" || !dateBounds) return 0;
    return effectiveOrders.filter((order) => isActiveOrder(order) && !isAwaitingSitePayment(order) && !matchesOrderDate(order, dateBounds)).length;
  }, [dateBounds, effectiveOrders, tab]);

  /** Site card orders the customer has not finished paying (the list's dates): apart, folded, not to prepare. */
  const awaitingOrders = useMemo(
    () =>
      effectiveOrders
        .filter((order) => isAwaitingSitePayment(order) && matchesOrderDate(order, dateBounds))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [dateBounds, effectiveOrders]
  );
  const [awaitingOpen, setAwaitingOpen] = useState(false);
  /** Moving on a site card order not paid yet: asked first (paid at the counter / prepare anyway / cancel). */
  const [unpaidAsk, setUnpaidAsk] = useState<{ order: Order; status: OrderStatus } | null>(null);
  const { locale } = useLocale();
  const payCopy = PAY_COPY[payLocale(locale)];


  // "Show more": 20 orders at a time; any filter / search / tab change starts again from 20.
  const listKey = [tab, statusFilter, paymentFilter, typeFilter, enteredByFilter, JSON.stringify(dateFilter), search].join("|");
  const [visible, setVisible] = useState({ key: listKey, count: ORDERS_PAGE_SIZE });
  const visibleCount = visible.key === listKey ? visible.count : ORDERS_PAGE_SIZE;
  const shownOrders = filtered.slice(0, visibleCount);
  const hiddenOrders = filtered.length - shownOrders.length;

  const activeOrders = useMemo(
    () =>
      effectiveOrders
        // The kitchen never sees a site card order the customer has not paid yet.
        .filter((order) => isActiveOrder(order) && !isAwaitingSitePayment(order))
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [effectiveOrders]
  );

  const pushToast = (message: string, type: "success" | "error" = "success") =>
    setToasts((current) => [...current, createToast(message, type)]);

  const changeStatus = async (order: Order, status: OrderStatus, cancelReason?: string) => {
    if (updatesInFlight.current.has(order.id) || order.status === status) return false;
    updatesInFlight.current.add(order.id);
    setUpdatingIds((current) => new Set(current).add(order.id));
    setOptimistic((current) => ({ ...current, [order.id]: status }));

    const result = await updateOrderStatus(order.id, status, {
      cancelReason,
      cancelledBy: user?.email ?? user?.uid ?? "admin",
    });
    if (!result.success) {
      setOptimistic((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
      pushToast(t("admin.orders.statusError"), "error");
    } else {
      pushToast(t("admin.orders.statusSaved"));
    }
    setUpdatingIds((current) => {
      const next = new Set(current);
      next.delete(order.id);
      return next;
    });
    updatesInFlight.current.delete(order.id);
    return result.success;
  };

  const actor = user?.email ?? user?.uid ?? "admin";
  const recordPayment = async (order: Order, paidWith: CounterPaidWith) => {
    const result = await markOrderCounterPaid(order.id, actor, paidWith);
    // Club points for a cash / courier order once it is paid (the server checks the order is paid;
    // a failure here never affects the payment itself).
    if (result.success) void clientAdminFetch("/api/admin/club/award-order", { orderId: order.id }).catch(() => undefined);
    // A site card order paid at the counter instead never printed: print it now (the server checks).
    if (result.success && isCardMethod(order)) printSiteCardNow(order);
    pushToast(t(result.success ? "admin.orders.cashPaidSaved" : "admin.orders.cashPaidError"), result.success ? "success" : "error");
    return result.success;
  };

  /** Prints a site card order that became work without its card payment (once; checked by the server). */
  const printSiteCardNow = (order: Order) => {
    void clientAdminFetch("/api/admin/orders/print-new", { orderId: order.id }).catch(() => undefined);
  };

  /** The answer to "Card on the site — not paid": pay at the counter or prepare anyway, then move it on. */
  const answerUnpaidCard = async (choice: UnpaidCardChoice) => {
    const ask = unpaidAsk;
    if (!ask) return;
    setUnpaidAsk(null);
    if (choice === "prepare") {
      const marked = await markOrderPreparedUnpaid(ask.order, actor);
      if (!marked.success) {
        pushToast(t("admin.orders.statusError"), "error");
        return;
      }
      printSiteCardNow(ask.order);
    } else if (!(await recordPayment(ask.order, choice))) return;
    void changeStatus(ask.order, ask.status);
  };

  /** Status change from a card / kitchen view: cancel opens its dialog, an unpaid delivery asks how it was paid first. */
  const requestStatus = (order: Order, status: OrderStatus) => {
    if (status === "cancelled") {
      setCancelOrder(order);
      return;
    }
    // "Card on the site — not paid, don't prepare": preparing / ready only after a choice.
    if ((status === "preparing" || status === "ready") && isUnpaidCardOrder(order) && order.preparedUnpaid !== true) {
      setUnpaidAsk({ order, status });
      return;
    }
    if (status === "delivered" && isUnpaidOrder(order)) {
      setPaymentAsk(order);
      return;
    }
    void changeStatus(order, status);
  };

  const resendCustomerEmail = async (order: Order) => {
    try {
      const res = await authFetch(`/api/admin/orders/${order.id}/retry-customer-email`, {
        method: "POST",
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || json.ok === false) {
        pushToast(json.error || t("admin.payment.resendEmail"), "error");
        return;
      }
      pushToast(t("admin.payment.resendEmail"));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Email retry failed", "error");
    }
  };

  const resendAdminEmail = async (order: Order) => {
    try {
      const res = await authFetch(`/api/admin/orders/${order.id}/retry-admin-email`, {
        method: "POST",
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || json.ok === false) {
        pushToast(json.error || t("admin.payment.resendAdminEmail"), "error");
        return;
      }
      pushToast(t("admin.payment.resendAdminEmail"));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Admin email retry failed", "error");
    }
  };

  const reprintThermal = async (order: Order) => {
    try {
      const res = await authFetch("/api/admin/printer/reprint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, locale: order.locale }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || json.ok === false) {
        pushToast(json.error || t("admin.printer.reprint", "Reprint"), "error");
        return;
      }
      pushToast(t("admin.orders.thermalReprint", "הדפס מחדש"));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Reprint failed", "error");
    }
  };

  const periodLabel = dateFilterLabel(dateFilter, today, t);
  const countText = (value: number) => (statsUnavailable || (loading && orders.length === 0) ? "—" : value);
  const kpis: { key: StatusFilter; icon: typeof Inbox; value: string | number; hint: string }[] = [
    { key: "received", icon: Inbox, value: countText(stats.received), hint: t("admin.orders.kpi.receivedHint") },
    { key: "preparing", icon: ChefHat, value: countText(stats.preparing), hint: t("admin.orders.kpi.preparingHint") },
    { key: "ready", icon: BadgeCheck, value: countText(stats.ready), hint: t("admin.orders.kpi.readyHint") },
    { key: "delivered", icon: PackageCheck, value: countText(stats.deliveredToday), hint: t("admin.orders.kpi.deliveredHint") },
  ];

  return (
    <div>
      {fromClub && (
        <BackLink href={`${adminPath("club")}?tab=members`} label={t("admin.clubMembers.back")} className="mb-3" />
      )}
      <AdminPageHeader
        title={t("admin.orders.title")}
        subtitle={t("admin.orders.operationsSubtitle")}
        actions={
          <Button variant="turquoise" onClick={() => setKitchenOpen(true)}>
            <ChefHat className="h-4 w-4" />
            {t("admin.orders.kitchenView")}
          </Button>
        }
      />

      <p className="mt-5 text-sm text-coffee/60" data-stats-period>{t("admin.orders.statsFollowDate").replace("{period}", periodLabel)}</p>

      {statsUnavailable && (
        <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}
      {paymentsError && (
        <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{t("admin.orders.paymentsError")}</p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-orders-kpis>
        {kpis.map(({ key, icon: Icon, value, hint }) => (
          <button
            key={key}
            type="button"
            data-kpi={key}
            aria-pressed={statusFilter === key}
            onClick={() => {
              // A second click on the selected card clears it. The cards count from the list's
              // date: keep it, only the tab and the stage change.
              if (statusFilter === key) {
                setStatusFilter("all");
                return;
              }
              setTab(key === "delivered" ? "history" : "active");
              setStatusFilter(key);
            }}
            className={cn(adminKpiCardClickable, "p-4 md:p-4", statusFilter === key && adminKpiCardActive)}
          >
            <span className="mb-2 flex items-center justify-between">
              <Icon className="h-4 w-4 text-turquoise" />
              <KpiChevron />
            </span>
            <span className="block text-2xl font-bold text-dark-brown">{loading && orders.length === 0 ? <Skeleton className="h-8 w-16" /> : value}</span>
            <span className="block text-sm text-coffee/55">{t(`admin.status.${key}`)}</span>
            <span className="mt-1 block text-[11px] leading-4 text-coffee/40">{hint}</span>
            <span className="mt-1 block text-[11px] text-coffee/35">{periodLabel}</span>
          </button>
        ))}
        {/* Revenue: the title opens "paid", each line its own payment method, "awaiting payment" the unpaid ones. */}
        <div className={cn(adminKpiCard, "p-4 md:p-4", paymentFilter !== "all" && adminKpiCardActive)} data-kpi="revenue">
          <button
            type="button"
            onClick={() => togglePayment("paid")}
            aria-pressed={paymentFilter === "paid"}
            className={cn(adminKpiLine, "-m-1 w-[calc(100%+0.5rem)] p-1", paymentFilter === "paid" && adminKpiLineActive)}
            data-kpi-line="paid"
          >
            <span className="mb-2 flex items-center justify-between">
              <Wallet className="h-4 w-4 text-turquoise" />
              <KpiChevron />
            </span>
            <span className="block text-xl font-bold text-turquoise">
              {loading && orders.length === 0 ? <Skeleton className="h-7 w-20" /> : stats.todayRevenue == null ? "—" : displayPrice(stats.todayRevenue)}
            </span>
            <span className="block text-sm text-coffee/55">
              {dateFilter.kind === "today" ? t("admin.orders.todayRevenue") : t("admin.orders.periodRevenue")} · {t("admin.orders.revenue.paid")}
            </span>
            {stats.cashRevenue != null && stats.cardRevenue != null && (
              <span className="mt-1 block text-[11px] leading-4 text-coffee/50">
                {t("admin.orders.cashCard").replace("{cash}", displayPrice(stats.cashRevenue)).replace("{card}", displayPrice(stats.cardRevenue))}
              </span>
            )}
          </button>
          {/* Where the money was taken: the counter's three lines always, waiters / couriers when they took any. */}
          {stats.paymentBreakdown && (
            <ul className="mt-2 space-y-0.5 border-t border-beige-dark/15 pt-2 text-[12px] leading-5 dark:border-white/10" data-payment-breakdown>
              {PAYMENT_BUCKETS.filter((bucket) => MAIN_BUCKETS.has(bucket) || (stats.paymentBreakdown?.[bucket] ?? 0) > 0).map((bucket) => (
                <li key={bucket}>
                  <button
                    type="button"
                    onClick={() => togglePayment(bucket)}
                    aria-pressed={paymentFilter === bucket}
                    className={cn(adminKpiLine, "flex w-full items-baseline justify-between gap-2 px-1", paymentFilter === bucket && adminKpiLineActive)}
                    data-payment-bucket={bucket}
                  >
                    <span className="text-coffee/65">{t(`admin.orders.pay.${bucket}`)}</span>
                    <span className="font-semibold tabular-nums text-dark-brown">{displayPrice(stats.paymentBreakdown?.[bucket] ?? 0)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-[11px] leading-4 text-coffee/40">{t("admin.orders.kpi.revenueHint")}</p>
          {!statsUnavailable && !(loading && orders.length === 0) && (
            <div
              className={cn(
                "mt-2 rounded-lg px-1 py-1 text-xs font-medium",
                stats.pendingCount > 0
                  ? "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"
                  : "bg-beige/40 text-coffee/50 dark:bg-white/5"
              )}
              data-pending-payment
            >
              <button
                type="button"
                onClick={() => togglePayment("unpaid")}
                aria-pressed={paymentFilter === "unpaid"}
                className={cn(adminKpiLine, "flex w-full items-center justify-between gap-1 px-1", paymentFilter === "unpaid" && adminKpiLineActive)}
                data-kpi-line="unpaid"
              >
                <span>
                  {t("admin.orders.revenue.pending")
                    .replace("{amount}", displayPrice(stats.pendingRevenue))
                    .replace("{count}", String(stats.pendingCount))}
                </span>
                <KpiChevron />
              </button>
              {stats.pendingCount > 0 && (
                <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] font-normal" data-pending-split>
                  {(["unpaidCash", "unpaidCard"] as const).map((value) => {
                    const part = value === "unpaidCash" ? stats.pendingCash : stats.pendingCard;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => togglePayment(value)}
                        aria-pressed={paymentFilter === value}
                        className={cn(adminKpiLine, "px-1 underline-offset-2 hover:underline", paymentFilter === value && adminKpiLineActive)}
                        data-kpi-line={value}
                      >
                        {t(value === "unpaidCash" ? "admin.orders.revenue.pendingCash" : "admin.orders.revenue.pendingCard")
                          .replace("{amount}", displayPrice(part.amount))
                          .replace("{count}", String(part.count))}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <p className="mt-1 text-[11px] text-coffee/35">{periodLabel}</p>
        </div>
        {/* Average preparation time: information only (no link, no hover). */}
        <div className={cn(adminKpiCard, "p-4 md:p-4")} data-kpi="prep" data-clickable="no">
          <Timer className="mb-2 h-4 w-4 text-turquoise" />
          <p className="text-xl font-bold text-coffee">
            {loading && orders.length === 0 ? (
              <Skeleton className="h-7 w-16" />
            ) : stats.averagePrepMinutes == null ? (
              "—"
            ) : (
              formatDuration(t, stats.averagePrepMinutes * 60_000)
            )}
          </p>
          <p className="text-sm text-coffee/55">{t("admin.orders.averagePrep")}</p>
          <p className="mt-1 text-[11px] leading-4 text-coffee/40">{t("admin.orders.kpi.prepHint")}</p>
          <p className="mt-1 text-[11px] text-coffee/35">{periodLabel}</p>
        </div>
      </div>
      {stats.overdue > 0 && !statsUnavailable && (
        <button
          type="button"
          aria-pressed={statusFilter === "overdue"}
          className={cn(
            "mt-3 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-amber-800 transition hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-500/15",
            statusFilter === "overdue" && "bg-amber-50 ring-1 ring-amber-400/60 dark:bg-amber-500/15"
          )}
          data-kpi="overdue"
          onClick={() => {
            if (statusFilter === "overdue") {
              setStatusFilter("all");
              return;
            }
            setTab("active");
            setDateFilter({ kind: "all" });
            setStatusFilter("overdue");
          }}
        >
          {t("admin.orders.overdue")}: {stats.overdue}
          <KpiChevron />
        </button>
      )}

      <div className="mt-5 flex gap-2 border-b border-beige-dark/20 dark:border-white/10">
        {(["active", "history", "all"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setTab(value);
              setStatusFilter("all");
            }}
            className={cn(
              "border-b-2 px-4 py-3 text-sm font-semibold",
              tab === value ? "border-turquoise text-turquoise" : "border-transparent text-coffee/55"
            )}
          >
            {t(`admin.orders.tab.${value}`)}
          </button>
        ))}
      </div>

      <OrdersFilterBar
        filters={{ date: dateFilter, status: statusFilter, payment: paymentFilter, enteredBy: enteredByFilter }}
        onChange={(next) => {
          setDateFilter(next.date);
          setStatusFilter(next.status);
          setPaymentFilter(next.payment);
          setEnteredByFilter(next.enteredBy);
        }}
        searchInput={searchInput}
        onSearchInput={setSearchInput}
        typeFilter={typeFilter}
        onTypeFilter={setTypeFilter}
        kindCounts={kindCounts}
        loading={loading}
        today={today}
      />

      {otherDatesActiveCount > 0 && (
        <button
          type="button"
          className="mt-3 block rounded-lg bg-amber-50 px-3 py-2 text-start text-sm font-medium text-amber-800"
          onClick={() => setDateFilter({ kind: "all" })}
        >
          {t(dateFilter.kind === "today" || dateFilter.kind === "week" ? "admin.orders.olderActive" : "admin.orders.otherDatesActive").replace(
            "{count}",
            String(otherDatesActiveCount)
          )}
        </button>
      )}

      {error && orders.length > 0 && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {tab === "active" && awaitingOrders.length > 0 && (
        <section
          className="mt-4 rounded-2xl border-2 border-red-300 bg-red-50/70 dark:border-red-400/40 dark:bg-red-500/10"
          data-awaiting-site-payment={awaitingOrders.length}
        >
          <button
            type="button"
            onClick={() => setAwaitingOpen((open) => !open)}
            aria-expanded={awaitingOpen}
            className="flex w-full items-center gap-2 px-4 py-3 text-start"
            data-awaiting-toggle
          >
            <AlertOctagon className="h-5 w-5 shrink-0 text-red-600 dark:text-red-300" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-bold text-red-800 dark:text-red-200">{payCopy.awaitingTitle.replace("{count}", String(awaitingOrders.length))}</span>
              <span className="block text-xs text-red-800/80 dark:text-red-200/80">{payCopy.awaitingHint}</span>
            </span>
            <ChevronDown className={cn("h-5 w-5 shrink-0 text-red-700 transition-transform dark:text-red-300", awaitingOpen && "rotate-180")} aria-hidden />
          </button>
          {awaitingOpen && (
            <div className="grid items-start gap-4 px-3 pb-3 md:grid-cols-2" data-awaiting-list>
              {awaitingOrders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  expanded={expanded === order.id}
                  updating={updatingIds.has(order.id)}
                  now={now}
                  onToggle={() => setExpanded((current) => (current === order.id ? null : order.id))}
                  onStatusChange={(status) => requestStatus(order, status)}
                  onMarkPaid={(paidWith) => void recordPayment(order, paidWith)}
                  onCancel={() => setCancelOrder(order)}
                  onPrint={() => printKitchenTicket(order)}
                  onThermalReprint={() => void reprintThermal(order)}
                  paymentKind={paymentKinds.get(order.id)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {loading ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed border-beige-dark/30 p-12 text-center text-coffee/55">
          {t("admin.orders.noResults")}
        </div>
      ) : (
        <div className="mt-5 grid items-start gap-4 md:grid-cols-2">
          {shownOrders.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              expanded={expanded === order.id}
              updating={updatingIds.has(order.id)}
              now={now}
              onToggle={() => setExpanded((current) => (current === order.id ? null : order.id))}
              onStatusChange={(status) => requestStatus(order, status)}
              onMarkPaid={isUnpaidOrder(order) ? (paidWith) => void recordPayment(order, paidWith) : undefined}
              couriers={couriers}
              courierSaving={courierSavingId === order.id}
              onAssignCourier={order.orderType === "delivery" ? (courierId) => void assignCourier(order, courierId) : undefined}
              onMarkOutForDelivery={
                order.orderType === "delivery"
                  ? () =>
                      void markOrderOutForDelivery(order.id).then((result) =>
                        pushToast(t(result.success ? "admin.orders.statusSaved" : "admin.orders.statusError"), result.success ? "success" : "error")
                      )
                  : undefined
              }
              onCancel={() => setCancelOrder(order)}
              onPrint={() => printKitchenTicket(order)}
              onThermalReprint={() => void reprintThermal(order)}
              onResendCustomerEmail={() => void resendCustomerEmail(order)}
              onResendAdminEmail={() => void resendAdminEmail(order)}
              onExportPdf={() => exportHtmlAsPdf(order.orderNumber, kitchenTicketHtml(order))}
              onCopyNumber={() => {
                void navigator.clipboard.writeText(order.orderNumber).then(
                  () => pushToast(t("admin.orders.numberCopied")),
                  () => pushToast(t("admin.orders.copyFailed"), "error")
                );
              }}
              onEditItem={(itemIndex) => setExtrasDialog({ order, itemIndex })}
              onPermanentDelete={user && isAdminRole(user.role) ? () => setDeleteOrder(order) : undefined}
              paymentKind={paymentKinds.get(order.id)}
              isClubMember={(() => {
                const email = order.customerEmail?.trim().toLowerCase();
                if (!email) return false;
                return clubMembersByEmail.get(email)?.status === "active";
              })()}
            />
          ))}
        </div>
      )}

      {!loading && hiddenOrders > 0 && (
        <div className="mt-4 flex justify-center">
          <Button
            type="button"
            variant="outline"
            onClick={() => setVisible({ key: listKey, count: visibleCount + ORDERS_PAGE_SIZE })}
          >
            {t("admin.orders.showMore")
              .replace("{count}", String(Math.min(ORDERS_PAGE_SIZE, hiddenOrders)))
              .replace("{total}", String(hiddenOrders))}
          </Button>
        </div>
      )}

      <CancelOrderDialog
        order={cancelOrder}
        open={cancelOrder != null}
        saving={cancelOrder ? updatingIds.has(cancelOrder.id) : false}
        onOpenChange={(open) => !open && setCancelOrder(null)}
        onConfirm={(reason) => {
          if (!cancelOrder) return;
          void changeStatus(cancelOrder, "cancelled", reason).then((saved) => {
            if (saved) setCancelOrder(null);
          });
        }}
      />
      <PaymentReceivedDialog
        order={paymentAsk}
        onClose={() => setPaymentAsk(null)}
        onAnswer={(payment) => {
          const order = paymentAsk;
          setPaymentAsk(null);
          if (!order) return;
          void changeStatus(order, "delivered").then((saved) => {
            if (!saved) return;
            if (payment === "none") void logDeliveredUnpaid(order, actor);
            else void recordPayment(order, payment);
          });
        }}
      />
      {unpaidAsk && (
        <UnpaidCardDialog
          orderNumber={unpaidAsk.order.orderNumber}
          total={unpaidAsk.order.total}
          onCancel={() => setUnpaidAsk(null)}
          onChoose={(choice) => void answerUnpaidCard(choice)}
        />
      )}
      <PermanentDeleteOrderDialog
        order={deleteOrder}
        open={deleteOrder != null}
        onOpenChange={(open) => !open && setDeleteOrder(null)}
        onDeleted={() => pushToast(t("admin.orders.permanentlyDeleted"))}
      />
      <OrderItemExtrasDialog
        order={extrasDialog?.order ?? null}
        itemIndex={extrasDialog?.itemIndex ?? null}
        open={extrasDialog != null}
        onOpenChange={(open) => !open && setExtrasDialog(null)}
      />
      <KitchenView
        open={kitchenOpen}
        orders={activeOrders}
        now={now}
        updatingIds={updatingIds}
        onClose={() => setKitchenOpen(false)}
        onStatusChange={requestStatus}
        onCancel={setCancelOrder}
        onPrint={printKitchenTicket}
        onThermalReprint={(order) => void reprintThermal(order)}
      />
      <AdminToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))}
      />
    </div>
  );
}
