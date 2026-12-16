"use client";

import { AlertOctagon, Wallet } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { PAY_TONE, payLocale, payStateText, type PayState } from "@/lib/orders/payment-label";
import { cn } from "@/lib/utils";

/**
 * The payment state of an order, the same everywhere (admin, staff screen, kitchen view):
 * green "Paid · how", orange "Not paid — collect ₪X", red "Card on the site — not paid, don't prepare".
 */
export function PaymentStateBadge({
  state,
  total,
  short,
  size = "sm",
  className,
}: {
  state: PayState;
  total: number;
  /** The short site card text (tight places). */
  short?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const { locale } = useLocale();
  if (state.kind === "none") return null;
  const Icon = state.kind === "siteCard" ? AlertOctagon : Wallet;
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full font-bold",
        size === "md" ? "px-2.5 py-1 text-sm" : "px-2 py-0.5 text-[11px]",
        PAY_TONE[state.kind],
        className
      )}
      data-pay-state={state.kind}
    >
      <Icon className={size === "md" ? "h-4 w-4 shrink-0" : "h-3 w-3 shrink-0"} aria-hidden />
      <span className="min-w-0">{payStateText(state, payLocale(locale), total, { short })}</span>
    </span>
  );
}
