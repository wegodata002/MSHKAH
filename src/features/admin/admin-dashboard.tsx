"use client";

import { useEffect, useMemo, useState } from "react";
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
} from "lucide-react";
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
import { dashboardSales, paidMonthSales, salesByDay, type MoneyCount } from "@/lib/orders/sales-summary";
import type { OrderStatus } from "@/types";


export function AdminDashboard() {
  const t = useT();
  const nameOf = useLocalizedName();
  const { user } = useAuth();
  const isAdmin = Boolean(user && canManageUsers(user.role));
  const adminPath = useAdminPath();
  const { products, loading: productsLoading } = useProducts();
  const { categories, loading: categoriesLoading } = useAllCategories();
  const { customers, loading: customersLoading } = useCustomers();
  const { orders, loading: ordersLoading } = useOrders();

  const loading = productsLoading || customersLoading || ordersLoading || categoriesLoading;

  // Payment records (refunds, card payments): the same source as Admin → Orders "Revenue · paid".
  const [payments, setPayments] = useState<VerifiedPayment[]>([]);
  useEffect(() => subscribeToPaymentFacts(setPayments, () => setPayments([])), []);

  const { locale } = useLocale();
  const metrics = useMemo(() => {
    const now = new Date();
    const sales = dashboardSales(orders, payments, now);
    const dayFormat = new Intl.DateTimeFormat(locale === "ar" ? "ar-u-nu-latn" : locale === "en" ? "en-GB" : "he-IL", {
      weekday: "short",
      timeZone: "UTC",
    });
    const chartData = salesByDay(orders, payments, now).map((point) => ({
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
  }, [orders, payments, products, categories, nameOf, locale]);

  const unpaidHint = (value: MoneyCount) =>
    t("admin.dashboard.unpaidLine").replace("{amount}", displayPrice(value.amount)).replace("{count}", String(value.count));

  const statusLabel = (status: OrderStatus) => t(`admin.status.${status}`);

  const statsCards = [
    {
      // Revenue = this month, paid only (by when it was paid); the unpaid part apart.
      label: t("admin.dashboard.monthRevenuePaid"),
      value: displayPrice(metrics.sales.month.amount),
      icon: TrendingUp,
      colorClass: "text-[#8A6327] dark:text-gold",
      bgClass: "bg-gold/10",
      hint: unpaidHint(metrics.sales.unpaidMonth),
      hintClass: metrics.sales.unpaidMonth.count > 0 ? "text-amber-700 dark:text-amber-300" : undefined,
    },
    {
      label: t("admin.dashboard.todaySalesPaid"),
      value: displayPrice(metrics.sales.today.amount),
      icon: Calendar,
      colorClass: "text-turquoise",
      bgClass: "bg-turquoise/10",
      hint: unpaidHint(metrics.sales.unpaidToday),
      hintClass: metrics.sales.unpaidToday.count > 0 ? "text-amber-700 dark:text-amber-300" : undefined,
    },
    {
      label: t("admin.dashboard.ordersToday"),
      value: metrics.sales.ordersToday,
      icon: ClipboardList,
      colorClass: "text-turquoise",
      bgClass: "bg-turquoise/10",
    },
    {
      label: t("admin.dashboard.activeOrders"),
      value: metrics.activeOrders,
      icon: Layers,
      colorClass: "text-amber-600",
      bgClass: "bg-amber-500/10",
    },
    {
      label: t("admin.dashboard.customers"),
      value: customers.length,
      icon: Users,
      colorClass: "text-coffee",
      bgClass: "bg-coffee/10",
    },
    {
      label: t("admin.dashboard.products"),
      value: products.length,
      icon: Package,
      colorClass: "text-turquoise",
      bgClass: "bg-turquoise/10",
    },
  ];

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

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6 md:gap-4">
        {statsCards.map((card, i) => (
          <AdminKpiCard key={card.label} {...card} loading={loading} index={i} />
        ))}
      </div>

      <FinanceDashboardWidget />

      <BreakEvenDashboardWidget />

      <DashboardReportsWidget />

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-dark-brown">{t("admin.qr.title")}</h2>
        {/* The waiters' QR: Admin only (the server refuses anyone else too). */}
        <QrLinksGrid withWaiters={isAdmin} waitersReplace={false} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <AdminCard title={t("admin.dashboard.salesChart")} delay={0.15}>
          <div className="h-52 md:h-56">
            {loading ? (
              <Skeleton className="h-full w-full rounded-xl" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.chartData}>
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
          <div className="h-52 md:h-56">
            {loading ? (
              <Skeleton className="h-full w-full rounded-xl" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.chartData}>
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

      <AdminCard
        title={t("admin.dashboard.recentOrders")}
        action={
          <Link href={adminPath("orders")} className="text-xs font-medium text-turquoise transition-colors hover:underline">
            {t("admin.dashboard.viewAll")}
          </Link>
        }
        delay={0.25}
      >
        <div className="space-y-2">
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))
          ) : orders.length === 0 ? (
            <AdminEmptyState icon={ClipboardList} title={t("admin.dashboard.noOrders")} className="border-0 shadow-none" />
          ) : (
            orders.slice(0, 8).map((order) => (
              <div
                key={order.id}
                className="flex items-center justify-between rounded-xl border border-beige-dark/10 bg-beige/20 px-4 py-3 transition-colors hover:bg-beige/40 dark:border-white/5 dark:bg-white/5 dark:hover:bg-white/10"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-dark-brown">
                    {order.orderNumber}
                  </p>
                  <p className="truncate text-xs text-coffee/50">{order.customerName}</p>
                </div>
                <div className="shrink-0 text-end">
                  <p className="text-sm font-bold text-coffee">{displayPrice(order.total)}</p>
                  <p className="text-[10px] text-coffee/50">{statusLabel(order.status)}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </AdminCard>
    </div>
  );
}
