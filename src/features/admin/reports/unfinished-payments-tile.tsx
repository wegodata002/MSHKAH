"use client";

import Link from "next/link";
import { CreditCard } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { useAdminPath } from "@/hooks/useAdminPath";
import { useUnfinishedAttempts } from "@/hooks/useUnfinishedAttempts";
import { KpiChevron } from "@/features/admin/components/admin-kpi-card";
import { adminKpiCardClickable } from "@/features/admin/components/admin-styles";
import { UNFINISHED_PAYMENTS_PATH } from "@/lib/orders/unfinished-payments";
import { cn } from "@/lib/utils";

/** The address of the page (portal: /reports/unfinished-payments). */
export function useUnfinishedPaymentsHref(): string {
  return `${useAdminPath()("reports")}${UNFINISHED_PAYMENTS_PATH}`;
}

/** How many are open, in a neutral colour: information, not an alarm. Null = not known yet. */
export function UnfinishedCount({ count, className }: { count: number | null; className?: string }) {
  return (
    <span
      data-unfinished-count
      className={cn("shrink-0 rounded-full bg-beige/60 px-2 py-0.5 text-xs font-bold tabular-nums text-coffee dark:bg-white/10 dark:text-white/80", className)}
    >
      {count ?? "…"}
    </span>
  );
}

/** Dashboard → "Reports & control": one more tile, next to the reports. */
export function UnfinishedPaymentsTile({ count }: { count: number | null }) {
  const t = useT();
  const href = useUnfinishedPaymentsHref();
  return (
    <Link href={href} className={cn(adminKpiCardClickable, "!p-3 text-sm")} data-unfinished-tile>
      <span className="mb-2 flex items-start justify-between gap-2">
        <CreditCard className="h-4 w-4 text-turquoise dark:text-teal-300" aria-hidden />
        <KpiChevron />
      </span>
      {t("admin.unfinished.title")} <UnfinishedCount count={count} className="ms-1 inline-block" />
    </Link>
  );
}

/** Top of the reports page: one line with the number that opens the page. */
export function UnfinishedPaymentsBannerView({ count }: { count: number | null }) {
  const t = useT();
  const href = useUnfinishedPaymentsHref();
  return (
    <Link href={href} className={cn(adminKpiCardClickable, "flex items-center gap-3 !py-3")} data-unfinished-banner>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-turquoise/10 text-turquoise dark:text-teal-300">
        <CreditCard className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 font-semibold text-dark-brown">
          {t("admin.unfinished.title")}
          <UnfinishedCount count={count} />
        </span>
        <span className="mt-0.5 block text-sm text-coffee/55 dark:text-white/55">{t("admin.unfinished.tileHint")}</span>
      </span>
      <KpiChevron />
    </Link>
  );
}

export function UnfinishedPaymentsBanner() {
  const { open, loading, error } = useUnfinishedAttempts();
  return <UnfinishedPaymentsBannerView count={loading || error ? null : open.length} />;
}
