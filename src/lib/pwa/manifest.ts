import type { MetadataRoute } from "next";
import { PWA_APPS, type PwaAppKind } from "@/lib/pwa/config";

/** The web app manifest of one of the three installable apps (store, admin, staff screen). */
export function buildPwaManifest(kind: PwaAppKind): MetadataRoute.Manifest {
  const app = PWA_APPS[kind];
  return {
    id: app.id,
    name: app.name,
    short_name: app.shortName,
    description: app.description,
    start_url: app.startUrl,
    scope: app.scope,
    display: "standalone",
    orientation: "any",
    background_color: app.backgroundColor,
    theme_color: app.themeColor,
    // The store opens in the visitor's language (Arabic by default); the admin and staff in Hebrew.
    lang: kind === "customer" ? "ar" : "he",
    dir: "rtl",
    icons: [
      { src: app.icons.icon192, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: app.icons.icon512, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: app.icons.maskable512, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
