"use client";

import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { motion } from "framer-motion";
import {
  Package,
  ClipboardList,
  Users,
  TrendingUp,
  Calendar,
  Star,
  Layers,
  Camera,
  Clock,
  ChevronRight,
  CreditCard,
} from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
} from "recharts";
import { useProducts } from "@/hooks/useProducts";
import { useCustomers } from "@/hooks/useCustomers";
import { useOrders } from "@/hooks/useOrders";
import { useAllCategories } from "@/hooks/useProducts";
import { displayPrice } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { useLocalizedName } from "@/lib/i18n/use-localized-name";
import { useAuth } from "@/components/providers/auth-provider";
import { canManageUsers } from "@/lib/auth/roles";
import { useAdminPath } from "@/hooks/useAdminPath";
import { AdminPageHeader } from "./components/admin-page-header";
import { AdminKpiCard } from "./components/admin-kpi-card";
import { AdminCard } from "./components/admin-card";
import { AdminEmptyState } from "./components/admin-empty-state";
import { QrLinksGrid } from "./qr-links-admin";
import { DashboardReportsWidget } from "@/features/admin/reports/dashboard-reports-widget";
import { FinanceDashboardWidget } from "@/features/admin/finance-dashboard-widget";
import { BreakEvenDashboardWidget } from "@/features/admin/breakeven/breakeven-widget";
import { isActiveOrder } from "@/lib/orders/status";
import { subscribeToPaymentFacts } from "@/services/orderService";
import type { VerifiedPayment } from "@/lib/orders/dashboard";
import { dashboardSales, paidMonthSales, salesByDay } from "@/lib/orders/sales-summary";
import { ordersQuery, type OrdersLink } from "@/lib/orders/orders-link";
import { isAwaitingSitePayment, isUnpaidOrder } from "@/lib/orders/payment-state";
import { PAY_COPY, PAY_TONE, payLocale, payStateOf } from "@/lib/orders/payment-label";
import { adminKpiLine } from "./components/admin-styles";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/types";


/**
 * "Unfinished card payments: N" — site card orders the customer did not finish paying, kept out of
 * every card above; one red line to Admin → "Unfinished orders" (nothing when there are none).
 */
export function UnfinishedCardLine({ href, count, amount }: { href: string; count: number; amount: number }) {
  const t = useT();
  if (count <= 0) return null;
  return (
    <Link
      href={href}
      data-unfinished-line={count}
      className="flex items-center gap-3 rounded-2xl border-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-bold text-red-800 transition-colors hover:bg-red-100 dark:border-red-400/40 dark:bg-red-500/10 dark:text-red-200 dark:hover:bg-red-500/20"
    >
      <CreditCard className="h-5 w-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        {t("admin.unfinished.dashboardLine").replace("{count}", String(count))}
        <span className="ms-2 font-medium tabular-nums opacity-80">· {displayPrice(amount)}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 rtl:-scale-x-100" aria-hidden />
    </Link>
  );
}

export function AdminDashboard() {
  const t = useT();
  const nameOf = useLocalizedName();
  const { user } = useAuth();
  const isAdmin = Boolean(user && canManageUsers(user.role));
  const adminPath = useAdminPath();
  const router = useRouter();
  const ordersHref = (link: OrdersLink) => `${adminPath("orders")}${ordersQuery(link)}`;
  const { products, loading: productsLoading } = useProducts();
  const { categories, loading: categoriesLoading } = useAllCategories();
  const { customers, loading: customersLoading } = useCustomers();
  const { orders: allOrders, loading: ordersLoading } = useOrders();
  // A site card order the customer did not finish paying is not counted or listed here (only the
  // red line to Admin → "Unfinished orders").
  const orders = useMemo(() => allOrders.filter((o) => !isAwaitingSitePayment(o)), [allOrders]);

  const loading = productsLoading || customersLoading || ordersLoading || categoriesLoading;

  // Payment records (refunds, card payments): the same source as Admin → Orders "Revenue · paid".
  const [payments, setPayments] = useState<VerifiedPayment[]>([]);
  useEffect(() => subscribeToPaymentFacts(setPayments, () => setPayments([])), []);

  const { locale } = useLocale();
  const metrics = useMemo(() => {
    const now = new Date();
    const sales = dashboardSales(allOrders, payments, now);
    const dayFormat = new Intl.DateTimeFormat(locale === "ar" ? "ar-u-nu-latn" : locale === "en" ? "en-GB" : "he-IL", {
      weekday: "short",
      timeZone: "UTC",
    });
    const chartData = salesByDay(orders, payments, now).map((point) => ({
      // The date itself, for a click on that day (opens its orders).
      date: point.day,
      day: dayFormat.format(new Date(`${point.day}T12:00:00Z`)),
      sales: point.sales,
      orders: point.orders,
    }));

    // What sold this month, from paid orders (by quantity).
    const month = paidMonthSales(orders, payments, products, now);
    const productById = new Map(products.map((p) => [p.id, p]));
    const categoryById = new Map(categories.map((c) => [c.id, c]));
    const popularProducts = month.products.slice(0, 6).map((row) => {
      const product = productById.get(row.productId);
      return { name: (product ? nameOf(product) : row.name).slice(0, 14), count: row.quantity };
    });
    const topCategories = month.categories.slice(0, 6).flatMap((row) => {
      const category = categoryById.get(row.categoryId);
      return category ? [{ name: nameOf(category).slice(0, 14), count: row.quantity }] : [];
    });

    return {
      sales,
      activeOrders: orders.filter((o) => isActiveOrder(o)).length,
      chartData,
      popularProducts: popularProducts.length ? popularProducts : [{ name: "—", count: 0 }],
      topCategories: topCategories.length ? topCategories : [{ name: "—", count: 0 }],
    };
  }, [allOrders, orders, payments, products, categories, nameOf, locale]);

  const statusLabel = (status: OrderStatus) => t(`admin.status.${status}`);
  const fill = (key: string, values: Record<string, string | number>) =>
    Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), t(key));

  const { unpaidToday, unpaidMonth } = metrics.sales;
  const statsCards: Array<ComponentProps<typeof AdminKpiCard> & { key: string }> = [
    {
      key: "active",
      label: t("admin.dashboard.activeOrders"),
      value: metrics.activeOrders,
      icon: Layers,
      colorClass: "text-amber-600 dark:text-amber-400",
      bgClass: "bg-amber-500/10",
      // Every active order, from any day (the orders page opens on "today" otherwise).
      href: ordersHref({ tab: "active", date: "all" }),
    },
    {
      key: "today-paid",
      label: t("admin.dashboard.todaySalesPaid"),
      value: displayPrice(metrics.sales.today.amount),
      icon: Calendar,
      colorClass: "text-turquoise dark:text-teal-300",
      bgClass: "bg-turquoise/10",
      href: ordersHref({ tab: "all", payment: "paid", date: "today" }),
    },
    {
      // Not paid: the big number is today; this month under it. Opens today's unpaid orders (or the
      // month's, when today has none).
      key: "unpaid",
      label: t("admin.dashboard.unpaidCard"),
      value: displayPrice(unpaidToday.amount),
      icon: Clock,
      colorClass: unpaidToday.count > 0 ? "text-amber-700 dark:text-amber-300" : "text-coffee/70 dark:text-white/70",
      bgClass: "bg-amber-500/10",
      hint: fill("admin.dashboard.unpaidTodayCount", { count: unpaidToday.count }),
      children: (
        <p
          className={cn("mt-0.5 text-xs", unpaidMonth.count > 0 ? "text-amber-700 dark:text-amber-300" : "text-coffee/55 dark:text-white/50")}
          data-kpi-month
        >
          {fill("admin.dashboard.unpaidMonthLine", { amount: displayPrice(unpaidMonth.amount), count: unpaidMonth.count })}
        </p>
      ),
      href: ordersHref({ tab: "all", payment: "unpaid", date: unpaidToday.count > 0 || unpaidMonth.count === 0 ? "today" : "month" }),
    },
    {
      key: "orders-today",
      label: t("admin.dashboard.ordersToday"),
      value: metrics.sales.ordersToday,
      icon: ClipboardList,
      colorClass: "text-turquoise dark:text-teal-300",
      bgClass: "bg-turquoise/10",
      href: ordersHref({ tab: "all", date: "today" }),
    },
    {
      // Revenue = this month, paid only (by when it was paid).
      key: "month-paid",
      label: t("admin.dashboard.monthRevenuePaid"),
      value: displayPrice(metrics.sales.month.amount),
      icon: TrendingUp,
      colorClass: "text-[#8A6327] dark:text-gold",
      bgClass: "bg-gold/10",
      href: ordersHref({ tab: "all", payment: "paid", date: "month" }),
    },
    {
      key: "customers",
      label: t("admin.dashboard.customers"),
      value: customers.length,
      icon: Users,
      colorClass: "text-coffee dark:text-white/80",
      bgClass: "bg-coffee/10",
      href: adminPath("customers"),
    },
    {
      key: "products",
      label: t("admin.dashboard.products"),
      value: products.length,
      icon: Package,
      colorClass: "text-turquoise dark:text-teal-300",
      bgClass: "bg-turquoise/10",
      href: adminPath("products"),
    },
  ];

  /** A click on a day in the 7-day charts: that day's orders. */
  const openChartDay = (state: { activeIndex?: unknown } | null | undefined) => {
    const index = Number(state?.activeIndex);
    const point = Number.isInteger(index) ? metrics.chartData[index] : undefined;
    if (point) router.push(ordersHref({ tab: "all", date: { from: point.date } }));
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={t("admin.dashboard.title")}
        actions={
          <Link href={`${adminPath("costing")}?capture=1`} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-turquoise px-5 text-base font-semibold text-ivory">
            <Camera className="h-5 w-5" />
            {t("admin.inventory.smart.camera")}
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7 md:gap-4">
        {statsCards.map(({ key, ...card }, i) => (
          <AdminKpiCard key={key} data-kpi={key} {...card} loading={loading} index={i} />
        ))}
      </div>

      {!loading && (
        <UnfinishedCardLine href={adminPath("unfinished-orders")} count={metrics.sales.unfinishedCard.count} amount={metrics.sales.unfinishedCard.amount} />
      )}

      <AdminCard
        title={t("admin.dashboard.recentOrders")}
        action={
          <Link href={adminPath("orders")} className="text-xs font-medium text-turquoise transition-colors hover:underline">
            {t("admin.dashboard.viewAll")}
          </Link>
        }
        delay={0.05}
      >
        <div className="space-y-2">
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))
          ) : orders.length === 0 ? (
            <AdminEmptyState icon={ClipboardList} title={t("admin.dashboard.noOrders")} className="border-0 shadow-none" />
          ) : (
            orders.slice(0, 8).map((order) => {
              const unpaid = isUnpaidOrder(order);
              const siteCard = unpaid && payStateOf(order).kind === "siteCard";
              return (
                <Link
                  key={order.id}
                  href={`${adminPath("orders")}?order=${encodeURIComponent(order.id)}`}
                  data-recent-order={order.id}
                  className={cn(
                    adminKpiLine,
                    "flex items-center justify-between gap-3 rounded-xl border border-beige-dark/10 bg-beige/20 px-4 py-3 hover:border-turquoise/40 dark:border-white/5 dark:bg-white/5 dark:hover:bg-white/10"
                  )}
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate text-sm font-medium text-dark-brown">
                      {order.orderNumber}
                      {unpaid && (
                        <span
                          data-unpaid-badge={siteCard ? "siteCard" : "unpaid"}
                          className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold", PAY_TONE[siteCard ? "siteCard" : "unpaid"])}
                        >
                          {siteCard ? PAY_COPY[payLocale(locale)].siteCardShort : t("admin.dashboard.notPaidBadge")}
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-coffee/50">{order.customerName}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="text-end">
                      <p className="text-sm font-bold text-coffee">{displayPrice(order.total)}</p>
                      <p className="text-[10px] text-coffee/50">{statusLabel(order.status)}</p>
                    </div>
                    <ChevronRight aria-hidden className="h-4 w-4 text-coffee/35 transition-transform group-hover:text-turquoise rtl:-scale-x-100 dark:text-white/35 dark:group-hover:text-teal-300" />
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </AdminCard>

      <BreakEvenDashboardWidget />

      <FinanceDashboardWidget />

      <DashboardReportsWidget />

      <div className="grid gap-4 lg:grid-cols-2">
        <AdminCard title={t("admin.dashboard.salesChart")} delay={0.15}>
          <p className="-mt-1 mb-2 text-xs text-coffee/50">{t("admin.dashboard.chartDayHint")}</p>
          <div className="h-52 md:h-56">
            {loading ? (
              <Skeleton className="h-full w-full rounded-xl" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.chartData} onClick={openChartDay} className="cursor-pointer" data-chart-days="sales">
                  <defs>
                    <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#007A80" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#007A80" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="#3D2B2440" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#3D2B2440" />
                  <Tooltip formatter={(v) => displayPrice(Number(v))} />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    stroke="#007A80"
                    fill="url(#salesGrad)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </AdminCard>

        <AdminCard title={t("admin.dashboard.ordersChart")} delay={0.18}>
          <p className="-mt-1 mb-2 text-xs text-coffee/50">{t("admin.dashboard.chartDayHint")}</p>
          <div className="h-52 md:h-56">
            {loading ? (
              <Skeleton className="h-full w-full rounded-xl" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.chartData} onClick={openChartDay} className="cursor-pointer" data-chart-days="orders">
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="#3D2B2440" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#3D2B2440" />
                  <Tooltip />
                  <Bar dataKey="orders" fill="#3D2B24" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </AdminCard>

        <AdminCard
          title={t("admin.dashboard.popularProducts")}
          icon={<Star className="h-4 w-4 text-gold" />}
          delay={0.2}
        >
          <div className="h-52 md:h-56">
            {loading ? (
              <Skeleton className="h-full w-full rounded-xl" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.popularProducts}>
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} stroke="#3D2B2440" />
                  <YAxis hide />
                  <Tooltip />
                  <Bar dataKey="count" fill="#D4A76A" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </AdminCard>

        <AdminCard title={t("admin.dashboard.topCategories")} delay={0.22}>
          <div className="h-52 md:h-56">
            {loading ? (
              <Skeleton className="h-full w-full rounded-xl" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.topCategories}>
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} stroke="#3D2B2440" />
                  <YAxis hide />
                  <Tooltip />
                  <Bar dataKey="count" fill="#007A80" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </AdminCard>
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-dark-brown">{t("admin.qr.title")}</h2>
        {/* The waiters' QR: Admin only (the server refuses anyone else too). */}
        <QrLinksGrid withWaiters={isAdmin} waitersReplace={false} />
      </div>
    </div>
  );
}
