import type { NextRequest } from "next/server";
import { isMenuHost, isPortalHost } from "@/lib/domains/host-routing";
import { buildPwaManifest } from "@/lib/pwa/manifest";

export const dynamic = "force-dynamic";

/**
 * /manifest.webmanifest: the store's app, or on portal. the admin's ("MISHKAT Admin", own icon).
 * A route, not app/manifest.ts: Next.js puts that file's link on every page, even where a layout
 * names another manifest, and the staff screen needs its own (/staff/manifest.webmanifest).
 * The view-only menu domain is not installable (the middleware answers 404 there).
 */
export function GET(request: NextRequest) {
  const host = request.headers.get("host");
  if (isMenuHost(host)) return new Response(null, { status: 404 });
  return new Response(JSON.stringify(buildPwaManifest(isPortalHost(host) ? "admin" : "customer")), {
    headers: {
      "content-type": "application/manifest+json; charset=utf-8",
      // Per address (store / portal.): never shared between the two by a cache.
      "cache-control": "no-cache",
      vary: "host",
    },
  });
}
