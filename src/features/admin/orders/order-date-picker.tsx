"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { cn } from "@/lib/utils";
import { normalizeRange, shiftDay, type OrderDateFilter } from "@/lib/orders/list-filters";
import { makeRoomBelow } from "@/lib/ui/room-below";

/**
 * Admin → Orders date choice: shortcuts (today / yesterday / 7 days / this month / all), a small
 * month calendar (one day, or a start and an end day), From / To, ‹ › one day and Clear.
 * No date package: days are "YYYY-MM-DD" (Israel calendar days, as the list filter reads them).
 */

type Shortcut = "today" | "yesterday" | "week" | "month" | "all";
const SHORTCUTS: Shortcut[] = ["today", "yesterday", "week", "month", "all"];
const SHORTCUT_KEY: Record<Shortcut, string> = {
  today: "admin.orders.today",
  yesterday: "admin.orders.period.yesterday",
  week: "admin.orders.lastWeek",
  month: "admin.orders.date.thisMonth",
  all: "admin.orders.allDates",
};

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;

/** The days a filter covers (inclusive), or null for every date. */
export function selectedDays(filter: OrderDateFilter, today: string): { from: string; to: string } | null {
  switch (filter.kind) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = shiftDay(today, -1);
      return { from: y, to: y };
    }
    case "week":
      return { from: shiftDay(today, -6), to: today };
    case "all":
      return null;
    case "range":
      return normalizeRange(filter.from, filter.to);
  }
}

function activeShortcut(filter: OrderDateFilter, today: string): Shortcut | null {
  if (filter.kind !== "range") return filter.kind;
  const range = normalizeRange(filter.from, filter.to);
  return range && range.from === monthStart(today) && range.to === today ? "month" : null;
}

function shortcutFilter(shortcut: Shortcut, today: string): OrderDateFilter {
  if (shortcut !== "month") return { kind: shortcut };
  const from = monthStart(today);
  return { kind: "range", from, to: from === today ? "" : today };
}

const dd = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const ddyy = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** What the date button says: "Today", "This month", "12/12" or "10/12–14/12". */
export function dateFilterLabel(filter: OrderDateFilter, today: string, t: (key: string) => string): string {
  const shortcut = activeShortcut(filter, today);
  if (shortcut) return t(SHORTCUT_KEY[shortcut]);
  const range = filter.kind === "range" ? normalizeRange(filter.from, filter.to) : null;
  if (!range) return t("admin.orders.date.pick");
  return range.from === range.to ? dd(range.from) : `${dd(range.from)}–${dd(range.to)}`;
}

function intlLocale(locale: string) {
  return locale === "ar" ? "ar-u-nu-latn" : locale === "en" ? "en-GB" : "he-IL";
}

/** The panel itself: used in the desktop pop-up and inside the phone's filter sheet. */
export function OrderDatePanel({
  value,
  onChange,
  today,
  className,
  layout = "stacked",
  footerEnd,
}: {
  value: OrderDateFilter;
  onChange: (next: OrderDateFilter) => void;
  today: string;
  className?: string;
  /** "wide": the computer pop-up (shortcuts in a side column); "stacked": the phone sheet. */
  layout?: "wide" | "stacked";
  /** Extra button at the end of the footer row (the pop-up's Close). */
  footerEnd?: ReactNode;
}) {
  const t = useT();
  const { locale } = useLocale();
  const selected = selectedDays(value, today);
  const shortcut = activeShortcut(value, today);
  // Which end the next tap on the calendar sets.
  const [pickingEnd, setPickingEnd] = useState(false);
  const [month, setMonth] = useState(() => (selected?.to ?? today).slice(0, 7));

  const weekdays = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(intlLocale(locale), { weekday: "narrow", timeZone: "UTC" });
    // 2026-01-04 is a Sunday: the week starts on Sunday, as in Israel.
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2026, 0, 4 + i))));
  }, [locale]);
  const monthTitle = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    return new Intl.DateTimeFormat(intlLocale(locale), { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(y, m - 1, 15))
    );
  }, [locale, month]);

  const cells = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return [
      ...Array.from({ length: first }, () => null),
      ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
    ];
  }, [month]);

  const shiftMonth = (by: number) => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + by, 1));
    setMonth(d.toISOString().slice(0, 7));
  };
  const canNextMonth = month < today.slice(0, 7);

  const pickDay = (day: string) => {
    const from = value.kind === "range" ? value.from : "";
    if (!pickingEnd || !from || day < from) {
      onChange({ kind: "range", from: day, to: "" });
      setPickingEnd(true);
      return;
    }
    onChange({ kind: "range", from, to: day === from ? "" : day });
    setPickingEnd(false);
  };

  const stepDay = (by: number) => {
    const base = selected ?? { from: today, to: today };
    if (by > 0 && base.to >= today) return;
    const single = base.from === base.to;
    const next = { from: shiftDay(base.from, by), to: single ? "" : shiftDay(base.to, by) };
    onChange({ kind: "range", ...next });
    setMonth((next.to || next.from).slice(0, 7));
  };

  const wide = layout === "wide";
  const box = (active: boolean) =>
    cn(
      "flex h-10 min-w-0 flex-1 flex-col justify-center rounded-xl border px-3 text-start transition",
      active ? "border-turquoise ring-2 ring-turquoise/20" : "border-beige-dark/30 dark:border-white/15"
    );
  const pickShortcut = (key: Shortcut) => {
    const next = shortcutFilter(key, today);
    onChange(next);
    setPickingEnd(false);
    const days = selectedDays(next, today);
    if (days) setMonth(days.to.slice(0, 7));
  };

  const shortcuts = (
    <div
      className={cn(wide ? "flex flex-col gap-1" : "flex flex-wrap gap-1.5")}
      role="group"
      aria-label={t("admin.orders.filter.date")}
      data-date-shortcuts
    >
      {SHORTCUTS.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={shortcut === key}
          data-date-shortcut={key}
          onClick={() => pickShortcut(key)}
          className={cn(
            "border text-xs font-medium transition",
            wide ? "h-9 w-full rounded-lg px-3 text-start text-sm" : "h-8 rounded-full px-3",
            shortcut === key
              ? "border-turquoise bg-turquoise text-white"
              : cn(
                  "text-coffee/75 hover:border-turquoise/50",
                  wide ? "border-transparent hover:bg-beige/50 dark:hover:bg-white/5" : "border-beige-dark/30 dark:border-white/15"
                )
          )}
        >
          {t(SHORTCUT_KEY[key])}
        </button>
      ))}
    </div>
  );

  const boxes = (
    <div className="flex items-center gap-2">
      <button type="button" className={box(!pickingEnd)} onClick={() => setPickingEnd(false)} data-orders-range-from>
        <span className="text-[10px] leading-3 text-coffee/50">{t("admin.orders.date.from")}</span>
        <span dir="ltr" className="self-start text-sm font-semibold tabular-nums text-dark-brown">
          {selected ? ddyy(selected.from) : "—"}
        </span>
      </button>
      <button
        type="button"
        className={box(pickingEnd)}
        onClick={() => value.kind === "range" && value.from && setPickingEnd(true)}
        data-orders-range-to
      >
        <span className="text-[10px] leading-3 text-coffee/50">{t("admin.orders.date.to")}</span>
        <span dir="ltr" className="self-start text-sm font-semibold tabular-nums text-dark-brown">
          {selected && selected.to !== selected.from ? ddyy(selected.to) : "—"}
        </span>
      </button>
    </div>
  );

  const calendar = (
    <div className="rounded-xl border border-beige-dark/20 p-2 dark:border-white/10">
      <div className="mb-1 flex items-center justify-between">
        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-beige/60 dark:hover:bg-white/10"
          onClick={() => shiftMonth(-1)}
          aria-label={t("admin.orders.date.prevMonth")}
        >
          <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
        </button>
        <span className="text-sm font-semibold text-dark-brown" data-calendar-month={month}>{monthTitle}</span>
        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-beige/60 disabled:opacity-30 dark:hover:bg-white/10"
          onClick={() => shiftMonth(1)}
          disabled={!canNextMonth}
          aria-label={t("admin.orders.date.nextMonth")}
        >
          <ChevronRight className="h-4 w-4 rtl:rotate-180" />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] font-medium text-coffee/45">
        {weekdays.map((name, i) => (
          <span key={i} className={wide ? "py-0.5" : "py-1"}>{name}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center" data-calendar-days>
        {cells.map((day, i) => {
          if (!day) return <span key={`e${i}`} />;
          const future = day > today;
          const inRange = Boolean(selected && day >= selected.from && day <= selected.to);
          const edge = Boolean(selected && (day === selected.from || day === selected.to));
          return (
            <button
              key={day}
              type="button"
              disabled={future}
              onClick={() => pickDay(day)}
              data-day={day}
              aria-pressed={inRange}
              className={cn(
                "mx-auto flex w-full items-center justify-center text-sm tabular-nums transition disabled:cursor-not-allowed disabled:opacity-25",
                wide ? "h-8" : "h-9",
                inRange && !edge && "bg-turquoise/15 text-dark-brown",
                edge && "rounded-lg bg-turquoise font-semibold text-white",
                !inRange && "rounded-lg hover:bg-beige/60 dark:hover:bg-white/10",
                day === today && !edge && "font-bold text-turquoise"
              )}
            >
              {Number(day.slice(8, 10))}
            </button>
          );
        })}
      </div>
    </div>
  );

  const steps = (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-beige-dark/30 hover:border-turquoise/50 dark:border-white/15"
        onClick={() => stepDay(-1)}
        aria-label={t("admin.orders.date.prevDay")}
        title={t("admin.orders.date.prevDay")}
      >
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
      </button>
      <button
        type="button"
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-beige-dark/30 hover:border-turquoise/50 disabled:opacity-30 dark:border-white/15"
        onClick={() => stepDay(1)}
        disabled={!selected || selected.to >= today}
        aria-label={t("admin.orders.date.nextDay")}
        title={t("admin.orders.date.nextDay")}
      >
        <ChevronRight className="h-4 w-4 rtl:rotate-180" />
      </button>
    </div>
  );
  const clear = (
    <button
      type="button"
      className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm text-coffee/70 hover:bg-beige/60 dark:hover:bg-white/10"
      onClick={() => {
        onChange({ kind: "today" });
        setPickingEnd(false);
        setMonth(today.slice(0, 7));
      }}
      data-orders-range-clear
    >
      <X className="h-4 w-4" />
      {t("admin.orders.date.clear")}
    </button>
  );
  const hint = <p className="text-[11px] leading-4 text-coffee/45">{t("admin.orders.date.calendarHint")}</p>;

  if (wide) {
    // Computer pop-up: wide and low. Shortcuts in a column at the side; From / To and the calendar
    // next to them; one footer row. Fits a 1366×768 screen without scrolling inside.
    return (
      <div className={cn("w-full", className)} data-orders-date-panel data-layout="wide">
        <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] gap-3">
          <div className="border-e border-beige-dark/20 pe-3 dark:border-white/10">{shortcuts}</div>
          <div className="space-y-2">
            {boxes}
            {calendar}
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 border-t border-beige-dark/20 pt-3 dark:border-white/10">
          {steps}
          <div className="min-w-0 flex-1 px-1">{hint}</div>
          {clear}
          {footerEnd}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("w-full space-y-3", className)} data-orders-date-panel data-layout="stacked">
      {shortcuts}
      {boxes}
      {calendar}
      {hint}
      <div className="flex items-center gap-1">
        {steps}
        <div className="ms-auto flex items-center gap-1">
          {clear}
          {footerEnd}
        </div>
      </div>
    </div>
  );
}

/** Desktop: a button like the other filters that opens the panel under it; closes on a tap outside / Esc. */
export function OrderDatePopover({
  value,
  onChange,
  today,
  active,
}: {
  value: OrderDateFilter;
  onChange: (next: OrderDateFilter) => void;
  today: string;
  active: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Opens downward; without room below, the page scrolls up smoothly so the whole pop-up shows.
  useLayoutEffect(() => {
    if (open && button.current && panel.current) makeRoomBelow(button.current, panel.current.offsetHeight + 8);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrap} className="relative min-w-0">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t("admin.orders.filter.date")}
        onClick={() => setOpen((v) => !v)}
        data-orders-date
        className={filterTriggerClass(active)}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {active && <ActiveDot />}
          <CalendarDays className="h-4 w-4 shrink-0 text-coffee/45" />
          <span className="shrink-0 text-coffee/50">{t("admin.orders.filter.date")}:</span>
          <span className="truncate" dir="auto">{dateFilterLabel(value, today, t)}</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-50 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label={t("admin.orders.filter.date")}
          className="absolute start-0 top-full z-[1015] mt-2 w-[38rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-beige-dark/30 bg-warm-white p-3 shadow-elevated ring-1 ring-black/5 dark:border-white/10 dark:ring-white/10"
          data-orders-date-popover
        >
          <OrderDatePanel
            value={value}
            onChange={onChange}
            today={today}
            layout="wide"
            footerEnd={
              <button
                type="button"
                className="h-9 shrink-0 rounded-lg bg-turquoise px-4 text-sm font-semibold text-white hover:bg-turquoise/90"
                onClick={() => setOpen(false)}
              >
                {t("admin.orders.date.close")}
              </button>
            }
          />
        </div>
      )}
    </div>
  );
}

/** Same look for every filter button / select; a filter that is not at its default stands out. */
export function filterTriggerClass(active: boolean) {
  return cn(
    "flex h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 text-start text-sm transition focus:outline-none focus:ring-2 focus:ring-turquoise/20",
    active
      ? "border-turquoise bg-turquoise/5 font-medium text-dark-brown dark:bg-turquoise/10"
      : "border-beige-dark/40 bg-warm-white/80 text-dark-brown hover:border-turquoise/40 dark:border-white/15"
  );
}

export function ActiveDot() {
  return <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-turquoise" data-filter-active-dot />;
}
