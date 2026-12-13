// Browser-safe (no server code): used by the admin QR card.
import { isLocalDevHost } from "@/lib/domains/host-routing";
import { PRODUCTION_SITE_URL } from "@/lib/site-url";

/** The live store's Vercel address (production, like mishkatcafe.dev) — not a Preview. */
const PRODUCTION_VERCEL_HOST = new URL(PRODUCTION_SITE_URL).hostname;

/**
 * Where the staff screen can be tested apart from the live store: this computer / the local network,
 * or a Vercel Preview (`*.vercel.app`, not the live store's own Vercel address). Every other address
 * is the live store (mishkatcafe.dev, portal., menu., www. …): there the printed QR is the one to use,
 * and portal. / menu. don't even serve the staff screen.
 */
export function isStaffTestHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (isLocalDevHost(host)) return true;
  return host.endsWith(".vercel.app") && host !== PRODUCTION_VERCEL_HOST;
}

/** The join secret's shape (24 random bytes, base64url): same as JOIN_KEY_PATTERN on the server. */
const SCANNED_KEY = /^[A-Za-z0-9_-]{32}$/;

/**
 * "Scan the staff QR" inside the staff screen (the installed app on iPhone / iPad has its own
 * sign-in, and the camera app would open Safari instead): the secret from a scanned staff join
 * link (…/staff/join?k=…), or null for any other code (a table QR, the menu, a club card…).
 */
export function joinKeyFromScan(text: string): string | null {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.pathname.replace(/\/+$/, "") !== "/staff/join") return null;
    const key = url.searchParams.get("k") ?? "";
    return SCANNED_KEY.test(key) ? key : null;
  } catch {
    return null;
  }
}

/**
 * The same join link on the address this page is open at, only on a test address (above) — the
 * printed QR always points at the live store. Null on any live-store address, when this already is
 * the QR's address, or when the link can't be read. The secret is the same on every address.
 */
export function joinLinkForOrigin(qrUrl: string, currentOrigin: string): string | null {
  try {
    const qr = new URL(qrUrl);
    const here = new URL(currentOrigin);
    if (!isStaffTestHost(here.hostname)) return null;
    if (qr.origin === here.origin || !qr.searchParams.get("k")) return null;
    return `${here.origin}/staff/join?k=${encodeURIComponent(qr.searchParams.get("k")!)}`;
  } catch {
    return null;
  }
}
