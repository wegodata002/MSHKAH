import { NextRequest } from "next/server";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * fix/staff-qr-preview-box: "Device link for this address" showed on portal.mishkatcafe.dev with a
 * portal link that never opens the staff screen (portal. sends every page into the admin). Now every
 * live-store address counts as the live store; the box shows only on a Vercel Preview or this
 * computer, and its link leads to an address where the staff screen really opens.
 */

vi.mock("@/components/providers/locale-provider", async () => {
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  return { useT: () => (key: string, fallback?: string) => ADMIN_TRANSLATIONS.he[key] ?? fallback ?? key, useLocale: () => ({ locale: "he", dir: "rtl" }) };
});
const adminFetch = vi.fn();
vi.mock("@/lib/auth/client-admin-fetch", async (orig) => ({ ...(await orig<object>()), clientAdminFetch: (...args: unknown[]) => adminFetch(...args) }));
vi.mock("@/lib/admin-qr-image", () => ({ createQrPngDataUrl: async (url: string) => `data:image/png;base64,${btoa(url).slice(0, 12)}` }));
vi.mock("@/features/admin/components/admin-card", () => ({
  AdminCard: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));

const { isStaffTestHost, joinLinkForOrigin } = await import("@/lib/staff/join-link");
const QR = "https://mishkatcafe.dev/staff/join?k=AAAA1111";

afterEach(cleanup);

describe("which addresses are the live store", () => {
  it("every live-store address — no box there", () => {
    for (const origin of [
      "https://mishkatcafe.dev",
      "https://www.mishkatcafe.dev",
      "https://portal.mishkatcafe.dev",
      "https://menu.mishkatcafe.dev",
      "https://mshkah.vercel.app",
    ]) {
      expect(joinLinkForOrigin(QR, origin), origin).toBeNull();
    }
  });

  it("a Vercel Preview and this computer are test addresses — the box shows there", () => {
    expect(isStaffTestHost("mshkah-git-fix-x-wegodata002.vercel.app")).toBe(true);
    expect(isStaffTestHost("localhost")).toBe(true);
    expect(isStaffTestHost("192.168.1.20")).toBe(true);
    expect(isStaffTestHost("mshkah.vercel.app")).toBe(false);
    expect(isStaffTestHost("portal.mishkatcafe.dev")).toBe(false);
    expect(joinLinkForOrigin(QR, "https://mshkah-git-fix-x-wegodata002.vercel.app")).toBe("https://mshkah-git-fix-x-wegodata002.vercel.app/staff/join?k=AAAA1111");
    expect(joinLinkForOrigin(QR, "http://localhost:3005")).toBe("http://localhost:3005/staff/join?k=AAAA1111");
  });
});

describe("the link opens the staff screen where it points", () => {
  async function run(url: string) {
    const { middleware } = await import("@/middleware");
    const request = new NextRequest(url, { headers: { host: new URL(url).host } });
    return middleware(request);
  }
  const passesThrough = (res: Response) => !res.headers.get("location") && !res.headers.get("x-middleware-rewrite");

  it("Preview and this computer: /staff/join and the join route pass through untouched", async () => {
    for (const origin of ["https://mshkah-git-fix-x-wegodata002.vercel.app", "http://localhost:3005"]) {
      for (const path of ["/staff/join?k=AAAA1111", "/staff?for=waiter", "/api/staff/device/join", "/api/staff/orders"]) {
        expect(passesThrough(await run(`${origin}${path}`)), `${origin}${path}`).toBe(true);
      }
    }
  });

  it("the live store opens it too (the printed QR); portal. does not — why the old box's link failed", async () => {
    expect(passesThrough(await run("https://mishkatcafe.dev/staff/join?k=AAAA1111"))).toBe(true);
    const portal = await run("https://portal.mishkatcafe.dev/staff/join?k=AAAA1111");
    expect(passesThrough(portal)).toBe(false);
  });
});

describe("the QR card", () => {
  it("on a live-store address (jsdom stands in as one): no box", async () => {
    vi.resetModules();
    vi.doMock("@/lib/staff/join-link", async (orig) => {
      const real = await orig<typeof import("@/lib/staff/join-link")>();
      return { ...real, joinLinkForOrigin: (qr: string) => real.joinLinkForOrigin(qr, "https://portal.mishkatcafe.dev") };
    });
    adminFetch.mockResolvedValue({ ok: true, status: 200, data: { qr: { url: QR, version: 1, createdAt: "2026-12-01T08:00:00.000Z", disconnected: 0 } } });
    const { WaiterQrCard } = await import("@/features/admin/waiter-qr-card");
    const { container } = render(<WaiterQrCard />);
    await waitFor(() => expect(container.querySelector("[data-waiter-qr-image]")).not.toBeNull());
    expect(container.querySelector("[data-device-link-here]")).toBeNull();
    vi.doUnmock("@/lib/staff/join-link");
    vi.resetModules();
  });
});
