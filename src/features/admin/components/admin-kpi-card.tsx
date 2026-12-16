"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { adminKpiCard, adminKpiCardActive, adminKpiCardClickable } from "./admin-styles";
import { cn } from "@/lib/utils";

interface AdminKpiCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  colorClass?: string;
  bgClass?: string;
  loading?: boolean;
  index?: number;
  /** A small line under the label (e.g. "Not paid: ₪19 · 1"). */
  hint?: ReactNode;
  hintClass?: string;
  /** Opens a page (with its filter): the card is a link and looks clickable. */
  href?: string;
  /** Filters on the same page: the card is a button and looks clickable. */
  onClick?: () => void;
  /** The filter this card stands for is on. */
  active?: boolean;
  className?: string;
  /** Extra content under the hint (e.g. a second line with its own link). */
  children?: ReactNode;
  "data-kpi"?: string;
}

/**
 * A summary card. With `href` (a link) or `onClick` (a filter on the page) it looks clickable: a
 * chevron, a hand cursor and a hover lift. Without them it is a plain number: no hover at all, so it
 * never looks clickable when it is not.
 */
export function AdminKpiCard({
  label,
  value,
  icon: Icon,
  colorClass = "text-turquoise",
  bgClass = "bg-turquoise/10",
  loading,
  index = 0,
  hint,
  hintClass,
  href,
  onClick,
  active,
  className,
  children,
  "data-kpi": dataKpi,
}: AdminKpiCardProps) {
  const clickable = Boolean(href || onClick);
  const body = loading ? (
    <Skeleton className="h-16 w-full rounded-xl" />
  ) : (
    <>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className={cn("flex h-9 w-9 items-center justify-center rounded-xl", bgClass)}>
          <Icon className={cn("h-4 w-4", colorClass)} />
        </div>
        {clickable && <KpiChevron />}
      </div>
      <p className={cn("text-2xl font-bold tabular-nums md:text-[28px]", colorClass)}>{value}</p>
      <p className="mt-1 text-sm font-medium text-coffee/70">{label}</p>
      {hint && (
        <p className={cn("mt-1 text-xs text-coffee/55", hintClass)} data-kpi-hint>
          {hint}
        </p>
      )}
      {children}
    </>
  );
  const classes = cn(clickable ? adminKpiCardClickable : adminKpiCard, active && adminKpiCardActive, "h-full min-w-0", className);
  const data = { "data-kpi": dataKpi, "data-clickable": clickable ? "yes" : "no", "data-active": active ? "yes" : undefined };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.04 }} className="h-full min-w-0">
      {href ? (
        <Link href={href} className={classes} {...data}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} aria-pressed={active ?? undefined} className={cn(classes, "w-full")} {...data}>
          {body}
        </button>
      ) : (
        <div className={classes} {...data}>
          {body}
        </div>
      )}
    </motion.div>
  );
}

/** The "opens something" mark of a clickable card or line: points forward (left in he/ar, right in en). */
export function KpiChevron({ className }: { className?: string }) {
  return (
    <ChevronRight
      aria-hidden
      data-kpi-chevron
      className={cn(
        "h-4 w-4 shrink-0 text-coffee/35 transition-transform group-hover:text-turquoise rtl:-scale-x-100 ltr:group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 dark:text-white/35 dark:group-hover:text-teal-300",
        className
      )}
    />
  );
}

/**
 * A small number tile inside a panel (a dashboard widget, a summary row). With `href` or `onClick`
 * it looks clickable (chevron, hover, hand cursor); without, it is plain.
 */
export function KpiTile({
  label,
  value,
  href,
  onClick,
  active,
  className,
  valueClass,
  "data-tile": dataTile,
}: {
  label: ReactNode;
  value: ReactNode;
  href?: string;
  onClick?: () => void;
  active?: boolean;
  className?: string;
  valueClass?: string;
  "data-tile"?: string;
}) {
  const clickable = Boolean(href || onClick);
  const classes = cn(
    "flex min-w-0 items-start justify-between gap-2 rounded-xl bg-beige/40 px-3 py-2 text-start dark:bg-white/5",
    clickable &&
      "group cursor-pointer border border-transparent transition hover:-translate-y-0.5 hover:border-turquoise/40 hover:bg-turquoise/10 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60 dark:hover:border-teal-300/40 dark:hover:bg-teal-300/10",
    active && "border-turquoise ring-1 ring-turquoise/40 dark:border-teal-300/60 dark:ring-teal-300/30",
    className
  );
  const body = (
    <>
      <span className="min-w-0">
        <span className="block text-xs text-coffee/55 dark:text-white/55">{label}</span>
        <span className={cn("block text-lg font-semibold tabular-nums", valueClass)}>{value}</span>
      </span>
      {clickable && <KpiChevron className="mt-0.5" />}
    </>
  );
  const data = { "data-tile": dataTile, "data-clickable": clickable ? "yes" : "no", "data-active": active ? "yes" : undefined };
  if (href) {
    return (
      <Link href={href} className={classes} {...data}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-pressed={active ?? undefined} className={cn(classes, "w-full")} {...data}>
        {body}
      </button>
    );
  }
  return (
    <div className={classes} {...data}>
      {body}
    </div>
  );
}
