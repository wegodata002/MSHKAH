import { cn } from "@/lib/utils";

/** Shared admin design tokens — single source for cards, buttons, inputs */
export const adminCard = cn(
  "rounded-2xl border border-beige-dark/15 bg-warm-white p-5 shadow-soft",
  "dark:border-white/10 dark:bg-[#1a1412]/80"
);

export const adminCardHover = cn(
  adminCard,
  "transition-all duration-200 hover:border-turquoise/30 hover:shadow-elevated"
);

/** A summary card that only shows a number (no hover: it does not look clickable). */
export const adminKpiCard = cn(
  "rounded-2xl border border-beige-dark/15 bg-warm-white p-4 md:p-5 shadow-soft",
  "dark:border-white/10 dark:bg-[#1a1412]/80"
);

/**
 * The same card when it opens something (a page, a filter): hand cursor, lift + turquoise border on
 * hover, a pressed look on touch, a focus ring for the keyboard. Used with a chevron (AdminKpiCard).
 */
export const adminKpiCardClickable = cn(
  adminKpiCard,
  "group relative block cursor-pointer text-start transition-all duration-200",
  "hover:-translate-y-0.5 hover:border-turquoise/40 hover:shadow-elevated active:translate-y-0 active:scale-[0.99]",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60 focus-visible:ring-offset-2 focus-visible:ring-offset-cream",
  "dark:hover:border-teal-300/40 dark:focus-visible:ring-offset-[#120e0c]"
);

/** A clickable line inside a card (a revenue line, "awaiting payment"…). */
export const adminKpiLine = cn(
  "group cursor-pointer rounded-lg text-start transition-colors hover:bg-turquoise/10",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60 dark:hover:bg-teal-300/10"
);
export const adminKpiLineActive = "bg-turquoise/10 ring-1 ring-turquoise/50 dark:bg-teal-300/10 dark:ring-teal-300/40";

/**
 * A filter chip (coupons, sales, staff, club members): the same on/off look everywhere; the "on"
 * one is filled turquoise, the others get a turquoise hint on hover.
 */
export function adminFilterChip(on: boolean) {
  return cn(
    "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm font-semibold transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60",
    on
      ? "border-turquoise bg-turquoise text-ivory shadow-sm dark:border-teal-400 dark:bg-teal-600"
      : "border-beige-dark/40 bg-warm-white text-coffee/70 hover:border-turquoise/50 hover:text-turquoise dark:border-white/15 dark:bg-white/5 dark:text-white/70 dark:hover:border-teal-300/50 dark:hover:text-teal-300"
  );
}

/** The selected filter card (Admin → Orders, Club members…). */
export const adminKpiCardActive = "border-turquoise ring-1 ring-turquoise/40 dark:border-teal-300/60 dark:ring-teal-300/30";

export const adminPageTitle = "font-display text-[28px] font-bold leading-tight text-dark-brown md:text-[32px]";
export const adminPageSubtitle = "mt-1 text-base text-coffee/70";

export const adminInput = cn(
  "h-10 rounded-xl border-beige-dark/30 bg-beige/20",
  "dark:border-white/10 dark:bg-white/5"
);

export const adminBtnPrimary = "h-10 rounded-xl px-4 font-medium";
export const adminBtnOutline = "h-10 rounded-xl px-4 font-medium";

export const adminTableHeader = "bg-beige/50 text-sm font-bold text-dark-brown dark:bg-white/5";
export const adminTableRow = "border-b border-beige-dark/10 transition-colors hover:bg-beige/20 dark:border-white/5 dark:hover:bg-white/5";

export const adminBadge = "rounded-full px-2.5 py-1 text-sm font-semibold";
