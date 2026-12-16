"use client";

import { AlertOctagon, Banknote, ChefHat, CreditCard, Loader2 } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { PAY_COPY, payAmount, payLocale } from "@/lib/orders/payment-label";

export type UnpaidCardChoice = "cash" | "card" | "prepare";

/**
 * Moving on a site card order that is not paid yet (preparing / ready): paid at the counter (cash /
 * card), prepare anyway (logged: who and when), or cancel. The same question on the staff screen and
 * in the admin.
 */
export function UnpaidCardDialog({
  orderNumber,
  total,
  busy,
  onChoose,
  onCancel,
}: {
  orderNumber: string;
  total: number;
  busy?: boolean;
  onChoose: (choice: UnpaidCardChoice) => void;
  onCancel: () => void;
}) {
  const { locale } = useLocale();
  const copy = PAY_COPY[payLocale(locale)].ask;
  const button =
    "flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border-2 px-3 py-2 text-base font-bold disabled:opacity-50";
  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-dark-brown/50 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unpaid-card-title"
      data-unpaid-card-dialog
    >
      <div className="w-full max-w-md rounded-t-3xl bg-warm-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-premium sm:rounded-3xl dark:bg-[#1f1815]">
        <p id="unpaid-card-title" className="flex items-center gap-2 font-display text-lg font-bold text-red-700 dark:text-red-300">
          <AlertOctagon className="h-5 w-5 shrink-0" aria-hidden />
          {copy.title}
        </p>
        <p className="mt-1 text-sm text-dark-brown">
          <bdi dir="ltr">#{orderNumber}</bdi> · <span className="font-bold tabular-nums">{payAmount(total)}</span>
        </p>
        <p className="mt-1 text-sm text-coffee/75">{copy.body}</p>
        <div className="mt-4 grid gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onChoose("cash")}
            data-choice="cash"
            className={`${button} border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200`}
          >
            <Banknote className="h-5 w-5" aria-hidden />
            {copy.paidCash}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onChoose("card")}
            data-choice="card"
            className={`${button} border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200`}
          >
            <CreditCard className="h-5 w-5" aria-hidden />
            {copy.paidCard}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onChoose("prepare")}
            data-choice="prepare"
            className={`${button} flex-col gap-0 border-orange-400 bg-orange-50 text-orange-900 dark:bg-orange-500/15 dark:text-orange-200`}
          >
            <span className="flex items-center gap-2">
              <ChefHat className="h-5 w-5" aria-hidden />
              {copy.prepare}
            </span>
            <span className="text-xs font-medium opacity-80">{copy.prepareNote}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            data-choice="cancel"
            className={`${button} border-beige-dark/40 text-coffee/80 dark:border-white/15 dark:text-white/80`}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {copy.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}
