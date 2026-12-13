"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Armchair, Loader2, PlusCircle, ReceiptText, ScanLine, ShoppingBag, Tablet } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { cn } from "@/lib/utils";
import { tableAreaName, tablesByArea, type DineInTable } from "@/lib/fulfillment/settings";
import { WaiterTables } from "@/features/staff/waiter-tables";
import { WaiterNewOrder } from "@/features/staff/waiter-new-order";
import { TodayOrders } from "@/features/staff/today-orders";
import { SoundButton } from "@/features/staff/sound-button";
import { ClubScanAdmin, type ScanTransport } from "@/features/admin/club-scan/club-scan-admin";
import type { AdminFetchResult } from "@/lib/auth/client-admin-fetch";
// The screen stays on through the tables tab (always mounted): useScreenWakeLock there.
import { useWorkAlerts } from "@/features/staff/use-work-alerts";
import { DeviceOwnerDialog, type DeviceOwnerState } from "@/features/staff/device-owner-dialog";
import { PrintAlertStrip, StaffPrintAlertsProvider } from "@/features/print-alerts/print-alerts";

export type StaffTab = "tables" | "orders" | "new" | "scan";
const TABS: { id: StaffTab; icon: typeof Armchair }[] = [
  { id: "tables", icon: Armchair },
  { id: "orders", icon: ReceiptText },
  { id: "new", icon: PlusCircle },
  { id: "scan", icon: ScanLine },
];
const TAB_IDS = new Set<string>(TABS.map((tab) => tab.id));

/** The club card from a staff device: its cookie signs the request (no Firebase sign-in). */
async function staffPost<T>(path: string, body: unknown): Promise<AdminFetchResult<T>> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => undefined)) as T | undefined;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0 };
  }
}
export const STAFF_SCAN_TRANSPORT: ScanTransport = { post: staffPost, scanPath: "/api/staff/club/scan", coffeePath: "/api/staff/club/coffee" };
/** The tab this device opens on (kept on the device). */
export const STAFF_TAB_KEY = "mishkat-staff-tab";

/**
 * "New order" tab: at a table (pick the table) or pickup at the counter (the customer's name, phone
 * optional; paid at the counter) — then the same order form. No delivery from here.
 */
function NewOrderTab({ onSignedOut, onSent }: { onSignedOut: () => void; onSent: (orderNumber: string) => void }) {
  const t = useT();
  const { locale } = useLocale();
  const [data, setData] = useState<{ tables: DineInTable[]; dineInEnabled: boolean } | null>(null);
  const [kind, setKind] = useState<"dine_in" | "pickup">("dine_in");
  const [table, setTable] = useState<DineInTable | null>(null);
  const [ordering, setOrdering] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/staff/tables", { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) return onSignedOut();
        const json = (await res.json()) as { ok?: boolean; tables?: DineInTable[]; dineInEnabled?: boolean };
        if (!cancelled && json.ok) setData({ tables: json.tables ?? [], dineInEnabled: json.dineInEnabled !== false });
      })
      .catch(() => !cancelled && setData({ tables: [], dineInEnabled: false }));
    return () => {
      cancelled = true;
    };
  }, [onSignedOut]);

  if (!data) {
    return (
      <div className="flex w-full justify-center py-16">
        <Loader2 className="h-7 w-7 animate-spin text-turquoise" aria-label={t("staff.checking")} />
      </div>
    );
  }
  if (ordering) {
    return (
      <WaiterNewOrder
        table={kind === "pickup" ? null : table}
        onBack={() => {
          setOrdering(false);
          setTable(null);
        }}
        onSignedOut={onSignedOut}
        onSent={(orderNumber) => {
          onSent(orderNumber);
          setOrdering(false);
          setTable(null);
          setNotice(t("waiter.newOrder.sent").replace("{number}", orderNumber));
        }}
      />
    );
  }
  return (
    <section className="w-full" data-new-order-tab aria-labelledby="new-order-title">
      <h1 id="new-order-title" className="mb-1 font-display text-2xl font-bold text-dark-brown">
        {t("staffApp.tab.new")}
      </h1>
      <div role="radiogroup" aria-label={t("staffApp.orderKind")} className="mb-4 grid max-w-md grid-cols-2 gap-2">
        {(["dine_in", "pickup"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={kind === value}
            onClick={() => setKind(value)}
            data-order-kind={value}
            className={cn(
              "flex h-12 items-center justify-center gap-2 rounded-xl border-2 font-bold",
              kind === value ? "border-turquoise bg-turquoise text-white" : "border-beige-dark/40 bg-warm-white text-dark-brown"
            )}
          >
            {value === "pickup" ? <ShoppingBag className="h-4 w-4" /> : <Armchair className="h-4 w-4" />}
            {t(value === "pickup" ? "staffApp.kind.pickup" : "staffApp.kind.table")}
          </button>
        ))}
      </div>
      {notice && (
        <p className="mb-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800" role="status" data-order-sent>
          {notice}
        </p>
      )}
      {kind === "pickup" ? (
        <div className="max-w-md rounded-2xl bg-warm-white p-4 shadow-soft" data-pickup-start>
          <p className="text-sm text-coffee/70">{t("staffApp.pickupHint")}</p>
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setOrdering(true);
            }}
            className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-turquoise font-bold text-white"
            data-pickup-begin
          >
            <ShoppingBag className="h-5 w-5" />
            {t("staffApp.pickupBegin")}
          </button>
        </div>
      ) : (
        <>
      <p className="mb-3 text-sm text-coffee/65">{t("staffApp.pickTable")}</p>
      {!data.dineInEnabled && <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{t("waiter.dineInOff")}</p>}
      {tablesByArea(data.tables).map((group) => (
        <div key={group.area} className="mb-4">
          <h2 className="mb-2 text-sm font-bold text-coffee/70">{tableAreaName(group.area, locale)}</h2>
          <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
            {group.tables.map((tb) => (
              <li key={tb.id}>
                <button
                  type="button"
                  disabled={!data.dineInEnabled}
                  onClick={() => {
                    setNotice(null);
                    setTable(tb);
                    setOrdering(true);
                  }}
                  data-pick-table={tb.id}
                  className="flex h-16 w-full items-center justify-center rounded-2xl border-2 border-beige-dark/40 bg-warm-white text-xl font-bold text-dark-brown shadow-soft disabled:opacity-50"
                >
                  {tb.number}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
        </>
      )}
    </section>
  );
}

function TabButton({ tab, active, badge, onSelect, children }: { tab: StaffTab; active: boolean; badge: number; onSelect: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      aria-controls={`staff-panel-${tab}`}
      id={`staff-tab-${tab}`}
      onClick={onSelect}
      data-staff-tab={tab}
      className={cn(
        "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1.5 text-[11px] font-semibold transition-colors md:flex-none md:py-3 md:text-xs",
        active ? "text-turquoise dark:text-teal-200 md:bg-turquoise md:text-warm-white dark:md:text-warm-white" : "text-coffee/70 hover:text-dark-brown"
      )}
    >
      {children}
      {badge > 0 && (
        <span className="absolute start-1/2 top-0.5 ms-2 min-w-5 rounded-full bg-orange-700 px-1 text-center text-[11px] font-bold leading-5 text-white md:top-1.5" data-tab-badge>
          {badge}
        </span>
      )}
    </button>
  );
}

/**
 * The staff screen for a device that joined with the staff QR (store iPad, a waiter's phone): one
 * screen, four tabs — tables, today's orders, new order, club card. One sound for all tabs; every tab keeps
 * checking in the background so new work still beeps. iPad / desktop: tabs in a side rail; phone: a
 * bottom bar.
 */
export function StaffApp({
  device,
  onDeviceChange,
  onSignedOut,
}: {
  device: DeviceOwnerState;
  onDeviceChange: (next: DeviceOwnerState) => void;
  onSignedOut: () => void;
}) {
  const t = useT();
  const deviceName = device.name;
  // "Whose phone is this?": asked once (until answered); also opened from the device name.
  const [ownerOpen, setOwnerOpen] = useState(!device.ownerSet);
  const alerts = useWorkAlerts();
  const sentHere = useRef<Set<string>>(new Set());
  const [tab, setTab] = useState<StaffTab>("tables");
  const [newCount, setNewCount] = useState(0);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STAFF_TAB_KEY);
      if (saved && TAB_IDS.has(saved)) setTab(saved as StaffTab);
    } catch {
      // not kept on this device
    }
  }, []);
  const select = useCallback((next: StaffTab) => {
    setTab(next);
    try {
      window.localStorage.setItem(STAFF_TAB_KEY, next);
    } catch {
      // kept for this visit only
    }
  }, []);

  const onSent = useCallback((orderNumber: string) => {
    sentHere.current.add(orderNumber);
  }, []);

  return (
    // Printing problems: checked every minute, sounded with the screen's one sound.
    <StaffPrintAlertsProvider notify={alerts.notify}>
    {/* The rail comes first: on the reading-start side (right in Hebrew / Arabic, left in English). */}
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col md:flex-row md:gap-5" data-staff-app>
      <nav
        aria-label={t("staffApp.tabs")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-beige-dark/30 bg-warm-white px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 md:sticky md:top-4 md:inset-auto md:z-auto md:h-fit md:w-28 md:shrink-0 md:rounded-3xl md:border md:p-2 md:shadow-soft"
      >
        <div role="tablist" aria-orientation="horizontal" className="flex gap-1 md:flex-col md:gap-2">
          {TABS.map(({ id, icon: Icon }) => (
            <TabButton key={id} tab={id} active={tab === id} badge={id === "orders" ? newCount : 0} onSelect={() => select(id)}>
              <Icon className="h-6 w-6" strokeWidth={tab === id ? 2.2 : 1.8} aria-hidden />
              {t(`staffApp.tab.${id}`)}
            </TabButton>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setOwnerOpen(true)}
          title={t("staff.owner.change")}
          aria-label={`${deviceName} · ${t("staff.owner.change")}`}
          className="mt-2 hidden w-full items-center justify-center gap-1 rounded-lg text-center text-[11px] text-coffee/60 hover:bg-beige/40 md:flex"
          data-device-name
        >
          <Tablet className="h-3.5 w-3.5" />
          {deviceName}
        </button>
      </nav>

      <div className="min-w-0 flex-1 pb-28 md:pb-6">
        <button
          type="button"
          onClick={() => setOwnerOpen(true)}
          aria-label={`${deviceName} · ${t("staff.owner.change")}`}
          className="mb-2 flex items-center gap-1 rounded-lg text-xs text-coffee/60 hover:text-turquoise md:hidden"
          data-device-name
        >
          <Tablet className="h-3.5 w-3.5" />
          {deviceName}
        </button>
        <DeviceOwnerDialog
          open={ownerOpen}
          current={device}
          onClose={() => setOwnerOpen(false)}
          onSaved={(next) => {
            onDeviceChange(next);
            setOwnerOpen(false);
          }}
        />
        {/* Printing does not work: above every tab, until it works again. */}
        <PrintAlertStrip className="mb-3" />
        {!alerts.soundReady && <SoundButton onEnable={alerts.enableSound} />}
        {/* Every tab stays mounted (hidden when not shown): each keeps checking and alerting. */}
        <div role="tabpanel" id="staff-panel-tables" aria-labelledby="staff-tab-tables" hidden={tab !== "tables"}>
          <WaiterTables onSignedOut={onSignedOut} alerts={alerts} sentHere={sentHere} />
        </div>
        <div role="tabpanel" id="staff-panel-orders" aria-labelledby="staff-tab-orders" hidden={tab !== "orders"}>
          <TodayOrders onSignedOut={onSignedOut} alerts={alerts} sentHere={sentHere} onNewCount={setNewCount} />
        </div>
        <div role="tabpanel" id="staff-panel-new" aria-labelledby="staff-tab-new" hidden={tab !== "new"}>
          {tab === "new" ? <NewOrderTab onSignedOut={onSignedOut} onSent={onSent} /> : null}
        </div>
        <div role="tabpanel" id="staff-panel-scan" aria-labelledby="staff-tab-scan" hidden={tab !== "scan"}>
          {/* The camera only while this tab is open. */}
          {tab === "scan" ? <ClubScanAdmin transport={STAFF_SCAN_TRANSPORT} embedded /> : null}
        </div>
      </div>
    </div>
    </StaffPrintAlertsProvider>
  );
}
