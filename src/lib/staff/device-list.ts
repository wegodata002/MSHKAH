/**
 * Admin → Staff → devices (pure): which device is in use right now, and the list order.
 * A device's "last seen" is saved at most every 5 minutes, so "active now" = seen in the last 10.
 */
export const ACTIVE_NOW_MS = 10 * 60_000;

export function isActiveNow(lastSeenAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastSeenAt) return false;
  const at = Date.parse(lastSeenAt);
  return Number.isFinite(at) && now - at <= ACTIVE_NOW_MS && at <= now + 60_000;
}

/** Most recently seen first; never seen at the end, by name. */
export function sortDevicesByActivity<T extends { name: string; lastSeenAt: string | null }>(devices: readonly T[]): T[] {
  const seen = (d: T) => (d.lastSeenAt ? Date.parse(d.lastSeenAt) || 0 : 0);
  return [...devices].sort((a, b) => seen(b) - seen(a) || a.name.localeCompare(b.name, "he"));
}
