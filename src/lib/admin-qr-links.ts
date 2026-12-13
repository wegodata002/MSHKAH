import { getPublicStoreOrigin } from "@/lib/domains/host-routing";

export type AdminQrLinkId = "menu" | "club" | "app" | "couriers";

export type AdminQrLink = {
  id: AdminQrLinkId;
  nameKey: string;
  url: string;
  filename: string;
};

function normalizePublicUrl(raw: string, fallback: string): string {
  const value = raw.trim();
  if (!value) return fallback.replace(/\/+$/, "");
  try {
    const parsed = new URL(value.includes("://") ? value : `https://${value}`);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return fallback.replace(/\/+$/, "");
    }
    const path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
    return `${parsed.protocol}//${parsed.host}${path}`;
  } catch {
    return fallback.replace(/\/+$/, "");
  }
}

function readQrLink(envName: string, fallback: string): string {
  return normalizePublicUrl(process.env[envName] ?? "", fallback);
}

/** The store address used in every QR (NEXT_PUBLIC_QR_LINK_2, or the public store origin). */
export function qrStoreOrigin(): string {
  return readQrLink("NEXT_PUBLIC_QR_LINK_2", getPublicStoreOrigin());
}

/**
 * Single source for Admin QR cards: "Menu", "Join the club", "Download the app", and the couriers' sign-in QR. The
 * waiters' QR carries a secret and is drawn by its own admin-only card (waiter-qr-card.tsx). Override the store link with
 * NEXT_PUBLIC_QR_LINK_2 (menu = /catalog, club = /club). The old "Order" card (store home page) was
 * dropped: it opened the same menu; printed copies keep working since the home page stays.
 */
export function getAdminQrLinks(): AdminQrLink[] {
  const store = qrStoreOrigin();
  return [
    {
      id: "menu",
      nameKey: "admin.qr.menuPageName",
      // The storefront's one-page menu (all categories, category bar follows the scroll) — not the
      // view-only menu.mishkatcafe.dev. NEXT_PUBLIC_QR_LINK_1 is no longer read, so an old value
      // pointing at the menu domain cannot override it.
      url: `${store}/catalog`,
      filename: "mishkah-qr-menu.png",
    },
    {
      // Hang by the counter: customers scan it and join the club.
      id: "club",
      nameKey: "admin.qr.clubName",
      url: `${store}/club`,
      filename: "mishkah-qr-club.png",
    },
    {
      // "Download the app": opens the store with the install window open (iPhone steps / Install).
      id: "app",
      nameKey: "admin.qr.appName",
      url: `${store}/?install=1`,
      filename: "mishkah-qr-app.png",
    },
    {
      // Staff only: opens the personal-code keypad; nothing is shown without a valid code.
      id: "couriers",
      nameKey: "admin.qr.couriersName",
      url: `${store}/staff?for=courier`,
      filename: "mishkah-qr-couriers.png",
    },
  ];
}

/** A table's QR link: <store>/t/<tableId> (the id exactly as saved in the settings, e.g. inside-4). */
export function tableQrUrl(tableId: string): string {
  return `${qrStoreOrigin()}/t/${encodeURIComponent(tableId)}`;
}

export const ADMIN_QR_PREVIEW_PX = 360;
export const ADMIN_QR_DOWNLOAD_PX = 2048;
export const ADMIN_QR_COLORS = { dark: "#1A1410", light: "#FFFFFF" } as const;
