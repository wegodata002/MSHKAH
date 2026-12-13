import type { Metadata } from "next";
import { MAIN_MANIFEST_PATH, PWA_APPS, PWA_ICONS, STAFF_MANIFEST_PATH, type PwaAppKind } from "@/lib/pwa/config";

/**
 * Page metadata for one installable app: the name and icon an iPhone / iPad uses for "Add to Home
 * Screen" (it reads these tags, not the manifest), the tab icons, and for the staff screen its own
 * manifest. The root layout uses "customer"; the admin and /staff layouts override it.
 */
export function pwaAppMetadata(kind: PwaAppKind): Metadata {
  const app = PWA_APPS[kind];
  return {
    applicationName: app.name,
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: app.name,
    },
    icons: {
      icon: [
        { url: PWA_ICONS.favicon, sizes: "48x48" },
        { url: app.icons.icon192, sizes: "192x192", type: "image/png" },
        { url: app.icons.icon512, sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: app.icons.appleTouch, sizes: "180x180", type: "image/png" }],
    },
    // The store and the admin share /manifest.webmanifest (it answers by address: portal. = admin).
    manifest: kind === "staff" ? STAFF_MANIFEST_PATH : MAIN_MANIFEST_PATH,
  };
}
