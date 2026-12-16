"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { AdminCard } from "@/features/admin/components/admin-card";
import { KpiTile } from "@/features/admin/components/admin-kpi-card";
import { useT } from "@/components/providers/locale-provider";
import { useAdminPath } from "@/hooks/useAdminPath";
import { displayIls } from "@/lib/costing/money";
import { financeMonthStats } from "@/lib/inventory/invoice-finance";
import type { PurchaseInvoice } from "@/lib/inventory/types";
import { subscribeToPurchaseInvoices } from "@/services/inventoryService";

export function FinanceDashboardWidget() {
  const t = useT();
  const adminPath = useAdminPath();
  const [invoices, setInvoices] = useState<PurchaseInvoice[]>([]);

  useEffect(() => subscribeToPurchaseInvoices(setInvoices), []);

  const stats = useMemo(() => financeMonthStats(invoices), [invoices]);
  const href = `${adminPath("costing")}?hub=finance`;

  return (
    <AdminCard
      title={t("admin.finance.dashTitle")}
      icon={<Wallet className="h-4 w-4 text-turquoise" />}
      action={
        <Link href={href} className="text-xs font-medium text-turquoise hover:underline">
          {t("admin.dashboard.viewAll")}
        </Link>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <KpiTile data-tile="net" href={href} label={t("admin.finance.dashNet")} value={displayIls(stats.net)} />
        <KpiTile data-tile="vat" href={href} label={t("admin.finance.dashVat")} value={displayIls(stats.vat)} />
        <KpiTile data-tile="gross" href={href} label={t("admin.finance.dashGross")} value={displayIls(stats.gross)} />
        <KpiTile data-tile="count" href={href} label={t("admin.finance.dashCount")} value={stats.count} />
        <KpiTile
          data-tile="review"
          href={`${href}&view=review`}
          label={t("admin.finance.dashReview")}
          value={stats.pendingReview}
          valueClass={stats.pendingReview > 0 ? "text-amber-700 dark:text-amber-300" : undefined}
        />
        <KpiTile
          data-tile="pending-stock"
          href={`${href}&view=pending-stock`}
          label={t("admin.finance.dashPendingStock")}
          value={stats.pendingStock}
          valueClass={stats.pendingStock > 0 ? "text-sky-700 dark:text-sky-300" : undefined}
        />
      </div>
    </AdminCard>
  );
}
