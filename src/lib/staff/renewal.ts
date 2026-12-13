/**
 * Staying signed in: couriers (personal code) and staff devices (waiters' QR) stay signed in until
 * 90 days with no use. Each day the screen is used, the sign-in is renewed to 90 days from now —
 * at most once a day (a new cookie, and for a device its end date in `staffDevices`), so a screen
 * left open and checking every 10 seconds does not write every 10 seconds.
 */
export const STAFF_STAY_SIGNED_IN_DAYS = 90;
export const STAFF_STAY_SIGNED_IN_SECONDS = STAFF_STAY_SIGNED_IN_DAYS * 24 * 60 * 60;

/** A sign-in made (or renewed) more than this long ago is renewed on its next use. */
export const STAFF_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

/** The screen asks the server again this often while open (and whenever it comes back into view). */
export const STAFF_KEEP_ALIVE_MS = 6 * 60 * 60 * 1000;

export function shouldRenewSignIn(expiresAtMs: number, ttlSeconds: number, now: number = Date.now()): boolean {
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= now) return false;
  return expiresAtMs - now < ttlSeconds * 1000 - STAFF_RENEW_AFTER_MS;
}
