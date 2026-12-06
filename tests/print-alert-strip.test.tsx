import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrintAlertState } from "@/lib/print-jobs/alerts";

/**
 * feat/print-alert: the red strip and the "not printed" tag on the staff screen (the admin uses the
 * same component with its own sign-in), one sound per problem, a locked "try again", and the strip
 * going away once printing works.
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED[locale][key] ?? ADMIN_TRANSLATIONS[locale][key] ?? fallback ?? key;
  return { useT: () => t, useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }) };
});
vi.mock("@/hooks/useAdminPath", () => ({ useAdminPath: () => (segment: string) => `/admin/${segment}` }));
vi.mock("@/lib/auth/auth-fetch", () => ({ useAuthFetch: () => fetch }));

const { StaffPrintAlertsProvider, PrintAlertStrip, OrderPrintTag } = await import("@/features/print-alerts/print-alerts");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const FAILED: PrintAlertState = {
  kinds: ["failed"],
  failedCount: 1,
  lateCount: 0,
  orders: [{ orderId: "order1", state: "failed", failedJobIds: ["NEW_ORDER_order1"] }],
  failureHint: "connection",
  lastError: "Printer connection timeout",
};
const QUIET: PrintAlertState = { kinds: [], failedCount: 0, lateCount: 0, orders: [], failureHint: null, lastError: null };

function json(body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
}

function renderStaff(notify = vi.fn()) {
  render(
    <StaffPrintAlertsProvider notify={notify}>
      <PrintAlertStrip />
      <OrderPrintTag orderId="order1" />
      <OrderPrintTag orderId="other" />
    </StaffPrintAlertsProvider>
  );
  return notify;
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  locale = "he";
});

describe("print alert strip (staff screen)", () => {
  it("shows the problem in plain words, the tag on the order, no printer-page link, and sounds once", async () => {
    const fetchMock = vi.fn(() => json({ ok: true, alert: FAILED }));
    vi.stubGlobal("fetch", fetchMock);
    const notify = renderStaff();
    const strip = await screen.findByRole("alert");
    expect(strip.textContent).toContain(UI_TRANSLATIONS_SEED.he["printAlert.title"]);
    expect(strip.textContent).toContain("1 הזמנות לא הודפסו.");
    expect(strip.textContent).toContain(UI_TRANSLATIONS_SEED.he["printAlert.failed.connection"]);
    expect(document.querySelector("[data-print-alert-printer-link]")).toBeNull();
    expect(document.querySelectorAll("[data-print-tag]")).toHaveLength(1);
    expect(document.querySelector("[data-print-tag]")?.getAttribute("data-print-tag")).toBe("failed");
    expect(document.querySelector("[data-print-dismiss]")).toBeNull(); // admin only
    expect(fetchMock).toHaveBeenCalledWith("/api/staff/print-alerts", { cache: "no-store" });
    expect(notify).toHaveBeenCalledTimes(1);

    // Reload with the same problem: no second sound.
    cleanup();
    const again = renderStaff();
    await screen.findByRole("alert");
    expect(again).not.toHaveBeenCalled();
  });

  it("'try again' is locked until the answer (a double tap sends once), then the strip goes away", async () => {
    let answer: (value: Response) => void = () => undefined;
    const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
      init?.method === "POST" ? new Promise<Response>((r) => (answer = r)) : json({ ok: true, alert: FAILED })
    );
    vi.stubGlobal("fetch", fetchMock);
    renderStaff();
    const button = (await screen.findByText(UI_TRANSLATIONS_SEED.he["printAlert.retry"])).closest("button")!;
    fireEvent.click(button);
    fireEvent.click(button);
    const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(posts()[0]![1]!.body as string)).toEqual({ action: "retry" });
    await waitFor(() => expect(button.disabled).toBe(true));
    await act(async () => {
      answer(new Response(JSON.stringify({ ok: true, count: 1, alert: QUIET }), { status: 200 }));
    });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByRole("status").textContent).toContain(UI_TRANSLATIONS_SEED.he["printAlert.sent"]);
    expect(document.querySelector("[data-print-tag]")).toBeNull();
  });

  it("'print again' on the order sends that order only", async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
      init?.method === "POST" ? json({ ok: true, count: 1, alert: QUIET }) : json({ ok: true, alert: FAILED })
    );
    vi.stubGlobal("fetch", fetchMock);
    renderStaff();
    const reprint = (await screen.findByText(UI_TRANSLATIONS_SEED.he["printAlert.reprint"])).closest("button")!;
    fireEvent.click(reprint);
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ action: "retry", orderId: "order1" });
  });

  it("nothing shows while printing works", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ ok: true, alert: QUIET })));
    const notify = renderStaff();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("print alert wiring and texts", () => {
  it("every text exists in Hebrew, Arabic and English", () => {
    const uiKeys = Object.keys(UI_TRANSLATIONS_SEED.he).filter((k) => k.startsWith("printAlert."));
    expect(uiKeys.length).toBeGreaterThanOrEqual(16);
    for (const loc of ["ar", "en"] as const) for (const key of uiKeys) expect(UI_TRANSLATIONS_SEED[loc][key], `${loc} ${key}`).toBeTruthy();
    for (const loc of ["he", "ar", "en"] as const)
      for (const key of ["admin.settings.printAlerts", "admin.settings.printFailureEmail", "admin.settings.printFailureEmailHint"])
        expect(ADMIN_TRANSLATIONS[loc][key], `${loc} ${key}`).toBeTruthy();
  });

  it("the strip is on every admin page and on the staff screen; the tag on both order cards", () => {
    expect(read("src/features/admin/admin-shell.tsx")).toContain("<PrintAlertStrip");
    expect(read("src/features/admin/admin-shell.tsx")).toContain("<AdminPrintAlertsProvider>");
    expect(read("src/features/staff/staff-app.tsx")).toContain("<StaffPrintAlertsProvider notify={alerts.notify}>");
    expect(read("src/features/admin/orders/order-card.tsx")).toContain("<OrderPrintTag orderId={order.id} />");
    expect(read("src/features/staff/today-orders.tsx")).toContain("<OrderPrintTag orderId={order.id}");
  });

  it("the email check runs in the existing 5-minute cron, not a new one; the switch is off by default", () => {
    expect(read("src/app/api/orders/check-overdue/route.ts")).toContain("checkPrintFailureAlert");
    const vercel = JSON.parse(read("vercel.json")) as { crons: { path: string }[] };
    expect(vercel.crons).toEqual([{ path: "/api/orders/check-overdue", schedule: "*/5 * * * *" }]);
    expect(read("src/services/settingsService.ts")).toContain("printFailureEmail: false,");
    expect(read("src/lib/email/notifications/print-failure.ts")).toContain("printFailureEmail !== true");
  });

  it("the agent code is untouched", () => {
    expect(read("src/features/print-alerts/print-alerts.tsx")).not.toContain("printer-agent");
  });
});
