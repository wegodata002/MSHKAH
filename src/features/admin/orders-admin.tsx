"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDeepLinkParams } from "@/hooks/useDeepLinkParams";
import { BadgeCheck, ChefHat, ChevronLeft, ChevronRight, Inbox, PackageCheck, Search, Timer, Wallet, X } from "lucide-react";
import { BackLink } from "@/components/layout/back-link";
import { useAdminPath } from "@/hooks/useAdminPath";
import { useOrders } from "@/hooks/useOrders";
import { useClubMembers } from "@/hooks/useClubMembers";
import { updateOrderStatus } from "@/services";
import { markOrderCashPaid, markOrderOutForDelivery, subscribeToPaymentFacts } from "@/services/orderService";
import { useAuth } from "@/components/providers/auth-provider";
import { OrderItemExtrasDialog } from "@/features/admin/orders/order-item-extras-dialog";
import { OrderCard } from "@/features/admin/orders/order-card";
import type { CourierOption } from "@/features/admin/orders/order-courier-picker";
import { CancelOrderDialog } from "@/features/admin/orders/cancel-order-dialog";
import { PaymentReceivedDialog } from "@/features/admin/orders/payment-received-dialog";
import { PermanentDeleteOrderDialog } from "@/features/admin/orders/permanent-delete-dialog";
import { isAdminRole } from "@/lib/auth/roles";
import { KitchenView } from "@/features/admin/orders/kitchen-view";
import { AdminToastStack, createToast, type AdminToast } from "@/features/admin/components/admin-toast";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { displayPrice, cn } from "@/lib/utils";
import {
  isActiveOrder,
  orderSearchText,
} from "@/lib/orders/operations";
import {
  computeOrderDashboard,
  isAwaitingCashPayment,
  matchesOperationalFilter,
  PAYMENT_BUCKETS,
  type OrderStatsPeriod,
  type PaymentBucket,
  type VerifiedPayment,
} from "@/lib/orders/dashboard";

/** Always shown in the revenue box; the waiter / courier lines only when they took money. */
const MAIN_BUCKETS = new Set<PaymentBucket>(["counterCash", "counterCard", "online"]);
import {
  OPERATIONAL_FILTERS,
  type OperationalOrderStatus,
} from "@/lib/orders/status";
import { formatDuration } from "@/lib/orders/format-age";
import { kitchenTicketHtml, printKitchenTicket } from "@/lib/orders/kitchen-ticket";
import { exportHtmlAsPdf } from "@/lib/export-pdf";
import { useT } from "@/components/providers/locale-provider";
import { useAuthFetch } from "@/lib/auth/auth-fetch";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { AdminPageHeader } from "./components/admin-page-header";
import type { Order, OrderStatus } from "@/types";
import { OrderNamesProvider } from "@/features/admin/orders/order-names";
import {
  countByKind,
  jerusalemToday,
  matchesEnteredBy,
  matchesOrderDate,
  matchesOrderKind,
  matchesPaymentFilter,
  normalizeRange,
  orderPaymentKind,
  paidDocsByOrder,
  PAYMENT_STATE_FILTERS,
  orderDateBounds,
  ORDER_KINDS,
  shiftDay,
  type OrderDateFilter,
  type OrderEnteredByFilter,
  type OrderKindFilter,
  type OrderPaymentFilter,
  type OrderPaymentKind,
} from "@/lib/orders/list-filters";

const ORDERS_PAGE_SIZE = 20;

type OrdersTab = "active" | "history";
type StatusFilter = OperationalOrderStatus | "all" | "overdue";

const PERIODS: OrderStatsPeriod[] = ["today", "yesterday", "7d", "30d", "all"];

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
  const [statsPeriod, setStatsPeriod] = useState<OrderStatsPeriod>("today");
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
  /** Cash order being marked "delivered" while its payment is not recorded yet. */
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

  const stats = useMemo(
    () => computeOrderDashboard(effectiveOrders, new Date(now), { period: statsPeriod, payments }),
    [effectiveOrders, now, payments, statsPeriod]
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

  // How each order was paid (counter / site / waiter / courier, cash or card) or its payment state,
  // the same split as the revenue card; shown on the card and used by the "Payment" filter.
  const paymentKinds = useMemo(() => {
    const docs = paidDocsByOrder(payments);
    return new Map<string, OrderPaymentKind>(effectiveOrders.map((order) => [order.id, orderPaymentKind(order, docs.get(order.id))]));
  }, [effectiveOrders, payments]);

  // Every filter but the type: the chips count from this list, then the type chip narrows it.
  const beforeType = useMemo(() => {
    return effectiveOrders
      .filter((order) => (tab === "active" ? isActiveOrder(order) : !isActiveOrder(order)))
      .filter((order) => matchesOrderDate(order, dateBounds))
      .filter((order) => matchesOperationalFilter(order, statusFilter))
      .filter((order) => matchesPaymentFilter(paymentKinds.get(order.id) ?? "pending", paymentFilter))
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
    return effectiveOrders.filter((order) => isActiveOrder(order) && !matchesOrderDate(order, dateBounds)).length;
  }, [dateBounds, effectiveOrders, tab]);

  const chooseDate = (kind: OrderDateFilter["kind"]) =>
    setDateFilter((current) =>
      kind === "range"
        ? current.kind === "range"
          ? current
          : { kind: "range", from: today, to: "" }
        : ({ kind } as OrderDateFilter)
    );
  const range = dateFilter.kind === "range" ? normalizeRange(dateFilter.from, dateFilter.to) : null;
  /** ‹ › move the chosen day (or the whole range) one day back / forward, never past today. */
  const shiftRange = (by: number) => {
    if (!range) return;
    if (by > 0 && range.to >= today) return;
    setDateFilter({
      kind: "range",
      from: shiftDay(range.from, by),
      to: range.to === range.from ? "" : shiftDay(range.to, by),
    });
  };
  const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
  const rangeLabel = range ? (range.from === range.to ? shortDay(range.from) : `${shortDay(range.from)}–${shortDay(range.to)}`) : "";

  // "Show more": 20 orders at a time; any filter / search / tab change starts again from 20.
  const listKey = [tab, statusFilter, paymentFilter, typeFilter, enteredByFilter, JSON.stringify(dateFilter), search].join("|");
  const [visible, setVisible] = useState({ key: listKey, count: ORDERS_PAGE_SIZE });
  const visibleCount = visible.key === listKey ? visible.count : ORDERS_PAGE_SIZE;
  const shownOrders = filtered.slice(0, visibleCount);
  const hiddenOrders = filtered.length - shownOrders.length;

  const activeOrders = useMemo(
    () =>
      effectiveOrders
        .filter((order) => isActiveOrder(order))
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

  const recordCashPayment = async (order: Order) => {
    const result = await markOrderCashPaid(order.id, user?.email ?? user?.uid ?? "admin");
    // Club points for a cash / courier order once it is paid (the server checks the order is paid;
    // a failure here never affects the payment itself).
    if (result.success) void clientAdminFetch("/api/admin/club/award-order", { orderId: order.id }).catch(() => undefined);
    pushToast(t(result.success ? "admin.orders.cashPaidSaved" : "admin.orders.cashPaidError"), result.success ? "success" : "error");
    return result.success;
  };

  /** Status change from a card / kitchen view: cancel opens its dialog, unpaid cash delivery asks first. */
  const requestStatus = (order: Order, status: OrderStatus) => {
    if (status === "cancelled") {
      setCancelOrder(order);
      return;
    }
    if (status === "delivered" && isAwaitingCashPayment(order)) {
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

  const periodLabel = t(
    statsPeriod === "today"
      ? "admin.orders.today"
      : statsPeriod === "yesterday"
        ? "admin.orders.period.yesterday"
        : statsPeriod === "7d"
          ? "admin.orders.lastWeek"
          : statsPeriod === "30d"
            ? "admin.orders.period.days30"
            : "admin.orders.period.all"
  );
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

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-coffee/60">{periodLabel}</p>
        <Select value={statsPeriod} onValueChange={(value) => setStatsPeriod(value as OrderStatsPeriod)}>
          <SelectTrigger className="w-full sm:w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            {PERIODS.map((value) => (
              <SelectItem key={value} value={value}>
                {t(
                  value === "today"
                    ? "admin.orders.today"
                    : value === "yesterday"
                      ? "admin.orders.period.yesterday"
                      : value === "7d"
                        ? "admin.orders.lastWeek"
                        : value === "30d"
                          ? "admin.orders.period.days30"
                          : "admin.orders.period.all"
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {statsUnavailable && (
        <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}
      {paymentsError && (
        <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{t("admin.orders.paymentsError")}</p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map(({ key, icon: Icon, value, hint }) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key === "delivered" ? "history" : "active");
              // Stage cards are live counts of all active orders; only "delivered" follows the period.
              setDateFilter(
                key !== "delivered"
                  ? { kind: "all" }
                  : statsPeriod === "today"
                    ? { kind: "today" }
                    : statsPeriod === "yesterday"
                      ? { kind: "yesterday" }
                      : statsPeriod === "7d"
                        ? { kind: "week" }
                        : statsPeriod === "30d"
                          ? { kind: "range", from: shiftDay(today, -29), to: today }
                          : { kind: "all" }
              );
              setStatusFilter(key);
            }}
            className={cn(
              "min-w-0 rounded-2xl border bg-warm-white p-4 text-start shadow-soft transition hover:border-turquoise/40",
              statusFilter === key ? "border-turquoise" : "border-beige-dark/15"
            )}
          >
            <Icon className="mb-2 h-4 w-4 text-turquoise" />
            <p className="text-2xl font-bold text-dark-brown">{loading && orders.length === 0 ? <Skeleton className="h-8 w-16" /> : value}</p>
            <p className="text-sm text-coffee/55">{t(`admin.status.${key}`)}</p>
            <p className="mt-1 text-[11px] leading-4 text-coffee/40">{hint}</p>
            <p className="mt-1 text-[11px] text-coffee/35">{periodLabel}</p>
          </button>
        ))}
        <div className="min-w-0 rounded-2xl border border-beige-dark/15 bg-warm-white p-4 shadow-soft">
          <Wallet className="mb-2 h-4 w-4 text-turquoise" />
          <p className="text-xl font-bold text-turquoise">
            {loading && orders.length === 0 ? <Skeleton className="h-7 w-20" /> : stats.todayRevenue == null ? "—" : displayPrice(stats.todayRevenue)}
          </p>
          <p className="text-sm text-coffee/55">
            {statsPeriod === "today" ? t("admin.orders.todayRevenue") : t("admin.orders.periodRevenue")} · {t("admin.orders.revenue.paid")}
          </p>
          {stats.cashRevenue != null && stats.cardRevenue != null && (
            <p className="mt-1 text-[11px] leading-4 text-coffee/50">
              {t("admin.orders.cashCard").replace("{cash}", displayPrice(stats.cashRevenue)).replace("{card}", displayPrice(stats.cardRevenue))}
            </p>
          )}
          {/* Where the money was taken: the counter's three lines always, waiters / couriers when they took any. */}
          {stats.paymentBreakdown && (
            <dl className="mt-2 space-y-0.5 border-t border-beige-dark/15 pt-2 text-[12px] leading-5" data-payment-breakdown>
              {PAYMENT_BUCKETS.filter((bucket) => MAIN_BUCKETS.has(bucket) || (stats.paymentBreakdown?.[bucket] ?? 0) > 0).map((bucket) => (
                <div key={bucket} className="flex items-baseline justify-between gap-2" data-payment-bucket={bucket}>
                  <dt className="text-coffee/65">{t(`admin.orders.pay.${bucket}`)}</dt>
                  <dd className="font-semibold tabular-nums text-dark-brown">{displayPrice(stats.paymentBreakdown?.[bucket] ?? 0)}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className="mt-1 text-[11px] leading-4 text-coffee/40">{t("admin.orders.kpi.revenueHint")}</p>
          {!statsUnavailable && !(loading && orders.length === 0) && (
            <p
              className={cn(
                "mt-2 rounded-lg px-2 py-1 text-xs font-medium",
                stats.pendingCount > 0 ? "bg-amber-50 text-amber-800" : "bg-beige/40 text-coffee/50"
              )}
            >
              {t("admin.orders.revenue.pending")
                .replace("{amount}", displayPrice(stats.pendingRevenue))
                .replace("{count}", String(stats.pendingCount))}
            </p>
          )}
          <p className="mt-1 text-[11px] text-coffee/35">{periodLabel}</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-beige-dark/15 bg-warm-white p-4 shadow-soft">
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
          className="mt-3 text-sm font-medium text-amber-800"
          onClick={() => {
            setTab("active");
            setDateFilter({ kind: "all" });
            setStatusFilter("overdue");
          }}
        >
          {t("admin.orders.overdue")}: {stats.overdue}
        </button>
      )}

      <div className="mt-5 flex gap-2 border-b border-beige-dark/20">
        {(["active", "history"] as const).map((value) => (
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

      <div className="mt-4 grid gap-3 rounded-2xl bg-warm-white p-3 shadow-soft sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative sm:col-span-2">
          <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-coffee/40" />
          <input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={t("admin.orders.searchV2")}
            className="h-10 w-full rounded-xl border border-beige-dark/30 bg-warm-white ps-10 pe-3 text-sm"
          />
        </div>
        <Select value={dateFilter.kind} onValueChange={(value) => chooseDate(value as OrderDateFilter["kind"])}>
          <SelectTrigger aria-label={t("admin.orders.filter.date")} data-orders-date>
            <span className="flex min-w-0 items-center gap-1">
              <span className="shrink-0 text-coffee/50">{t("admin.orders.filter.date")}:</span>
              {range ? (
                <span dir="ltr" className="truncate tabular-nums">{rangeLabel}</span>
              ) : (
                <SelectValue />
              )}
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="today">{t("admin.orders.today")}</SelectItem>
            <SelectItem value="yesterday">{t("admin.orders.period.yesterday")}</SelectItem>
            <SelectItem value="week">{t("admin.orders.lastWeek")}</SelectItem>
            <SelectItem value="range">{t("admin.orders.date.pick")}</SelectItem>
            <SelectItem value="all">{t("admin.orders.allDates")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as StatusFilter)}>
          <SelectTrigger aria-label={t("admin.orders.filter.status")}>
            <span className="flex min-w-0 items-center gap-1">
              <span className="shrink-0 text-coffee/50">{t("admin.orders.filter.status")}:</span>
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("admin.status.all")}</SelectItem>
            <SelectItem value="overdue">{t("admin.orders.overdue")}</SelectItem>
            {OPERATIONAL_FILTERS.map((status) => (
              <SelectItem key={status} value={status}>{t(`admin.status.${status}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={paymentFilter} onValueChange={(value) => setPaymentFilter(value as OrderPaymentFilter)}>
          <SelectTrigger aria-label={t("admin.orders.filter.payment")} data-orders-payment>
            <span className="flex min-w-0 items-center gap-1">
              <span className="shrink-0 text-coffee/50">{t("admin.orders.filter.payment")}:</span>
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("admin.orders.allPayments")}</SelectItem>
            <SelectItem value="paid">{t("admin.orders.payFilter.paidAll")}</SelectItem>
            {/* Where it was paid: the same lines as the revenue card. */}
            <div role="separator" className="mx-2 my-1 h-px bg-beige-dark/20" />
            {PAYMENT_BUCKETS.map((bucket) => (
              <SelectItem key={bucket} value={bucket}>{t(`admin.orders.pay.${bucket}`)}</SelectItem>
            ))}
            <div role="separator" className="mx-2 my-1 h-px bg-beige-dark/20" />
            {PAYMENT_STATE_FILTERS.map((state) => (
              <SelectItem key={state} value={state}>{t(`admin.payment.${state}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={enteredByFilter} onValueChange={(value) => setEnteredByFilter(value as OrderEnteredByFilter)}>
          <SelectTrigger aria-label={t("admin.orders.filter.enteredBy")} data-orders-entered-by>
            <span className="flex min-w-0 items-center gap-1">
              <span className="shrink-0 text-coffee/50">{t("admin.orders.filter.enteredBy")}:</span>
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("admin.orders.enteredBy.all")}</SelectItem>
            <SelectItem value="customer">{t("admin.orders.enteredBy.customer")}</SelectItem>
            <SelectItem value="staff">{t("admin.orders.enteredBy.staff")}</SelectItem>
          </SelectContent>
        </Select>

        {dateFilter.kind === "range" && (
          <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-6" data-orders-range>
            <label className="flex flex-col gap-1 text-xs text-coffee/60">
              {t("admin.orders.date.from")}
              <Input
                type="date"
                value={dateFilter.from}
                max={today}
                onChange={(event) => setDateFilter({ ...dateFilter, from: event.target.value })}
                className="h-10 w-40"
                data-orders-range-from
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-coffee/60">
              {t("admin.orders.date.to")}
              <Input
                type="date"
                value={dateFilter.to}
                min={dateFilter.from || undefined}
                max={today}
                onChange={(event) => setDateFilter({ ...dateFilter, to: event.target.value })}
                className="h-10 w-40"
                data-orders-range-to
              />
            </label>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-10 w-10"
                aria-label={t("admin.orders.date.prevDay")}
                title={t("admin.orders.date.prevDay")}
                disabled={!range}
                onClick={() => shiftRange(-1)}
              >
                <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-10 w-10"
                aria-label={t("admin.orders.date.nextDay")}
                title={t("admin.orders.date.nextDay")}
                disabled={!range || range.to >= today}
                onClick={() => shiftRange(1)}
              >
                <ChevronRight className="h-4 w-4 rtl:rotate-180" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-10 gap-1 px-3 text-sm text-coffee/70"
                onClick={() => setDateFilter({ kind: "today" })}
                data-orders-range-clear
              >
                <X className="h-4 w-4" />
                {t("admin.orders.date.clear")}
              </Button>
            </div>
            <p className="basis-full text-[11px] text-coffee/45">{t("admin.orders.date.hint")}</p>
          </div>
        )}
      </div>

      {/* Where the orders came from: one chip per kind, with how many match the other filters. */}
      <div
        className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible"
        role="group"
        aria-label={t("admin.orders.filter.type")}
        data-orders-kind-chips
      >
        {(["all", ...ORDER_KINDS] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={typeFilter === kind}
            onClick={() => setTypeFilter(kind)}
            data-orders-kind={kind}
            className={cn(
              "inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition",
              typeFilter === kind
                ? "border-turquoise bg-turquoise text-white"
                : "border-beige-dark/30 bg-warm-white text-coffee/75 hover:border-turquoise/50"
            )}
          >
            {t(`admin.orders.kind.${kind}`)}
            <span
              className={cn(
                "min-w-[1.5rem] rounded-full px-1.5 text-center text-xs tabular-nums",
                typeFilter === kind ? "bg-white/25 text-white" : "bg-beige/60 text-coffee/70"
              )}
            >
              {loading ? "…" : kindCounts[kind]}
            </span>
          </button>
        ))}
      </div>

      {statusFilter !== "all" && (
        <button className="mt-3 text-sm text-turquoise" onClick={() => setStatusFilter("all")}>
          {statusFilter === "overdue" ? t("admin.orders.overdue") : t(`admin.status.${statusFilter}`)} ×
        </button>
      )}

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
              onMarkCashPaid={isAwaitingCashPayment(order) ? () => void recordCashPayment(order) : undefined}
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
        onAnswer={(paid) => {
          const order = paymentAsk;
          setPaymentAsk(null);
          if (!order) return;
          void changeStatus(order, "delivered").then((saved) => {
            if (saved && paid) void recordCashPayment(order);
          });
        }}
      />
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
