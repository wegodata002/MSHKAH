// Browser-safe (no server code): used by the admin QR card.
/**
 * The same join link on the address this page is open at (a Vercel Preview, or the computer while
 * testing) — the printed QR always points at the live store. Null when this already is the store's
 * address, or the link can't be read. The secret is the same: it works on any address of this store.
 */
export function joinLinkForOrigin(qrUrl: string, currentOrigin: string): string | null {
  try {
    const qr = new URL(qrUrl);
    const here = new URL(currentOrigin);
    if (qr.origin === here.origin || !qr.searchParams.get("k")) return null;
    return `${here.origin}/staff/join?k=${encodeURIComponent(qr.searchParams.get("k")!)}`;
  } catch {
    return null;
  }
}
