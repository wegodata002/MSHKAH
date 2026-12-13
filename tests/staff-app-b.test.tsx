import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@/types";

/**
 * feat/staff-app-b: payment breakdown by where the money was taken (and card at the counter no
 * longer counted as cash), the club card from a staff device (same actions as an Employee), pickup
 * orders from the staff screen, the devices list (active now, newest first, new QR with a question),
 * slower checks while the screen is hidden, and a device link on the address the admin is open at.
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED[locale][key] ?? ADMIN_TRANSLATIONS[locale][key] ?? fallback ?? key;
  return { useT: () => t, useOptionalT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});
const adminFetch = vi.fn();
vi.mock("@/lib/auth/client-admin-fetch", async (orig) => ({ ...(await orig<object>()), clientAdminFetch: (...args: unknown[]) => adminFetch(...args) }));
vi.mock("@/lib/admin-qr-image", () => ({ createQrPngDataUrl: async (url: string) => `data:image/png;base64,${btoa(url).slice(0, 12)}` }));
vi.mock("@/features/admin/components/admin-card", () => ({
  AdminCard: ({ title, children }: { title?: string; children: React.ReactNode }) => (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  ),
}));

const dashboard = await import("@/lib/orders/dashboard");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const he = (key: string) => UI_TRANSLATIONS_SEED.he[key] ?? ADMIN_TRANSLATIONS.he[key]!;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  locale = "he";
});

describe("payment breakdown: where the money was taken", () => {
  const NOW = new Date("2026-12-01T12:00:00Z");
  const paid = (id: string, total: number, extra: Partial<Order> = {}) =>
    ({ id, orderNumber: id, total, status: "delivered", paymentStatus: "paid", paidAt: "2026-12-01T10:00:00Z", createdAt: "2026-12-01T09:00:00Z", paymentMethod: "cash", ...extra }) as unknown as Order;

  it("each paidVia has its own line; a card order on the site is 'card on the site'", () => {
    expect(dashboard.paymentBucket(paid("a", 1, { paidVia: "cash_counter" }))).toBe("counterCash");
    expect(dashboard.paymentBucket(paid("a", 1, { paidVia: "counter_card" }))).toBe("counterCard");
    expect(dashboard.paymentBucket(paid("a", 1, { paidVia: "waiter_cash" }))).toBe("waiterCash");
    expect(dashboard.paymentBucket(paid("a", 1, { paidVia: "waiter_card" }))).toBe("waiterCard");
    expect(dashboard.paymentBucket(paid("a", 1, { paidVia: "courier_cash" }))).toBe("courierCash");
    expect(dashboard.paymentBucket(paid("a", 1, { paidVia: "courier_card" }))).toBe("courierCard");
    expect(dashboard.paymentBucket(paid("a", 1, { paymentProvider: "HYP", paymentMethod: "card" }))).toBe("online");
    expect(dashboard.paymentBucket(paid("a", 1))).toBe("counterCash"); // older paid cash order
  });

  it("the lines add up to the revenue; card at the counter / to a waiter / to a courier is no longer counted as cash", () => {
    const orders = [
      paid("o1", 10, { paidVia: "cash_counter" }),
      paid("o2", 20, { paidVia: "counter_card" }),
      paid("o3", 30, { paymentProvider: "HYP", paymentMethod: "card" }),
      paid("o4", 40, { paidVia: "waiter_card" }),
      paid("o5", 50, { paidVia: "courier_cash" }),
      paid("o6", 60, { paidVia: "counter_card", status: "cancelled" }),
      paid("o7", 70, { paidVia: "counter_card", isTestOrder: true }),
      paid("o8", 80, { paidVia: "cash_counter", paidAt: "2026-11-28T10:00:00Z" }),
    ];
    const stats = dashboard.computeOrderDashboard(orders, NOW, { period: "today", payments: [] });
    expect(stats.paymentBreakdown).toEqual({ counterCash: 10, counterCard: 20, online: 30, waiterCash: 0, waiterCard: 40, courierCash: 50, courierCard: 0 });
    expect(stats.todayRevenue).toBe(150);
    expect(stats.cashRevenue).toBe(60);
    expect(stats.cardRevenue).toBe(90);
    const sum = Object.values(stats.paymentBreakdown!).reduce((a, b) => a + b, 0);
    expect(sum).toBe(stats.todayRevenue);
  });

  it("payments not loaded yet: no breakdown (like the revenue)", () => {
    expect(dashboard.computeOrderDashboard([paid("o1", 10)], NOW, { payments: null }).paymentBreakdown).toBeNull();
  });

  it("the revenue box shows counter cash / counter card / card on the site always, waiters and couriers when they took money", () => {
    const admin = read("src/features/admin/orders-admin.tsx");
    expect(admin).toContain('const MAIN_BUCKETS = new Set<PaymentBucket>(["counterCash", "counterCard", "online"]);');
    expect(admin).toContain("MAIN_BUCKETS.has(bucket) || (stats.paymentBreakdown?.[bucket] ?? 0) > 0");
    expect(admin).toContain("t(`admin.orders.pay.${bucket}`)");
    expect(admin).toContain("data-payment-breakdown");
  });
});

describe("club card from a staff device", () => {
  it("the device acts as an Employee under its own name, and may undo only its own last action", async () => {
    const { deviceClubActor } = await import("@/lib/staff/admin/club-actor");
    const { canUndoCoffeeEntry } = await import("@/lib/loyalty/coffee");
    const actor = deviceClubActor({ mode: "device", device: { id: "Dev123456789", name: "אייפד בר" } });
    expect(actor).toEqual({ uid: "device:Dev123456789", name: "אייפד בר", role: "Employee" });
    const now = new Date("2026-12-01T10:05:00Z");
    const entry = { actorUid: actor.uid, createdAt: "2026-12-01T10:00:00Z", undoneAt: null };
    expect(canUndoCoffeeEntry(entry, actor, now, true)).toBe(true);
    expect(canUndoCoffeeEntry({ ...entry, actorUid: "someone-else" }, actor, now, true)).toBe(false);
  });

  it("admin and device do exactly the same through one shared function; who did it never comes from the body", () => {
    for (const path of ["src/app/api/admin/club/scan/route.ts", "src/app/api/staff/club/scan/route.ts"]) expect(read(path), path).toContain("scanMember(");
    for (const path of ["src/app/api/admin/club/coffee/route.ts", "src/app/api/staff/club/coffee/route.ts"]) expect(read(path), path).toContain("counterAction(");
    for (const path of ["src/app/api/staff/club/scan/route.ts", "src/app/api/staff/club/coffee/route.ts"]) {
      const src = read(path);
      expect(src, path).toContain("readWaiterContext(db, request)");
      expect(src, path).toContain("deviceClubActor(ctx)");
      expect(src, path).toContain("consumeRateLimit");
      expect(src, path).toContain("status: 401");
    }
    expect(read("src/app/api/admin/club/scan/route.ts")).toContain("requireStaff(request)");
    const shared = read("src/lib/loyalty/admin/counter-actions.ts");
    expect(shared).not.toMatch(/body\??\.(actor|uid|role|name)\b/);
  });

  it("counter actions: unknown action refused; the summary follows every action", async () => {
    vi.resetModules();
    vi.doMock("@/lib/loyalty/admin/coffee", () => ({
      addCoffeeCups: vi.fn(async () => ({ ok: true })),
      redeemCoffeeGift: vi.fn(async () => ({ ok: true })),
      redeemCouponAtCounter: vi.fn(async () => ({ ok: true })),
      undoCoffeeEntry: vi.fn(async () => ({ ok: false, reason: "too_late" })),
      findMemberForScan: vi.fn(async () => null),
      scanSummary: vi.fn(async () => ({ member: { id: "m1" } })),
    }));
    const { counterAction, scanMember } = await import("@/lib/loyalty/admin/counter-actions");
    const coffee = await import("@/lib/loyalty/admin/coffee");
    const db = {} as import("firebase-admin/firestore").Firestore;
    const actor = { uid: "device:D1", name: "אייפד בר", role: "Employee" };
    expect(await counterAction(db, { memberId: "m1", action: "delete" }, actor)).toEqual({ status: 400, body: { ok: false, reason: "bad_request" } });
    expect(await counterAction(db, { memberId: "m1", action: "add", count: 2, requestId: "r1" }, actor)).toEqual({ status: 200, body: { ok: true, summary: { member: { id: "m1" } } } });
    expect(vi.mocked(coffee.addCoffeeCups).mock.calls[0]![1]).toMatchObject({ memberId: "m1", count: 2, requestId: "r1", actor });
    expect((await counterAction(db, { memberId: "m1", action: "undo", entryId: "e1" }, actor)).status).toBe(409);
    expect(await scanMember(db, { memberNumber: "M-1" }, actor)).toEqual({ status: 404, body: { ok: false, reason: "not_found" } });
    vi.doUnmock("@/lib/loyalty/admin/coffee");
    vi.resetModules();
  });

  it("the scan tab uses the device's routes and has no admin header", () => {
    const app = read("src/features/staff/staff-app.tsx");
    expect(app).toContain('scanPath: "/api/staff/club/scan", coffeePath: "/api/staff/club/coffee"');
    expect(app).toContain('{tab === "scan" ? <ClubScanAdmin transport={STAFF_SCAN_TRANSPORT} embedded /> : null}');
    const scan = read("src/features/admin/club-scan/club-scan-admin.tsx");
    expect(scan).toContain("transport.post<{ summary: ScanSummary }>(transport.scanPath, input)");
    expect(scan).toContain('scanPath: "/api/admin/club/scan"');
  });
});

describe("pickup order from the staff screen", { timeout: 20_000 }, () => {
  it("the server takes a pickup order (paid at the counter, as soon as possible); a table order still needs its table", async () => {
    const { handleWaiterOrder } = await import("@/lib/waiter/new-order");
    const { DEFAULT_FULFILLMENT, normalizeFulfillmentSettings } = await import("@/lib/fulfillment/settings");
    const { DEFAULT_OPENING_HOURS } = await import("@/lib/settings/opening-hours");
    const { localToDate } = await import("@/lib/fulfillment/availability");
    const saved: { orderType: string; paymentMethod?: string; tableId?: string; createdBy?: string; customerPhone?: string }[] = [];
    const deps = (now: Date, pickupOn = true) => ({
      now: () => now,
      rateLimit: async () => true,
      loadProducts: async (ids: string[]) => new Map(ids.map((id) => [id, { price: 16, nameHe: "לאטה", nameEn: "Latte", available: true }])),
      loadContext: async () => ({ fulfillment: normalizeFulfillmentSettings({ ...DEFAULT_FULFILLMENT, pickup: { ...DEFAULT_FULFILLMENT.pickup, enabled: pickupOn } }), openingHours: DEFAULT_OPENING_HOURS }),
      loadModifierConfigs: async () => new Map(),
      saveOrder: async (draft: (typeof saved)[number]) => {
        saved.push(draft);
        return "NewOrder00001";
      },
      afterSave: async () => undefined,
    });
    const noon = localToDate({ year: 2026, month: 11, day: 24 }, 12 * 60);
    const items = [{ productId: "latte", quantity: 1 }];
    const ok = await handleWaiterOrder({ type: "pickup", customerName: "ראמי", items }, "אייפד בר", deps(noon) as never);
    expect(ok.status).toBe(200);
    expect(saved[0]).toMatchObject({ orderType: "pickup", createdBy: "אייפד בר" });
    expect(saved[0]!.tableId).toBeUndefined();
    expect((await handleWaiterOrder({ type: "pickup", customerName: "ראמי", phone: "12", items }, "x", deps(noon) as never)).body).toMatchObject({ code: "INVALID_PHONE" });
    expect((await handleWaiterOrder({ customerName: "ראמי", items }, "x", deps(noon) as never)).body).toMatchObject({ code: "INVALID" });
    expect((await handleWaiterOrder({ type: "delivery", customerName: "ראמי", items }, "x", deps(noon) as never)).body).toMatchObject({ code: "INVALID" });
    // Pickup switched off in the settings: refused (same check as the site).
    expect((await handleWaiterOrder({ type: "pickup", customerName: "ראמי", items }, "x", deps(noon, false) as never)).body).toMatchObject({ ok: false, code: "PICKUP_CLOSED" });
    // The site still needs a phone for pickup.
    const { createOrderRequestSchema } = await import("@/lib/orders/server-order");
    expect(createOrderRequestSchema.safeParse({ items, customer: { name: "x" }, payment: "counter", fulfillment: { type: "pickup" } }).success).toBe(false);
    expect(read("src/lib/orders/create-order-handler.ts")).not.toContain("staffOrderRequestSchema");
  });

  it("the form sends a pickup order when there is no table, and names it", () => {
    const form = read("src/features/staff/waiter-new-order.tsx");
    expect(form).toContain('...(table ? { tableId: table.id } : { type: "pickup" }),');
    expect(form).toContain('table ? tableDisplayName(table, locale) : t("staffApp.pickupOrder")');
    expect(form).toContain('case "PICKUP_CLOSED":');
  });

  it("the new-order tab: 'At a table' or 'Pickup at the counter' (no delivery)", async () => {
    vi.resetModules();
    vi.doMock("@/features/staff/waiter-new-order", () => ({
      WaiterNewOrder: ({ table }: { table: { id: string } | null }) => <div data-form-for={table ? table.id : "pickup"} />,
    }));
    vi.doMock("@/features/staff/waiter-tables", () => ({ WaiterTables: () => <div data-tables />, PaySheet: () => null }));
    vi.doMock("@/features/staff/today-orders", () => ({ TodayOrders: () => <div data-orders /> }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, tables: [{ id: "inside-4", area: "inside", number: 4 }], dineInEnabled: true }) }) as Response)
    );
    window.localStorage.setItem("mishkat-staff-tab", "new");
    const { StaffApp } = await import("@/features/staff/staff-app");
    const { container } = render(<StaffApp device={{ name: "אייפד בר", ownerName: null, ownerSet: true }} onDeviceChange={vi.fn()} onSignedOut={vi.fn()} />);
    await waitFor(() => expect(container.querySelector('[data-order-kind="pickup"]')).not.toBeNull());
    expect(container.querySelectorAll("[data-order-kind]")).toHaveLength(2);
    expect(container.querySelector('[data-staff-tab="scan"]')).not.toBeNull();
    fireEvent.click(container.querySelector('[data-order-kind="pickup"]')!);
    fireEvent.click(container.querySelector("[data-pickup-begin]")!);
    expect(container.querySelector('[data-form-for="pickup"]')).not.toBeNull();
    window.localStorage.removeItem("mishkat-staff-tab");
    vi.doUnmock("@/features/staff/waiter-new-order");
    vi.doUnmock("@/features/staff/waiter-tables");
    vi.doUnmock("@/features/staff/today-orders");
    vi.resetModules();
  });
});

describe("checks every 10 s while seen, every 60 s while hidden", () => {
  let visibility: DocumentVisibilityState = "visible";
  beforeEach(() => {
    visibility = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  });

  it("the wait", async () => {
    const { staffPollDelay } = await import("@/features/staff/use-work-alerts");
    expect(staffPollDelay("visible")).toBe(10_000);
    expect(staffPollDelay("hidden")).toBe(60_000);
  });

  it("10 s while seen; 60 s once hidden; at once when seen again", async () => {
    vi.useFakeTimers();
    const { useStaffPolling } = await import("@/features/staff/use-work-alerts");
    const load = vi.fn(async () => undefined);
    renderHook(() => useStaffPolling(load));
    await act(async () => undefined);
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(load).toHaveBeenCalledTimes(2);
    visibility = "hidden";
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(load).toHaveBeenCalledTimes(3);
    visibility = "visible";
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(load).toHaveBeenCalledTimes(4);
  });
});

describe("admin: devices list and the device link for this address", { timeout: 20_000 }, () => {
  it("active now = seen in the last 10 minutes; newest first", async () => {
    const { isActiveNow, sortDevicesByActivity } = await import("@/lib/staff/device-list");
    const now = Date.parse("2026-12-01T10:00:00Z");
    expect(isActiveNow("2026-12-01T09:52:00Z", now)).toBe(true);
    expect(isActiveNow("2026-12-01T09:45:00Z", now)).toBe(false);
    expect(isActiveNow(null, now)).toBe(false);
    const sorted = sortDevicesByActivity([
      { name: "ב", lastSeenAt: null },
      { name: "א", lastSeenAt: "2026-12-01T08:00:00Z" },
      { name: "ג", lastSeenAt: "2026-12-01T09:00:00Z" },
    ]);
    expect(sorted.map((d) => d.name)).toEqual(["ג", "א", "ב"]);
  });

  it("new devices are 'מכשיר צוות N'", async () => {
    const { nextWaiterDeviceName } = await import("@/lib/staff/waiter-join");
    expect(nextWaiterDeviceName(["טלפון מלצרית 1", "מכשיר צוות 1"])).toBe("מכשיר צוות 2");
  });

  it("devices: the active badge, and 'New QR' asks first, then disconnects all", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
    const devices = [
      { id: "Device00000001", name: "טלפון מלצרית 1", active: true, source: "qr", createdAt: "2026-11-26T08:00:00.000Z", expiresAt: "2027-02-24T08:00:00.000Z", lastSeenAt: "2026-11-30T08:05:00.000Z" },
      { id: "Device00000002", name: "אייפד בר", active: true, source: "qr", createdAt: "2026-11-26T08:00:00.000Z", expiresAt: "2027-02-24T08:00:00.000Z", lastSeenAt: "2026-12-01T09:58:00.000Z" },
    ];
    adminFetch.mockReset();
    adminFetch.mockImplementation(async (_p: string, body: { action: string }) =>
      body.action === "devices" ? { ok: true, status: 200, data: { devices } } : { ok: true, status: 200, data: { qr: { disconnected: 2 } } }
    );
    const { StaffDevicesSection } = await import("@/features/admin/staff-devices-section");
    const { container } = render(<StaffDevicesSection />);
    await waitFor(() => expect(container.querySelectorAll("[data-device]")).toHaveLength(2));
    const names = [...container.querySelectorAll("[data-device]")].map((el) => el.getAttribute("data-device"));
    expect(names).toEqual(["אייפד בר", "טלפון מלצרית 1"]);
    expect(container.querySelector('[data-device="אייפד בר"] [data-device-active]')).not.toBeNull();
    expect(container.querySelector('[data-device="טלפון מלצרית 1"] [data-device-active]')).toBeNull();
    fireEvent.click(container.querySelector("[data-devices-new-qr-start]")!);
    expect(adminFetch.mock.calls.filter((c) => c[1].action === "rotate-waiter-qr")).toHaveLength(0);
    expect(screen.getByText(he("admin.devices.newQrConfirm"))).toBeTruthy();
    fireEvent.click(container.querySelector("[data-devices-new-qr-confirm]")!);
    await waitFor(() => expect(container.querySelector("[data-devices-notice]")).not.toBeNull());
    expect(adminFetch.mock.calls.filter((c) => c[1].action === "rotate-waiter-qr")).toHaveLength(1);
  });

  it("the same join link on this address; none when this already is the store", async () => {
    const { joinLinkForOrigin } = await import("@/lib/staff/join-link");
    const qr = "https://mishkatcafe.dev/staff/join?k=AAAA1111";
    expect(joinLinkForOrigin(qr, "https://mshkah-git-feat-x.vercel.app")).toBe("https://mshkah-git-feat-x.vercel.app/staff/join?k=AAAA1111");
    expect(joinLinkForOrigin(qr, "https://mishkatcafe.dev")).toBeNull();
    expect(joinLinkForOrigin("not a url", "https://x.dev")).toBeNull();
    expect(joinLinkForOrigin("https://mishkatcafe.dev/staff/join", "https://x.dev")).toBeNull();
  });

  it("the QR card shows the link for this address (jsdom is not the store), printed QR unchanged", async () => {
    adminFetch.mockReset();
    adminFetch.mockResolvedValue({ ok: true, status: 200, data: { qr: { url: "https://mishkatcafe.dev/staff/join?k=AAAA1111", version: 1, createdAt: "2026-11-26T08:00:00.000Z", disconnected: 0 } } });
    const { WaiterQrCard } = await import("@/features/admin/waiter-qr-card");
    const { container } = render(<WaiterQrCard />);
    await waitFor(() => expect(container.querySelector("[data-device-link-here]")).not.toBeNull());
    expect(container.querySelector("[data-device-link-here-url]")!.textContent).toBe(`${window.location.origin}/staff/join?k=…`);
    expect(container.querySelector("[data-device-link-here]")!.textContent).toContain(he("admin.waiterQr.hereVercel"));
  });
});

describe("texts in three languages", () => {
  it.each(["he", "ar", "en"] as const)("%s", (l) => {
    const ui = ["staffApp.tab.scan", "staffApp.orderKind", "staffApp.kind.table", "staffApp.kind.pickup", "staffApp.pickupHint", "staffApp.pickupBegin", "staffApp.pickupOrder", "staffApp.pickupClosed"];
    const admin = [
      ...dashboard.PAYMENT_BUCKETS.map((b) => `admin.orders.pay.${b}`),
      "admin.devices.activeNow",
      "admin.devices.newQr",
      "admin.devices.newQrConfirm",
      "admin.devices.newQrYes",
      "admin.waiterQr.hereTitle",
      "admin.waiterQr.hereHint",
      "admin.waiterQr.hereVercel",
    ];
    for (const key of ui) expect(UI_TRANSLATIONS_SEED[l][key], `${l} ${key}`).toBeTruthy();
    for (const key of admin) expect(ADMIN_TRANSLATIONS[l][key], `${l} ${key}`).toBeTruthy();
  });
});
