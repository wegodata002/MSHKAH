/**
 * "📍 My location": the browser's own location (free, no address lookup) as a Waze link for the
 * courier. The link is of the kind parseLocationLink accepts (waze.com), so it goes through the same
 * check as a pasted one on the browser and on the server.
 */
export type MyLocationResult =
  | { ok: true; url: string }
  | { ok: false; reason: "denied" | "unavailable" | "unsupported" };

/** 6 decimals ≈ 10 cm — plenty for a doorstep, and a short link. */
export function wazeLinkFromCoords(latitude: number, longitude: number): string | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return `https://waze.com/ul?ll=${latitude.toFixed(6)},${longitude.toFixed(6)}&navigate=yes`;
}

/** Asks the browser once (it shows its own permission prompt). Never throws. */
export function requestMyLocation(
  geo: Geolocation | undefined = typeof navigator !== "undefined" ? navigator.geolocation : undefined
): Promise<MyLocationResult> {
  if (!geo) return Promise.resolve({ ok: false, reason: "unsupported" });
  return new Promise((resolve) => {
    try {
      geo.getCurrentPosition(
        (position) => {
          const url = wazeLinkFromCoords(position.coords.latitude, position.coords.longitude);
          resolve(url ? { ok: true, url } : { ok: false, reason: "unavailable" });
        },
        // 1 = PERMISSION_DENIED; position unavailable / timeout are the same for the customer.
        (error) => resolve({ ok: false, reason: error?.code === 1 ? "denied" : "unavailable" }),
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }
      );
    } catch {
      resolve({ ok: false, reason: "unsupported" });
    }
  });
}
