import { isCardMethod, isUnpaidOrder } from "@/lib/orders/payment-state";
import type { Order } from "@/types";

/**
 * One payment state, one name, one colour — everywhere an order shows (admin, staff screen,
 * kitchen view, the printed receipt and the kitchen ticket):
 * - paid        → green  · "Paid · Cash at the counter" (how it was paid);
 * - unpaid      → orange · "Not paid — collect ₪X";
 * - siteCard    → red    · "Card on the site — not paid, don't prepare" (the customer did not finish).
 * The texts live here (not in the translation files) so the server-built receipt uses the very same
 * words as the screens.
 */

export type PayMethod = "counterCash" | "counterCard" | "online" | "waiterCash" | "waiterCard" | "courierCash" | "courierCard";
export type PayState =
  | { kind: "paid"; method: PayMethod }
  | { kind: "unpaid" }
  | { kind: "siteCard" }
  | { kind: "refunded" }
  | { kind: "none" };

export type PayLocale = "he" | "ar" | "en";

const METHOD_BY_PAID_VIA: Record<string, PayMethod> = {
  cash_counter: "counterCash",
  counter_card: "counterCard",
  waiter_cash: "waiterCash",
  waiter_card: "waiterCard",
  courier_cash: "courierCash",
  courier_card: "courierCard",
};

type PayOrder = Pick<Order, "paymentStatus" | "status" | "isTestOrder" | "paymentMethod" | "paymentProvider" | "paidVia" | "preparedUnpaid">;

/** The payment state of an order (a test or cancelled order has none). */
export function payStateOf(order: PayOrder): PayState {
  const status = order.paymentStatus ?? "pending";
  if (status === "refunded") return { kind: "refunded" };
  if (status === "paid") {
    const byVia = order.paidVia ? METHOD_BY_PAID_VIA[order.paidVia] : undefined;
    return { kind: "paid", method: byVia ?? (isCardMethod(order) ? "online" : "counterCash") };
  }
  if (!isUnpaidOrder(order)) return { kind: "none" };
  // "Prepare anyway" was chosen: it is work now, the money is still to collect (orange, not red).
  return isCardMethod(order) && order.preparedUnpaid !== true ? { kind: "siteCard" } : { kind: "unpaid" };
}

export const PAY_COPY: Record<
  PayLocale,
  {
    method: Record<PayMethod, string>;
    paid: string;
    /** "{amount}" = what is left to collect. */
    collect: string;
    siteCard: string;
    /** Short form for tight places (the printed receipt line, a small badge). */
    siteCardShort: string;
    refunded: string;
    /** The section of site card orders waiting for the customer to pay. */
    awaitingTitle: string;
    awaitingHint: string;
    /** The question when an unpaid site card order is moved on (preparing / ready). */
    ask: { title: string; body: string; paidCash: string; paidCard: string; prepare: string; prepareNote: string; cancel: string };
  }
> = {
  he: {
    method: {
      counterCash: "מזומן בקופה",
      counterCard: "אשראי בקופה",
      online: "אשראי באתר",
      waiterCash: "מזומן למלצרית",
      waiterCard: "אשראי למלצרית",
      courierCash: "מזומן לשליח",
      courierCard: "אשראי לשליח",
    },
    paid: "שולם · {method}",
    collect: "לא שולם — לגבות {amount}",
    siteCard: "אשראי באתר — לא שולם, לא להכין",
    siteCardShort: "אשראי באתר — לא שולם",
    refunded: "הוחזר",
    awaitingTitle: "ממתינות לתשלום באתר ({count})",
    awaitingHint: "הלקוח עוד לא סיים לשלם — לא להכין",
    ask: {
      title: "אשראי באתר — לא שולם",
      body: "הלקוח עוד לא סיים לשלם באתר. מה לעשות?",
      paidCash: "שולם בקופה · מזומן",
      paidCard: "שולם בקופה · אשראי",
      prepare: "להכין בכל זאת",
      prepareNote: "נרשם ביומן: מי ומתי",
      cancel: "ביטול",
    },
  },
  ar: {
    method: {
      counterCash: "نقدًا في الصندوق",
      counterCard: "بطاقة في الصندوق",
      online: "بطاقة في الموقع",
      waiterCash: "نقدًا للنادلة",
      waiterCard: "بطاقة للنادلة",
      courierCash: "نقدًا للمندوب",
      courierCard: "بطاقة للمندوب",
    },
    paid: "مدفوع · {method}",
    collect: "غير مدفوع — يُحصَّل {amount}",
    siteCard: "بطاقة في الموقع — غير مدفوع، لا تحضّروه",
    siteCardShort: "بطاقة في الموقع — غير مدفوع",
    refunded: "مُسترجَع",
    awaitingTitle: "بانتظار الدفع في الموقع ({count})",
    awaitingHint: "الزبون لم يُنهِ الدفع بعد — لا تحضّروه",
    ask: {
      title: "بطاقة في الموقع — غير مدفوع",
      body: "الزبون لم يُنهِ الدفع في الموقع بعد. ماذا نفعل؟",
      paidCash: "دُفع في الصندوق · نقدًا",
      paidCard: "دُفع في الصندوق · بطاقة",
      prepare: "حضّروه على أي حال",
      prepareNote: "يُسجَّل في السجل: من ومتى",
      cancel: "إلغاء",
    },
  },
  en: {
    method: {
      counterCash: "Cash at the counter",
      counterCard: "Card at the counter",
      online: "Card on the site",
      waiterCash: "Cash to waiters",
      waiterCard: "Card to waiters",
      courierCash: "Cash to couriers",
      courierCard: "Card to couriers",
    },
    paid: "Paid · {method}",
    collect: "Not paid — collect {amount}",
    siteCard: "Card on the site — not paid, don't prepare",
    siteCardShort: "Card on the site — not paid",
    refunded: "Refunded",
    awaitingTitle: "Waiting for payment on the site ({count})",
    awaitingHint: "The customer has not finished paying — don't prepare",
    ask: {
      title: "Card on the site — not paid",
      body: "The customer has not finished paying on the site. What now?",
      paidCash: "Paid at the counter · cash",
      paidCard: "Paid at the counter · card",
      prepare: "Prepare anyway",
      prepareNote: "Logged: who and when",
      cancel: "Cancel",
    },
  },
};

export function payLocale(value: unknown): PayLocale {
  return value === "ar" || value === "en" ? value : "he";
}

/** "₪45.00" in the same shape on every screen and on paper. */
export function payAmount(amount: number): string {
  return `₪${(Math.round((Number(amount) || 0) * 100) / 100).toFixed(2)}`;
}

/**
 * The words for a state. `short` keeps the site card line short (receipt, small badges): the printer
 * squeezes a long line instead of wrapping it.
 */
export function payStateText(state: PayState, locale: PayLocale, total: number, options?: { short?: boolean }): string {
  const copy = PAY_COPY[locale];
  if (state.kind === "paid") return copy.paid.replace("{method}", copy.method[state.method]);
  if (state.kind === "unpaid") return copy.collect.replace("{amount}", payAmount(total));
  if (state.kind === "siteCard") return options?.short ? copy.siteCardShort : copy.siteCard;
  if (state.kind === "refunded") return copy.refunded;
  return "";
}

/** The colour of a state (badge / text), light and dark. */
export const PAY_TONE: Record<PayState["kind"], string> = {
  paid: "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30",
  unpaid: "bg-orange-50 text-orange-800 ring-1 ring-orange-200 dark:bg-orange-500/15 dark:text-orange-200 dark:ring-orange-400/30",
  siteCard: "bg-red-600 text-white ring-1 ring-red-700 dark:bg-red-500/90 dark:text-white dark:ring-red-400",
  refunded: "bg-beige/60 text-coffee/70 dark:bg-white/10 dark:text-white/70",
  none: "",
};

/**
 * The payment line of the printed receipt (the server builds it; the printer agent prints it as is):
 * "Paid · Cash at the counter" or "Not paid — collect ₪45.00". A site card order not paid yet that is
 * printed anyway (prepared anyway, a reprint) says to collect too — the money was not taken.
 */
export function receiptPaymentLine(order: PayOrder & { total?: number }, locale: PayLocale): string {
  const state = payStateOf(order);
  if (state.kind === "siteCard") return payStateText({ kind: "unpaid" }, locale, Number(order.total) || 0);
  if (state.kind === "none") return "";
  return payStateText(state, locale, Number(order.total) || 0);
}
