"use client";

import { Fragment, useState, type ComponentType, type ReactNode } from "react";
import {
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Globe,
  Layers,
  Search,
  SlidersHorizontal,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { PAYMENT_BUCKETS } from "@/lib/orders/dashboard";
import { OPERATIONAL_FILTERS, type OperationalOrderStatus } from "@/lib/orders/status";
import {
  ORDER_KINDS,
  PAYMENT_STATE_FILTERS,
  UNPAID_FILTERS,
  type OrderDateFilter,
  type OrderEnteredByFilter,
  type OrderKindFilter,
  type OrderPaymentFilter,
} from "@/lib/orders/list-filters";
import { ActiveDot, OrderDatePanel, OrderDatePopover, dateFilterLabel, filterTriggerClass } from "./order-date-picker";

/**
 * Admin → Orders filter bar (look only; the filtering itself is in orders-admin / list-filters).
 * Computer: search on its own row, then date / status / payment / entered-by of one size, then the
 * kind chips. Phone: search + "Filters" (a sheet from the bottom with "Apply"), chips scroll sideways.
 * A filter that is not at its default stands out (turquoise border + dot); "Clear all" when any is on.
 */

export type StatusFilter = OperationalOrderStatus | "all" | "overdue" | "waiting";

export type OrderFilters = {
  date: OrderDateFilter;
  status: StatusFilter;
  payment: OrderPaymentFilter;
  enteredBy: OrderEnteredByFilter;
};

export const DEFAULT_ORDER_FILTERS: OrderFilters = {
  date: { kind: "today" },
  status: "all",
  payment: "all",
  enteredBy: "all",
};

type Icon = ComponentType<{ className?: string }>;

const STATUS_OPTIONS: StatusFilter[] = ["all", "overdue", "waiting", ...OPERATIONAL_FILTERS];
const statusKey = (value: StatusFilter) =>
  value === "all"
    ? "admin.status.all"
    : value === "overdue"
      ? "admin.orders.overdue"
      : value === "waiting"
        ? "admin.orders.waitingToClose"
        : `admin.status.${value}`;

const PAYMENT_GROUPS: { key: string; items: readonly OrderPaymentFilter[] }[] = [
  { key: "admin.orders.payGroup.general", items: ["all", "paid"] },
  { key: "admin.orders.payGroup.byMethod", items: PAYMENT_BUCKETS },
  { key: "admin.orders.payGroup.state", items: [...UNPAID_FILTERS, ...PAYMENT_STATE_FILTERS] },
];
const paymentKey = (value: OrderPaymentFilter) =>
  value === "all"
    ? "admin.orders.allPayments"
    : value === "paid"
      ? "admin.orders.payFilter.paidAll"
      : (UNPAID_FILTERS as readonly string[]).includes(value)
        ? `admin.orders.payFilter.${value}`
        : (PAYMENT_STATE_FILTERS as readonly string[]).includes(value)
        ? `admin.payment.${value}`
        : `admin.orders.pay.${value}`;
/** Cash = note, card = card, on the site = globe. */
export function paymentIcon(value: OrderPaymentFilter): Icon {
  if (value === "all") return Layers;
  if (value === "paid") return CheckCircle2;
  if (value === "online") return Globe;
  if (value === "pending" || value === "unpaid") return Clock;
  if (value === "failed") return XCircle;
  if (value === "refunded") return Undo2;
  return value.endsWith("Card") ? CreditCard : Banknote;
}

const ENTERED_BY: OrderEnteredByFilter[] = ["all", "customer", "staff"];

function isDateActive(date: OrderDateFilter) {
  return date.kind !== "today";
}
export function activeFilterCount(filters: OrderFilters) {
  return (
    Number(isDateActive(filters.date)) +
    Number(filters.status !== "all") +
    Number(filters.payment !== "all") +
    Number(filters.enteredBy !== "all")
  );
}

export function OrdersFilterBar({
  filters,
  onChange,
  searchInput,
  onSearchInput,
  typeFilter,
  onTypeFilter,
  kindCounts,
  loading,
  today,
}: {
  filters: OrderFilters;
  onChange: (next: OrderFilters) => void;
  searchInput: string;
  onSearchInput: (value: string) => void;
  typeFilter: OrderKindFilter;
  onTypeFilter: (value: OrderKindFilter) => void;
  kindCounts: Record<OrderKindFilter, number>;
  loading: boolean;
  today: string;
}) {
  const t = useT();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<OrderFilters>(filters);
  const count = activeFilterCount(filters);
  const anyActive = count > 0 || typeFilter !== "all" || searchInput.trim() !== "";
  const set = <K extends keyof OrderFilters>(key: K, value: OrderFilters[K]) => onChange({ ...filters, [key]: value });
  const clearAll = () => {
    onChange(DEFAULT_ORDER_FILTERS);
    onTypeFilter("all");
    onSearchInput("");
  };

  return (
    <section
      className="mt-4 rounded-2xl border border-beige-dark/15 bg-warm-white p-3 shadow-soft dark:border-white/10"
      data-orders-filter-bar
    >
      {/* Row 1: search (and, on a phone, the Filters button). */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-coffee/40" />
          <input
            value={searchInput}
            onChange={(event) => onSearchInput(event.target.value)}
            placeholder={t("admin.orders.searchV2")}
            className="h-10 w-full rounded-xl border border-beige-dark/40 bg-warm-white/80 ps-10 pe-9 text-sm text-dark-brown placeholder:text-coffee/45 focus:outline-none focus:ring-2 focus:ring-turquoise/20 dark:border-white/15"
            data-orders-search
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => onSearchInput("")}
              aria-label={t("admin.orders.filters.clearSearch")}
              className="absolute end-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-coffee/50 hover:bg-beige/60 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <button
          type="button"
          className={cn(filterTriggerClass(count > 0), "w-auto shrink-0 justify-center md:hidden")}
          onClick={() => {
            setDraft(filters);
            setSheetOpen(true);
          }}
          data-orders-filters-open
        >
          <SlidersHorizontal className="h-4 w-4" />
          {t("admin.orders.filters.button")}
          {count > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-turquoise px-1 text-[11px] font-bold text-white">
              {count}
            </span>
          )}
        </button>
      </div>

      {/* Row 2 (computer): four filters of one size. */}
      <div className="mt-3 hidden gap-2 md:grid md:grid-cols-2 xl:grid-cols-4" data-orders-filter-row>
        <OrderDatePopover value={filters.date} onChange={(date) => set("date", date)} today={today} active={isDateActive(filters.date)} />

        <Select value={filters.status} onValueChange={(value) => set("status", value as StatusFilter)}>
          <SelectTrigger aria-label={t("admin.orders.filter.status")} className={filterTriggerClass(filters.status !== "all")}>
            <div className="flex min-w-0 items-center gap-1.5">
              {filters.status !== "all" && <ActiveDot />}
              <span className="shrink-0 text-coffee/50">{t("admin.orders.filter.status")}:</span>
              <span className="min-w-0 truncate"><SelectValue /></span>
            </div>
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((value, i) => (
              <Fragment key={value}>
                {i === 2 && <SelectSeparator />}
                <SelectItem value={value}>{t(statusKey(value))}</SelectItem>
              </Fragment>
            ))}
          </SelectContent>
        </Select>

        <Select value={filters.payment} onValueChange={(value) => set("payment", value as OrderPaymentFilter)}>
          <SelectTrigger
            aria-label={t("admin.orders.filter.payment")}
            className={filterTriggerClass(filters.payment !== "all")}
            data-orders-payment
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {filters.payment !== "all" && <ActiveDot />}
              <span className="shrink-0 text-coffee/50">{t("admin.orders.filter.payment")}:</span>
              <span className="min-w-0 truncate"><SelectValue /></span>
            </div>
          </SelectTrigger>
          <SelectContent className="min-w-[15rem]">
            {PAYMENT_GROUPS.map((group, gi) => (
              <SelectGroup key={group.key} data-payment-group={group.key}>
                {gi > 0 && <SelectSeparator />}
                <SelectLabel>{t(group.key)}</SelectLabel>
                {group.items.map((value) => {
                  const Icon = paymentIcon(value);
                  return (
                    <SelectItem key={value} value={value}>
                      <span className="inline-flex items-center gap-2">
                        <Icon className="h-4 w-4 shrink-0 text-coffee/45" />
                        {t(paymentKey(value))}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>

        <Select value={filters.enteredBy} onValueChange={(value) => set("enteredBy", value as OrderEnteredByFilter)}>
          <SelectTrigger
            aria-label={t("admin.orders.filter.enteredBy")}
            className={filterTriggerClass(filters.enteredBy !== "all")}
            data-orders-entered-by
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {filters.enteredBy !== "all" && <ActiveDot />}
              <span className="shrink-0 text-coffee/50">{t("admin.orders.filter.enteredBy")}:</span>
              <span className="min-w-0 truncate"><SelectValue /></span>
            </div>
          </SelectTrigger>
          <SelectContent>
            {ENTERED_BY.map((value) => (
              <SelectItem key={value} value={value}>{t(`admin.orders.enteredBy.${value}`)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Row 3: kind chips (scroll sideways on a phone) and "Clear all". */}
      <div className="mt-3 flex items-center gap-2">
        <div
          className="-mx-1 flex min-w-0 flex-1 gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible md:pb-0"
          role="group"
          aria-label={t("admin.orders.filter.type")}
          data-orders-kind-chips
        >
          {(["all", ...ORDER_KINDS] as const).map((kind) => {
            const on = typeFilter === kind;
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={on}
                onClick={() => onTypeFilter(kind)}
                data-orders-kind={kind}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border pe-1.5 ps-3.5 text-sm font-semibold shadow-sm transition active:scale-[0.98]",
                  on
                    ? "border-turquoise bg-turquoise text-white"
                    : "border-beige-dark/30 bg-warm-white text-coffee/80 hover:border-turquoise/50 hover:text-dark-brown dark:border-white/15"
                )}
              >
                {t(`admin.orders.kind.${kind}`)}
                <span
                  className={cn(
                    "flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-xs font-bold tabular-nums",
                    on ? "bg-white/25 text-white" : "bg-beige/70 text-coffee/75 dark:bg-white/10 dark:text-white/75"
                  )}
                >
                  {loading ? "…" : kindCounts[kind]}
                </span>
              </button>
            );
          })}
        </div>
        {anyActive && (
          <button
            type="button"
            onClick={clearAll}
            className="hidden h-10 shrink-0 items-center gap-1 rounded-xl px-3 text-sm font-medium text-turquoise hover:bg-turquoise/10 md:inline-flex"
            data-orders-clear-all
          >
            <X className="h-4 w-4" />
            {t("admin.orders.filters.clearAll")}
          </button>
        )}
      </div>

      {/* Phone: the active filters in one line, each removable, and "Clear all". */}
      {anyActive && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 md:hidden" data-orders-active-summary>
          {isDateActive(filters.date) && (
            <Pill onClear={() => set("date", DEFAULT_ORDER_FILTERS.date)} label={dateFilterLabel(filters.date, today, t)} />
          )}
          {filters.status !== "all" && <Pill onClear={() => set("status", "all")} label={t(statusKey(filters.status))} />}
          {filters.payment !== "all" && <Pill onClear={() => set("payment", "all")} label={t(paymentKey(filters.payment))} />}
          {filters.enteredBy !== "all" && (
            <Pill onClear={() => set("enteredBy", "all")} label={t(`admin.orders.enteredBy.${filters.enteredBy}`)} />
          )}
          <button type="button" onClick={clearAll} className="h-8 px-2 text-xs font-semibold text-turquoise">
            {t("admin.orders.filters.clearAll")}
          </button>
        </div>
      )}

      <Drawer open={sheetOpen} onOpenChange={setSheetOpen}>
        <DrawerContent className="max-h-[92dvh]" data-orders-filter-sheet>
          <div className="flex items-center justify-between px-4 pb-2 pt-3">
            <DrawerTitle className="text-base">{t("admin.orders.filters.title")}</DrawerTitle>
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_ORDER_FILTERS)}
              className="text-sm font-medium text-turquoise"
            >
              {t("admin.orders.filters.clearAll")}
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-4">
            <SheetSection title={t("admin.orders.filter.date")}>
              <OrderDatePanel value={draft.date} onChange={(date) => setDraft((d) => ({ ...d, date }))} today={today} />
            </SheetSection>
            <SheetSection title={t("admin.orders.filter.status")}>
              <OptionPills
                options={STATUS_OPTIONS.map((value) => ({ value, label: t(statusKey(value)) }))}
                value={draft.status}
                onChange={(status) => setDraft((d) => ({ ...d, status }))}
              />
            </SheetSection>
            <SheetSection title={t("admin.orders.filter.payment")}>
              <div className="space-y-3">
                {PAYMENT_GROUPS.map((group) => (
                  <div key={group.key}>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-coffee/45">{t(group.key)}</p>
                    <OptionPills
                      options={group.items.map((value) => ({ value, label: t(paymentKey(value)), icon: paymentIcon(value) }))}
                      value={draft.payment}
                      onChange={(payment) => setDraft((d) => ({ ...d, payment }))}
                    />
                  </div>
                ))}
              </div>
            </SheetSection>
            <SheetSection title={t("admin.orders.filter.enteredBy")}>
              <OptionPills
                options={ENTERED_BY.map((value) => ({ value, label: t(`admin.orders.enteredBy.${value}`) }))}
                value={draft.enteredBy}
                onChange={(enteredBy) => setDraft((d) => ({ ...d, enteredBy }))}
              />
            </SheetSection>
          </div>
          <div className="border-t border-beige-dark/20 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-white/10">
            <button
              type="button"
              onClick={() => {
                onChange(draft);
                setSheetOpen(false);
              }}
              className="h-12 w-full rounded-xl bg-turquoise text-base font-semibold text-white hover:bg-turquoise/90"
              data-orders-filters-apply
            >
              {t("admin.orders.filters.apply")}
            </button>
          </div>
        </DrawerContent>
      </Drawer>
    </section>
  );
}

function Pill({ label, onClear }: { label: string; onClear: () => void }) {
  const t = useT();
  return (
    <span className="inline-flex h-8 items-center gap-1 rounded-full border border-turquoise/40 bg-turquoise/10 pe-1 ps-3 text-xs font-medium text-dark-brown">
      <span dir="auto">{label}</span>
      <button
        type="button"
        onClick={onClear}
        aria-label={`${t("admin.orders.filters.remove")} ${label}`}
        className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-turquoise/20"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-dark-brown">{title}</h3>
      {children}
    </section>
  );
}

function OptionPills<V extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: V; label: string; icon?: Icon }[];
  value: V;
  onChange: (value: V) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {options.map((option) => {
        const on = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition",
              on
                ? "border-turquoise bg-turquoise text-white"
                : "border-beige-dark/30 text-coffee/80 dark:border-white/15"
            )}
          >
            {Icon && <Icon className={cn("h-4 w-4 shrink-0", on ? "text-white" : "text-coffee/45")} />}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
