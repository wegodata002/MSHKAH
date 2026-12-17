"use client";

import { AlertTriangle, Banknote, Bike, UtensilsCrossed, ChevronDown, Clock, Copy, CreditCard, FileText, Layers, Loader2, Printer, Wallet } from "lucide-react";
import { PaymentStateBadge } from "@/components/orders/payment-state-badge";
import { payStateOf } from "@/lib/orders/payment-label";
import { parseLocationLink } from "@/lib/fulfillment/location-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { tableDisplayName } from "@/lib/fulfillment/settings";
import { effectivePaymentStatus } from "@/lib/orders/operations";
import {
  OPERATIONAL_FILTERS,
  nextOperationalStatus,
  operationalStatusOf,
  toStoredOrderStatus,
  type OperationalOrderStatus,
} from "@/lib/orders/status";
import { ageIsAtLeastOneDay, formatJerusalemDateTime } from "@/lib/orders/time";
import { formatDuration, formatOrderAge } from "@/lib/orders/format-age";
import { orderAgeMs, overdueLevel, stageAgeMs } from "@/lib/orders/overdue";
import { formatDate, displayPrice, cn } from "@/lib/utils";
import type { Order, OrderStatus } from "@/types";
import { ClubMemberBadge } from "@/features/admin/club-member-badge";
import { pointsHeldOnOrder } from "@/lib/loyalty/redemption";
import { isCardMethod, type CounterPaidWith } from "@/lib/orders/payment-state";
import { orderPaymentKind, type OrderPaymentKind } from "@/lib/orders/list-filters";
import { PAYMENT_BUCKETS, type PaymentBucket } from "@/lib/orders/dashboard";
import { coffeeGiftNames } from "@/lib/loyalty/coffee-order";
import { OrderCourierPicker, type CourierOption } from "@/features/admin/orders/order-courier-picker";
import { useOrderNames } from "@/features/admin/orders/order-names";
import { OrderPrintTag } from "@/features/print-alerts/print-alerts";

const STATUS_STYLE: Record<OperationalOrderStatus, string> = {
  received: "border-amber-300 bg-amber-50 text-amber-800",
  preparing: "border-violet-300 bg-violet-50 text-violet-800",
  ready: "border-emerald-300 bg-emerald-50 text-emerald-800",
  delivered: "border-stone-300 bg-stone-100 text-stone-700",
  cancelled: "border-red-300 bg-red-50 text-red-700",
};

const STATUS_BORDER: Record<OperationalOrderStatus, string> = {
  received: "border-s-amber-500",
  preparing: "border-s-violet-500",
  ready: "border-s-emerald-500",
  delivered: "border-s-stone-500",
  cancelled: "border-s-red-500",
};

export function OrderItems({
  order,
  onEditItem,
}: {
  order: Order;
  onEditItem?: (index: number) => void;
}) {
  const t = useT();
  const names = useOrderNames();
  return (
    <div className="space-y-2">
      {order.items.map((item, index) => (
        <div key={`${item.productId}-${index}`} className="text-sm">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold text-dark-brown">
              {item.quantity}× {names.product(item)}
              {item.bundle && (
                <span className="ms-1.5 rounded-full bg-[#FBE7E3] px-1.5 py-0.5 text-[10px] font-semibold text-[#9A2B1A]" data-order-item-bundle>
                  📦 {names.bundle(item.bundle)}
                </span>
              )}
            </p>
            {onEditItem && order.status !== "delivered" && order.status !== "cancelled" && (
              <button
                type="button"
                onClick={() => onEditItem(index)}
                className="rounded-lg p-1.5 text-coffee/50 hover:bg-beige/50 hover:text-turquoise"
                aria-label={t("admin.orders.editExtras")}
              >
                <Layers className="h-4 w-4" />
              </button>
            )}
          </div>
          {item.modifiers?.map((modifier) => (
            <p key={`${modifier.groupId}-${modifier.optionId}`} className="ps-4 text-xs text-coffee/65">
              + {modifier.groupName ? `${names.group(modifier)}: ` : ""}
              {names.option(modifier)}
              {modifier.quantity > 1 ? ` ×${modifier.quantity}` : ""}
              {modifier.kitchenNote ? ` — ${modifier.kitchenNote}` : ""}
            </p>
          ))}
          {item.kitchenNotes?.map((note) => (
            <p key={note} className="ps-4 text-xs font-medium text-violet-700">
              • {note}
            </p>
          ))}
          {item.notes && <p className="ps-4 text-xs italic text-coffee/60">{item.notes}</p>}
        </div>
      ))}
    </div>
  );
}

export function OrderCard({
  order,
  expanded,
  updating,
  now = Date.now(),
  onToggle,
  onStatusChange,
  onCancel,
  onPrint,
  onThermalReprint,
  onResendCustomerEmail,
  onResendAdminEmail,
  onExportPdf,
  onCopyNumber,
  onEditItem,
  onPermanentDelete,
  onMarkPaid,
  onMarkOutForDelivery,
  couriers,
  courierSaving = false,
  onAssignCourier,
  isClubMember,
  paymentKind,
}: {
  order: Order;
  expanded: boolean;
  updating: boolean;
  now?: number;
  onToggle: () => void;
  onStatusChange: (status: OrderStatus) => void;
  onCancel: () => void;
  onPrint: () => void;
  onThermalReprint?: () => void;
  onResendCustomerEmail?: () => void;
  onResendAdminEmail?: () => void;
  onExportPdf?: () => void;
  onCopyNumber?: () => void;
  onEditItem?: (index: number) => void;
  onPermanentDelete?: () => void;
  /** Unpaid order: paid at the counter in cash / by card (a card order: instead of the card on the site). */
  onMarkPaid?: (paidWith: CounterPaidWith) => void;
  /** Delivery orders: stamp "out for delivery" (shown on the customer's tracking page). */
  onMarkOutForDelivery?: () => void;
  /** Delivery orders: couriers working today (null while loading) and assigning one. */
  couriers?: CourierOption[] | null;
  courierSaving?: boolean;
  onAssignCourier?: (courierId: string | null) => void;
  isClubMember?: boolean;
  /** How it was paid (as the revenue card splits it); worked out from the order when not given. */
  paymentKind?: OrderPaymentKind;
}) {
  const t = useT();
  const { locale } = useLocale();
  const status = operationalStatusOf(order);
  const next = nextOperationalStatus(status);
  const ageMs = orderAgeMs(order, now);
  const stageMs = stageAgeMs(order, now);
  const delay = overdueLevel(order, now);
  const paymentStatus = effectivePaymentStatus(order);
  // A card payment that never finished keeps the customer's club points held until the order is cancelled.
  const heldPoints = pointsHeldOnOrder({ ...order, paymentStatus });
  const paidWith = paymentKind ?? orderPaymentKind(order);
  const paidBucket = (PAYMENT_BUCKETS as readonly string[]).includes(paidWith) ? (paidWith as PaymentBucket) : null;
  // Same words and colours as the staff screen and the receipt (lib/orders/payment-label).
  const payState = payStateOf({ ...order, paymentStatus });
  const unpaidState = !paidBucket && (payState.kind === "unpaid" || payState.kind === "siteCard") ? payState : null;

  return (
    <article
      data-admin-order={order.id}
      className={cn(
        "rounded-2xl border border-beige-dark/15 border-s-4 bg-warm-white p-3 shadow-soft dark:border-white/10 dark:bg-white/5",
        STATUS_BORDER[status],
        delay === "warning" && "ring-2 ring-amber-400/50",
        delay === "critical" && "ring-2 ring-red-400/60",
        unpaidState?.kind === "siteCard" && "ring-2 ring-red-500 dark:ring-red-400"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-dark-brown">{order.orderNumber}</span>
            <Badge variant="outline" className={STATUS_STYLE[status]}>
              {/* A table order is "served", not "delivered". */}
              {t(order.orderType === "dine_in" && status === "delivered" ? "admin.status.served" : `admin.status.${status}`)}
            </Badge>
            {delay === "waiting" && (
              // Ready, not late: waiting to be closed (neutral).
              <span
                className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-1.5 py-0.5 text-[11px] font-semibold text-stone-700 dark:bg-white/10 dark:text-stone-200"
                data-waiting-to-close
              >
                <Clock className="h-3 w-3" />
                {t("admin.orders.waitingToClose")}
              </span>
            )}
            {(delay === "warning" || delay === "critical") && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold",
                  delay === "critical" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"
                )}
              >
                <AlertTriangle className="h-3 w-3" />
                {t(delay === "critical" ? "admin.orders.critical" : "admin.orders.warning")}
              </span>
            )}
            {/* Not paid: orange "Not paid — collect ₪X", or red "Card on the site — not paid, don't prepare". */}
            {unpaidState && <PaymentStateBadge state={unpaidState} total={order.total} size={unpaidState.kind === "siteCard" ? "md" : "sm"} />}
            {order.duplicateCardPayment && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-500/15 dark:text-red-300"
                data-duplicate-badge
              >
                <AlertTriangle className="h-3 w-3" />
                {t("admin.payment.duplicateBadge")}
              </span>
            )}
            {/* How it was paid, at a glance: "Paid · Card on the site", "Paid · Cash to waiters"… */}
            {paidBucket && (
              <span className="inline-flex" data-paid-with={paidBucket}>
                <PaymentStateBadge state={{ kind: "paid", method: paidBucket }} total={order.total} />
              </span>
            )}
            {paidWith === "refunded" && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-beige/60 px-1.5 py-0.5 text-[11px] font-semibold text-coffee/70 dark:bg-white/10 dark:text-white/70"
                data-paid-with="refunded"
              >
                <Wallet className="h-3 w-3" />
                {t("admin.payment.refunded")}
              </span>
            )}
            {heldPoints > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800"
                title={t("admin.orders.pointsHeldHint")}
                data-points-held={heldPoints}
              >
                {t("admin.orders.pointsHeld").replace("{points}", String(heldPoints))}
              </span>
            )}
            <OrderPrintTag orderId={order.id} />
            {order.isTestOrder && (
              <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">TEST</span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-coffee/60">
            <span className="truncate font-medium text-coffee/80">{order.customerName}</span>
            {isClubMember ? <ClubMemberBadge compact /> : null}
            {/* What the kitchen needs at a glance: pickup time, or the delivery area. */}
            {order.orderType !== "delivery" && order.pickupTime ? (
              <span className="rounded-full bg-turquoise/10 px-1.5 py-0.5 text-[11px] font-semibold text-turquoise">
                {t("admin.orders.pickupAt").replace("{time}", order.pickupTime)}
              </span>
            ) : null}
            {order.createdBy ? (
              <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800" data-created-by>
                {t("admin.orders.createdBy").replace("{name}", order.createdBy)}
              </span>
            ) : null}
            {order.orderType === "dine_in" && order.servedBy ? (
              <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700" data-served-by>
                {t("admin.orders.servedBy").replace("{name}", order.servedBy)}
              </span>
            ) : null}
            {order.orderType === "dine_in" && order.tableArea && order.tableNumber ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-turquoise px-2 py-0.5 text-[11px] font-bold text-ivory" data-table-chip>
                <UtensilsCrossed className="h-3 w-3" />
                {tableDisplayName({ area: order.tableArea, number: order.tableNumber }, locale)}
              </span>
            ) : null}
            {order.orderType === "delivery" ? (
              <span className="rounded-full bg-turquoise/10 px-1.5 py-0.5 text-[11px] font-semibold text-turquoise">
                {order.deliveryZoneName
                  ? t("admin.orders.deliveryTo").replace("{zone}", order.deliveryZoneName)
                  : t("admin.orders.type.delivery")}
              </span>
            ) : null}
            {order.orderType === "delivery" && order.courierName ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-turquoise/10 px-1.5 py-0.5 text-[11px] font-semibold text-turquoise" data-courier-chip>
                <Bike className="h-3 w-3" />
                {order.courierName}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1" title={formatJerusalemDateTime(order.createdAt)}>
              <Clock className="h-3 w-3" />
              {ageIsAtLeastOneDay(ageMs)
                ? formatJerusalemDateTime(order.createdAt)
                : new Date(order.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          </div>
        </div>
        <p className="shrink-0 text-lg font-bold text-coffee">{displayPrice(order.total)}</p>
      </div>

      <div className="mt-2 flex items-center gap-2">
        {next && (
          <Button
            type="button"
            size="sm"
            className="rounded-lg"
            disabled={updating}
            onClick={() => onStatusChange(toStoredOrderStatus(next))}
          >
            {updating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {t(order.orderType === "dine_in" && status === "ready" ? "admin.orders.next.readyDineIn" : `admin.orders.next.${status}`)}
          </Button>
        )}
        {/* Delivery, ready: "out for delivery" first (customer tracking), then "delivered". */}
        {order.orderType === "delivery" && status === "ready" && !order.outForDeliveryAt && onMarkOutForDelivery && (
          <Button type="button" size="sm" variant="outline" className="rounded-lg" onClick={onMarkOutForDelivery} data-out-for-delivery>
            <Bike className="h-3.5 w-3.5" />
            {t("admin.orders.markOutForDelivery")}
          </Button>
        )}
        {order.orderType === "delivery" && status === "ready" && order.outForDeliveryAt && (
          <span className="inline-flex items-center gap-1 rounded-full bg-turquoise/10 px-2 py-0.5 text-[11px] font-semibold text-turquoise">
            <Bike className="h-3 w-3" />
            {t("admin.orders.outForDeliveryAt").replace(
              "{time}",
              new Date(order.outForDeliveryAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            )}
          </span>
        )}
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="ms-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-turquoise hover:bg-turquoise/10"
        >
          {t(expanded ? "admin.orders.hideDetails" : "admin.orders.showDetails")}
          {!expanded && order.items.length > 0 ? ` (${order.items.length})` : ""}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")} />
        </button>
      </div>
      {onAssignCourier && (
        <OrderCourierPicker order={order} couriers={couriers ?? null} saving={courierSaving} onAssign={onAssignCourier} />
      )}

      {expanded && (
        <div className="mt-3 space-y-3 border-t border-beige-dark/15 pt-3">
          {(status === "received" || status === "preparing" || status === "ready") && (
            <p className="flex flex-wrap items-center gap-x-3 text-xs text-coffee/60">
              <span className={cn("inline-flex items-center gap-1", delay !== "normal" && "font-bold text-amber-800")}>
                <Clock className="h-3.5 w-3.5" />
                {formatOrderAge(t, ageMs)}
              </span>
              <span>{t(`admin.orders.stage.${status}`).replace("{age}", formatDuration(t, stageMs))}</span>
              {order.orderType && <span>{t(`admin.orders.type.${order.orderType}`)}</span>}
            </p>
          )}
          <div className="rounded-xl bg-cream/55 p-3 dark:bg-white/5">
            <OrderItems order={order} onEditItem={onEditItem} />
          </div>
          <div className="grid gap-4 text-sm md:grid-cols-2">
            <div className="space-y-1">
              <p className="font-semibold">{t("orders.customer")}</p>
              <p>{order.customerFullName || order.customerName}</p>
              {order.customerPhone && <p dir="ltr" className="text-start">{order.customerPhone}</p>}
              {order.customerEmail && <p dir="ltr" className="text-start">{order.customerEmail}</p>}
              {order.deliveryZoneName && <p className="font-semibold">{order.deliveryZoneName}</p>}
              {order.deliveryAddress && <p>{order.deliveryAddress}</p>}
              {/* Only a Waze / Google Maps link, checked again before it is shown as a link. */}
              {parseLocationLink(order.deliveryLocationUrl) && (
                <a
                  href={parseLocationLink(order.deliveryLocationUrl)!.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-turquoise underline"
                  data-order-location-link
                >
                  {t("admin.orders.locationLink")}
                </a>
              )}
            </div>
            <div className="space-y-1">
              <p className="font-semibold">{t("orders.date")}</p>
              <p>{formatDate(order.createdAt)}</p>
              <p>
                {t("admin.orders.paymentMethod")}:{" "}
                {order.paymentProvider === "HYP" || (order.paymentMethod || "").toLowerCase() === "card"
                  ? t("admin.payment.methodCardHyp")
                  : t("admin.payment.methodCash")}
              </p>
              {order.paymentProvider && (
                <p>{t("admin.payment.provider")}: {order.paymentProvider}</p>
              )}
              {paymentStatus === "paid" && (
                <p>{t("admin.payment.paidAmount")}: {displayPrice(order.total)}</p>
              )}
              {(order.coffeeDiscount ?? 0) > 0 && (
                <p className="text-emerald-800" data-order-coffee-gift>
                  🎁 {t("coffeeOrder.line")}
                  {coffeeGiftNames(order.coffeeGift) ? ` (${coffeeGiftNames(order.coffeeGift)})` : ""}: −{displayPrice(order.coffeeDiscount ?? 0)}
                </p>
              )}
              {(order.pointsRedeemed ?? 0) > 0 && (
                <p data-order-points>
                  {t("admin.orders.pointsLine").replace("{points}", String(order.pointsRedeemed))}: −{displayPrice(order.pointsDiscount ?? 0)}
                  {order.pointsReleasedAt ? ` · ${t("admin.orders.pointsReturned")}` : ""}
                </p>
              )}
              {heldPoints > 0 && <p className="text-violet-800" data-points-held-hint>{t("admin.orders.pointsHeldHint")}</p>}
              {(order.paidVia === "courier_cash" || order.paidVia === "courier_card") && (
                <p className="font-medium text-emerald-800 dark:text-emerald-300" data-paid-via-courier>
                  {t(order.paidVia === "courier_card" ? "admin.payment.paidCourierCard" : "admin.payment.paidCourierCash")}
                </p>
              )}
              {/* Paid at the counter: cash, or card on the counter's terminal (staff screen). */}
              {(order.paidVia === "cash_counter" || order.paidVia === "counter_card") && (
                <p className="font-medium text-emerald-800 dark:text-emerald-300" data-paid-via-counter={order.paidVia}>
                  {t(order.paidVia === "counter_card" ? "admin.payment.paidCounterCard" : "admin.payment.paidCounterCash")}
                  {order.paidBy ? ` · ${order.paidBy}` : ""}
                </p>
              )}
              {(order.paidVia === "waiter_cash" || order.paidVia === "waiter_card") && (
                <p className="font-medium text-emerald-800 dark:text-emerald-300" data-paid-via-waiter>
                  {t(order.paidVia === "waiter_card" ? "admin.payment.paidWaiterCard" : "admin.payment.paidWaiterCash")}
                  {order.paidBy ? ` · ${order.paidBy}` : ""}
                </p>
              )}
              {order.paidInsteadOfCard && (
                <p className="font-medium text-amber-800 dark:text-amber-300" data-paid-instead-of-card>
                  {t("admin.payment.paidInsteadOfCard")}
                </p>
              )}
              {order.duplicateCardPayment && (
                <p className="rounded-lg bg-red-50 px-2 py-1 font-medium text-red-700 dark:bg-red-500/15 dark:text-red-300" data-duplicate-card-payment>
                  {t("admin.payment.duplicateCard").replace("{amount}", displayPrice(order.duplicateCardPayment.amount))}
                  {order.duplicateCardPayment.transactionId ? (
                    <bdi dir="ltr"> · {order.duplicateCardPayment.transactionId}</bdi>
                  ) : null}
                </p>
              )}
              {onMarkPaid && (
                <div className="mt-1 space-y-1" data-mark-paid>
                  {isCardMethod(order) && (
                    <p className="text-[12px] text-amber-800 dark:text-amber-300">{t("admin.orders.cardNotFinished")}</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" className="border-emerald-300 text-emerald-800 dark:border-emerald-500/40 dark:text-emerald-300" onClick={() => onMarkPaid("cash")} data-mark-paid-with="cash">
                      <Banknote className="h-4 w-4" />
                      {t(isCardMethod(order) ? "admin.orders.markPaidInstead.cash" : "admin.orders.markCashPaid")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="border-emerald-300 text-emerald-800 dark:border-emerald-500/40 dark:text-emerald-300" onClick={() => onMarkPaid("card")} data-mark-paid-with="card">
                      <CreditCard className="h-4 w-4" />
                      {t(isCardMethod(order) ? "admin.orders.markPaidInstead.card" : "admin.orders.markCardPaid")}
                    </Button>
                  </div>
                </div>
              )}
              {(order.paymentLog?.length ?? 0) > 0 && (
                <div className="mt-1 border-t border-beige-dark/15 pt-1 dark:border-white/10" data-payment-log>
                  <p className="text-[11px] font-semibold text-coffee/60">{t("admin.payment.log")}</p>
                  <ul className="space-y-0.5 text-[12px] text-coffee/75">
                    {order.paymentLog!.map((entry, i) => (
                      <li key={i} data-payment-log-action={entry.action}>
                        {formatJerusalemDateTime(entry.at)} · {t(`admin.payment.logAction.${entry.action}`)}
                        {entry.via ? ` · ${t(`admin.payment.via.${entry.via}`)}` : ""}
                        {entry.by ? <> · <bdi>{entry.by}</bdi></> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {order.paymentTransactionId && (
                <p dir="ltr" className="text-start">
                  {t("admin.payment.transaction")}: {order.paymentTransactionId}
                </p>
              )}
              <p>
                {t("admin.payment.customerEmail")}:{" "}
                {t(`admin.payment.notify.${order.customerConfirmationStatus || "PENDING"}`)}
              </p>
              <p>
                {t("admin.payment.adminEmail")}:{" "}
                {t(`admin.payment.notify.${order.adminNotificationStatus || "PENDING"}`)}
              </p>
              <p>{t("admin.payment.invoice")}: {t("admin.payment.notify.PROVIDER_REQUIRED")}</p>
              <p>{t("admin.payment.message")}: {t("admin.payment.notify.NOT_CONFIGURED")}</p>
            </div>
            {order.notes && (
              <div className="rounded-xl bg-amber-50 p-3 text-amber-900 md:col-span-2">
                <p className="font-semibold">{t("builder.notes")}</p>
                <p className="whitespace-pre-line">{order.notes}</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-beige-dark/15 pt-3">
            <Select
              value={status}
              onValueChange={(value) => onStatusChange(toStoredOrderStatus(value as OperationalOrderStatus))}
              disabled={updating}
            >
              <SelectTrigger className="h-10 w-[145px]">
                {updating ? <Loader2 className="h-4 w-4 animate-spin" /> : <SelectValue />}
              </SelectTrigger>
              <SelectContent>
                {OPERATIONAL_FILTERS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`admin.status.${value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button type="button" variant="outline" size="icon" onClick={onPrint} title={t("admin.orders.printTicket")}>
              <Printer className="h-4 w-4" />
            </Button>
            {onThermalReprint && (
              <Button
                type="button"
                variant="outline"
                onClick={onThermalReprint}
                title={t("admin.orders.thermalReprint", "הדפס מחדש")}
              >
                {t("admin.orders.thermalReprint", "הדפס מחדש")}
              </Button>
            )}
            {onResendCustomerEmail && order.customerEmail && (
              <Button type="button" variant="outline" onClick={onResendCustomerEmail}>
                {t("admin.payment.resendEmail")}
              </Button>
            )}
            {onResendAdminEmail && (
              <Button type="button" variant="outline" onClick={onResendAdminEmail}>
                {t("admin.payment.resendAdminEmail")}
              </Button>
            )}
            {onExportPdf && (
              <Button type="button" variant="outline" size="icon" onClick={onExportPdf} title={t("admin.orders.exportPdf")}>
                <FileText className="h-4 w-4" />
              </Button>
            )}
            {onCopyNumber && (
              <Button type="button" variant="outline" size="icon" onClick={onCopyNumber} title={t("admin.orders.copyNumber")}>
                <Copy className="h-4 w-4" />
              </Button>
            )}
            {status !== "cancelled" && status !== "delivered" && (
              <Button type="button" variant="ghost" className="text-red-600" onClick={onCancel}>
                {t("admin.orders.cancel")}
              </Button>
            )}
            {onPermanentDelete && (
              <Button type="button" variant="ghost" className="text-red-700" onClick={onPermanentDelete}>
                {t("admin.orders.permanentDelete")}
              </Button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
