"use client";

import { useCallback, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Bike, Check, Banknote, Loader2, PackageCheck, ShoppingBag, UtensilsCrossed } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { cn, formatPrice } from "@/lib/utils";
import { tableDisplayName, type TableArea } from "@/lib/fulfillment/settings";
import {
  filterStaffOrders,
  newStaffOrders,
  staffWorkOrders,
  workIds,
  staffOrderCounts,
  type StaffOrder,
  type StageFilter,
  type TypeFilter,
} from "@/lib/staff/today-orders";
import { PaySheet } from "@/features/staff/waiter-tables";
import { OrderPrintTag } from "@/features/print-alerts/print-alerts";
import { STAFF_POLL_VISIBLE_MS, useSeenHighlight, useStaffPolling, type WorkAlerts } from "@/features/staff/use-work-alerts";
import type { PaidWith } from "@/lib/waiter/tables";
import { PaymentStateBadge } from "@/components/orders/payment-state-badge";
import { newReadyReminders, readyTooLong } from "@/lib/staff/alerts";

/** How often "Today's orders" asks for updates while it is seen (60 s while hidden). */
export const TODAY_POLL_MS = STAFF_POLL_VISIBLE_MS;

const TYPE_FILTERS: TypeFilter[] = ["all", "dine_in", "pickup", "delivery"];
const STAGE_FILTERS: StageFilter[] = ["all", "new", "preparing", "ready", "done"];

const STAGE_STYLE: Record<StaffOrder["stage"], string> = {
  new: "bg-turquoise text-warm-white",
  preparing: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
  ready: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200",
  out: "bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200",
  done: "bg-stone-100 text-stone-700 dark:bg-white/10 dark:text-stone-200",
  cancelled: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200",
};
const TYPE_STYLE: Record<StaffOrder["type"], string> = {
  dine_in: "bg-beige text-dark-brown",
  pickup: "bg-turquoise/10 text-turquoise dark:bg-teal-400/15 dark:text-teal-200",
  delivery: "bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-200",
};
const TYPE_ICON = { dine_in: UtensilsCrossed, pickup: ShoppingBag, delivery: Bike } as const;

function timeOf(iso: string): string {
  return iso ? new Date(iso).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jerusalem" }) : "";
}

/** "inside-4" → "שולחן 4 · פנים". */
function tableName(tableId: string, locale: "he" | "ar" | "en"): string {
  const match = /^(inside|outside)-(\d+)$/.exec(tableId);
  return match ? tableDisplayName({ area: match[1] as TableArea, number: Number(match[2]) }, locale) : tableId;
}

function Chip({ active, label, count, onClick, data }: { active: boolean; label: string; count: number; onClick: () => void; data: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-filter={data}
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors",
        active ? "border-dark-brown bg-dark-brown text-warm-white" : "border-beige-dark/40 bg-warm-white text-dark-brown"
      )}
    >
      {label}
      <span className="font-bold tabular-nums">{count}</span>
    </button>
  );
}

/** The words on a button: "Picked up & paid" when it still has to be paid, "Paid at the counter" for a card not finished. */
function actionLabel(order: StaffOrder, action: StaffOrder["actions"][number]): string {
  if (action === "paid" && order.awaitingOnlinePayment) return "staffApp.action.paidInsteadOfCard";
  if (action === "picked_up" && !order.paid) return "staffApp.action.pickedUpPaid";
  return `staffApp.action.${action}`;
}

const ACTION_ICON = {
  served_paid: Check,
  served: Check,
  paid: Banknote,
  ready: Check,
  picked_up: PackageCheck,
  out: Bike,
  delivered: PackageCheck,
} as const;

function OrderTile({
  order,
  flash,
  remind,
  busy,
  onAction,
}: {
  order: StaffOrder;
  flash: boolean;
  /** Ready for 10 minutes and still waiting: orange frame. */
  remind: boolean;
  busy: boolean;
  onAction: (action: StaffOrder["actions"][number]) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const Icon = TYPE_ICON[order.type];
  const typeLabel =
    order.type === "dine_in"
      ? tableName(order.tableId, locale)
      : order.type === "pickup"
        ? order.pickupTime
          ? t("staffApp.type.pickupAt").replace("{time}", order.pickupTime)
          : t("staffApp.type.pickup")
        : order.zoneName
          ? `${t("staffApp.type.delivery")} · ${order.zoneName}`
          : t("staffApp.type.delivery");

  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-2xl bg-warm-white p-4 shadow-soft",
        order.stage === "new" && "ring-2 ring-turquoise",
        remind && "ring-4 ring-orange-500 dark:ring-orange-400",
        flash && "ring-4 ring-amber-400/70",
        (order.stage === "done" || order.stage === "cancelled") && "opacity-75",
        order.payState.kind === "siteCard" && order.stage !== "cancelled" && "ring-2 ring-red-500"
      )}
      data-staff-order={order.orderNumber}
      data-type={order.type}
      data-stage={order.stage}
      data-flash={flash ? "yes" : undefined}
      data-remind={remind ? "yes" : undefined}
    >
      <div className="flex items-center gap-2">
        <span className={cn("inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold", TYPE_STYLE[order.type])}>
          <Icon className="h-3.5 w-3.5" strokeWidth={2} />
          {typeLabel}
        </span>
        <span className="text-xs text-coffee/60">{timeOf(order.createdAt)}</span>
        <span className={cn("ms-auto rounded-lg px-2 py-1 text-xs font-bold", STAGE_STYLE[order.stage])}>{t(`staffApp.stage.${order.stage}`)}</span>
      </div>
      {remind && order.readyAt && (
        <p className="self-start rounded-lg bg-orange-100 px-2 py-1 text-xs font-bold text-orange-900 dark:bg-orange-500/20 dark:text-orange-200" data-ready-reminder>
          {t("staffApp.readyFor").replace("{min}", String(Math.floor((Date.now() - Date.parse(order.readyAt)) / 60_000)))}
        </p>
      )}
      {/* "Card on the site — not paid, don't prepare": big and red, on top. */}
      {order.payState.kind === "siteCard" && order.stage !== "cancelled" && (
        <PaymentStateBadge state={order.payState} total={order.total} size="md" className="self-start" />
      )}
      <OrderPrintTag orderId={order.id} className="self-start" />
      <div className="flex flex-wrap items-baseline gap-x-2">
        <bdi className="text-lg font-extrabold text-dark-brown">{order.customerName || "—"}</bdi>
        <bdi dir="ltr" className="font-mono text-xs text-coffee/60">
          #{order.shortNumber}
        </bdi>
        {order.phoneLast4 && (
          <span className="text-xs text-coffee/70" data-phone-last4>
            {t("staffApp.phone")} <bdi dir="ltr">…{order.phoneLast4}</bdi>
          </span>
        )}
      </div>
      <ul className="space-y-0.5 text-sm text-dark-brown">
        {order.items.map((item, i) => (
          <li key={i}>
            {item.quantity}× <bdi>{item.name}</bdi>
            {item.extras.length ? <span className="text-xs text-coffee/55"> (+ {item.extras.join(", ")})</span> : null}
          </li>
        ))}
      </ul>
      {order.notes && <p className="rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:bg-amber-500/15 dark:text-amber-100">{order.notes}</p>}
      <div className="flex items-center gap-2 border-t border-beige-dark/20 pt-2">
        <span className="font-extrabold tabular-nums text-dark-brown">{formatPrice(order.total)}</span>
        {order.payState.kind !== "siteCard" && <PaymentStateBadge state={order.payState} total={order.total} />}
      </div>
      {order.type === "delivery" && (order.courierName || order.collect != null) && (
        <p className="flex flex-wrap gap-x-2 rounded-xl bg-beige/50 px-3 py-2 text-xs text-coffee/75 dark:bg-white/5" data-delivery-info>
          {order.courierName && <span>{t("staffApp.courier").replace("{name}", order.courierName)}</span>}
          {order.collect != null && order.stage !== "done" && (
            <span className="font-bold text-orange-800 dark:text-orange-300" data-collect>
              {t("staffApp.collect").replace("{amount}", formatPrice(order.collect))}
            </span>
          )}
        </p>
      )}
      {order.actions.length > 0 && (
        // The main action first, full width (one tap); the others under it.
        <div className="grid grid-cols-2 gap-2">
          {order.actions.map((action, i) => {
            const Icon = ACTION_ICON[action];
            const main = i === 0 && action !== "paid";
            return (
              <button
                key={action}
                type="button"
                disabled={busy}
                onClick={() => onAction(action)}
                data-action={action}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-xl font-bold disabled:opacity-50",
                  main ? "h-14 bg-turquoise text-base text-warm-white" : "h-12 border-2 border-turquoise/60 text-turquoise dark:border-teal-300/60 dark:text-teal-200",
                  // The first row is the main action; an odd one left at the end takes the whole row too.
                  (i === 0 || (i === order.actions.length - 1 && (order.actions.length - 1) % 2 === 1)) && "col-span-2"
                )}
              >
                {busy && i === 0 ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                {t(actionLabel(order, action))}
              </button>
            );
          })}
        </div>
      )}
    </li>
  );
}

/**
 * Staff screen → "Today's orders": every order of today (tables, pickup, delivery) with filters and
 * counts. One tap each: tables "served & paid" (or served / paid apart); pickup "picked up & paid"
 * from any stage, ready, paid; delivery "out" / "delivered" (any delivery, money at the door asked).
 * New pickup / delivery orders beep here (new table orders beep in the tables tab), and so does an
 * order ready for 10 minutes (once, orange frame until it moves on).
 */
export function TodayOrders({
  alerts,
  sentHere,
  onSignedOut,
  onNewCount,
}: {
  alerts: WorkAlerts;
  /** Orders this device just sent: no alert. */
  sentHere: MutableRefObject<Set<string>>;
  onSignedOut: () => void;
  /** Orders not started yet ("new"): the badge on the tab. */
  onNewCount: (count: number) => void;
}) {
  const t = useT();
  const [orders, setOrders] = useState<StaffOrder[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [type, setType] = useState<TypeFilter>("all");
  const [stage, setStage] = useState<StageFilter>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * The pay sheet: "paid"; "picked up" on an unpaid order (how it was settled at hand-over); "served &
   * paid" on an unpaid table order; "delivered" on a delivery with money to collect at the door.
   */
  const [pay, setPay] = useState<{ order: StaffOrder; mode: "paid" | "picked_up" | "served_paid" | "delivered" } | null>(null);
  const known = useRef<Set<string> | null>(null);
  /** Orders already reminded about (ready 10 minutes): one beep each, once. */
  const reminded = useRef<Set<string>>(new Set());
  const { notify } = alerts;
  const { keys: flash, add: flashOrders } = useSeenHighlight(alerts.visible, 6000);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/staff/orders", { cache: "no-store" });
      if (res.status === 401) return onSignedOut();
      const json = (await res.json()) as { ok?: boolean; orders?: StaffOrder[] };
      if (!res.ok || !json.ok || !json.orders) throw new Error("load");
      // Table orders alert in the tables tab; here only pickup and delivery. A site card order the
      // customer did not finish paying is not here: it alerts once it is paid.
      const fresh = newStaffOrders(known.current, json.orders, sentHere.current).filter((o) => o.type !== "dine_in");
      known.current = workIds(json.orders);
      // Ready for 10 minutes and still waiting (any type): one beep, once per order. Only here — the
      // tables tab shows the orange frame without a second beep.
      const due = newReadyReminders(reminded.current, staffWorkOrders(json.orders));
      for (const id of due) reminded.current.add(id);
      if (fresh.length) {
        notify(fresh.length);
        flashOrders(fresh.map((o) => o.id));
      } else if (due.length) {
        notify(1);
      }
      setOrders(json.orders);
      onNewCount(json.orders.filter((o) => o.stage === "new" && !o.awaitingSitePayment).length);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [flashOrders, notify, onNewCount, onSignedOut, sentHere]);

  // Every 10 s while seen, every 60 s while hidden, at once when seen again.
  useStaffPolling(load, TODAY_POLL_MS);

  // A site card order the customer did not finish paying is not shown at all (the server leaves it
  // out too; this is only a second guard). Once paid it comes back as a new order and prints.
  const work = useMemo(() => staffWorkOrders(orders ?? []), [orders]);
  const counts = useMemo(() => staffOrderCounts(work, type, stage), [work, type, stage]);
  const shown = useMemo(() => filterStaffOrders(work, type, stage), [work, type, stage]);

  const send = async (order: StaffOrder, action: StaffOrder["actions"][number], paidWith?: PaidWith | "none") => {
    setBusy(order.id);
    setError(null);
    // Table orders: the tables route (same rules as the tables tab). Pickup and delivery: the orders route.
    const tableOrder = order.type === "dine_in";
    const body = tableOrder
      ? action === "paid"
        ? { action: "paid", orderIds: [order.id], paidWith }
        : action === "served_paid"
          ? { action: "served_paid", orderId: order.id, ...(paidWith ? { paidWith } : {}) }
          : { action: "served", orderId: order.id }
      : { action, orderId: order.id, ...(paidWith ? { paidWith } : {}) };
    try {
      const res = await fetch(tableOrder ? "/api/staff/tables" : "/api/staff/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401) return onSignedOut();
      const json = (await res.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
      if (!res.ok || !json?.ok) {
        const code = json?.code ?? "";
        setError(
          t(
            code === "CANCELLED"
              ? "waiter.error.cancelled"
              : code === "UNPAID_SITE_CARD"
                ? "staffApp.error.unpaidSiteCard"
              : code === "ALREADY_PAID" || code === "ALREADY_SERVED" || code === "ALREADY_DONE" || code === "ALREADY_DELIVERED" || code === "ALREADY_OUT"
                ? "waiter.error.alreadyDone"
                : "courier.error.generic"
          )
        );
      }
      setPay(null);
      await load();
    } catch {
      setError(t("courier.error.generic"));
    } finally {
      setBusy(null);
    }
  };

  const onAction = (order: StaffOrder, action: StaffOrder["actions"][number]) => {
    if (action === "paid") return setPay({ order, mode: "paid" });
    if (action === "picked_up" && !order.paid) return setPay({ order, mode: "picked_up" });
    if (action === "served_paid" && !order.paid) return setPay({ order, mode: "served_paid" });
    if (action === "delivered" && order.collect != null) return setPay({ order, mode: "delivered" });
    void send(order, action);
  };
  const now = Date.now();

  if (!orders) {
    return (
      <div className="flex w-full justify-center py-16">
        <Loader2 className="h-7 w-7 animate-spin text-turquoise" aria-label={t("staff.checking")} />
      </div>
    );
  }

  return (
    <section className="w-full" data-today-orders aria-labelledby="today-orders-title">
      <div className="mb-3 flex items-center gap-3">
        <h1 id="today-orders-title" className="font-display text-2xl font-bold text-dark-brown">
          {t("staffApp.tab.orders")}
        </h1>
        <span className="flex items-center gap-1.5 text-xs text-coffee/60">
          <span className={cn("h-2 w-2 rounded-full", offline ? "bg-amber-500" : "animate-pulse bg-emerald-500")} />
          {offline ? t("courier.offline") : t("staffApp.live")}
        </span>
      </div>

      <div className="mb-2 flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t("staffApp.filter.type")}>
        {TYPE_FILTERS.map((f) => (
          <Chip key={f} data={`type-${f}`} active={type === f} label={t(`staffApp.filter.${f}`)} count={counts.byType[f]} onClick={() => setType(f)} />
        ))}
      </div>
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t("staffApp.filter.stage")}>
        {STAGE_FILTERS.map((f) => (
          <Chip key={f} data={`stage-${f}`} active={stage === f} label={t(`staffApp.stageFilter.${f}`)} count={counts.byStage[f]} onClick={() => setStage(f)} />
        ))}
      </div>

      {error && (
        <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-staff-orders-error>
          {error}
        </p>
      )}

      {shown.length === 0 ? (
        <p className="rounded-2xl bg-warm-white p-6 text-center text-coffee/60 shadow-soft" data-no-orders>
          {t("staffApp.empty")}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-staff-order-list>
          {shown.map((order) => (
            <OrderTile
              key={order.id}
              order={order}
              flash={flash.has(order.id)}
              remind={readyTooLong(order, now)}
              busy={busy === order.id}
              onAction={(action) => onAction(order, action)}
            />
          ))}
        </ul>
      )}

      {pay && (
        <PaySheet<PaidWith | "none">
          title={t(
            pay.mode === "picked_up"
              ? "staffApp.pickedUpUnpaid"
              : pay.mode === "served_paid"
                ? "staffApp.action.served_paid"
                : pay.mode === "delivered"
                  ? "staffApp.deliveredCollect"
                  : pay.order.awaitingOnlinePayment
                ? "staffApp.payInsteadOfCard"
                : pay.order.type === "pickup"
                  ? "staffApp.payPickup"
                  : "waiter.payOne"
          )}
          note={pay.order.awaitingOnlinePayment ? t("staffApp.cardNotFinished") : undefined}
          amount={pay.order.total}
          busy={busy === pay.order.id}
          allowNone={pay.mode === "picked_up"}
          onCancel={() => setPay(null)}
          onConfirm={(paidWith) => void send(pay.order, pay.mode, paidWith)}
        />
      )}
    </section>
  );
}
