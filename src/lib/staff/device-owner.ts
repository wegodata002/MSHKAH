/**
 * "Whose phone is this?" — after a phone joins with the waiters' QR it asks once for the worker's
 * name (or "shared cafe device"). The device then carries that name: actions are recorded under it,
 * and the admin can disconnect every device of that worker at once. Browser-safe (no server code).
 */

export const OWNER_NAME_MAX = 40;

/** Trimmed, single spaces, 1–40 characters, no control characters; otherwise null. */
export function cleanOwnerName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().replace(/\s+/g, " ");
  return name.length >= 1 && name.length <= OWNER_NAME_MAX ? name : null;
}

/** The same worker: names compared without case and extra spaces. */
export function ownerKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function sameOwner(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return ownerKey(a) === ownerKey(b);
}

/**
 * The device's name for this worker: the name itself, or "<name> 2", "<name> 3"… when another
 * connected device already carries it (a worker with a phone and a tablet).
 */
export function deviceNameForOwner(owner: string, otherDeviceNames: readonly string[]): string {
  const used = new Set(otherDeviceNames.map(ownerKey));
  if (!used.has(ownerKey(owner))) return owner;
  let n = 2;
  while (used.has(ownerKey(`${owner} ${n}`))) n += 1;
  return `${owner} ${n}`;
}

/** Distinct worker names, sorted (suggestions on the phone, groups on the admin page). */
export function distinctOwners(names: readonly (string | null | undefined)[]): string[] {
  const byKey = new Map<string, string>();
  for (const name of names) {
    if (!name) continue;
    const key = ownerKey(name);
    if (!byKey.has(key)) byKey.set(key, name.trim());
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, "he"));
}
