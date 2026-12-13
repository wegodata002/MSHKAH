/** PWA constants — installable app shell only; no business logic. */

/** The name under the icon after installing (the logo's name; one text for every language). */
export const PWA_APP_NAME = "MISHKAT CAFE";

export const PWA_SHORT_NAME = "MISHKAT CAFE";

/** The installed app has one name (the logo's); its description is in the three languages. */
export const PWA_DESCRIPTION =
  "משקאת — תפריט, הזמנות ואיסוף · مشكاة — قائمة، طلبات واستلام · MISHKAT CAFE — menu, orders and pickup";

/** Customer menu home — same as storefront catalog */
export const PWA_START_URL = "/";

export const PWA_SCOPE = "/";

/**
 * The app's identity. Never change it: a manifest without `id` uses the start address ("/"), so
 * keeping "/" makes phones that installed the site before this id existed update the same app.
 */
export const PWA_ID = "/";

export const PWA_THEME_COLOR = "#F8F3ED";

export const PWA_BACKGROUND_COLOR = "#F8F3ED";

/** Bump when service worker caching strategy changes */
export const PWA_SW_VERSION = "mshkah-pwa-4";

/**
 * Icons: the calligraphy alone (the full logo's small text is unreadable on a home screen).
 * New file names, so no browser or service-worker cache keeps showing the old icon. The old files
 * (/icon-192.png …) stay for apps installed before this change.
 */
export const PWA_ICONS = {
  favicon: "/favicon.ico",
  icon192: "/icons/app-192.png",
  icon512: "/icons/app-512.png",
  maskable512: "/icons/app-maskable-512.png",
  appleTouch: "/icons/app-apple-180.png",
} as const;

export type PwaAppKind = "customer" | "admin" | "staff";

export type PwaAppSpec = {
  name: string;
  shortName: string;
  description: string;
  id: string;
  startUrl: string;
  scope: string;
  themeColor: string;
  backgroundColor: string;
  icons: { icon192: string; icon512: string; maskable512: string; appleTouch: string };
};

/** The three installable apps: the store, the admin (portal.) and the staff screen (/staff). */
export const PWA_APPS: Record<PwaAppKind, PwaAppSpec> = {
  customer: {
    name: PWA_APP_NAME,
    shortName: PWA_SHORT_NAME,
    description: PWA_DESCRIPTION,
    id: PWA_ID,
    startUrl: PWA_START_URL,
    scope: PWA_SCOPE,
    themeColor: PWA_THEME_COLOR,
    backgroundColor: PWA_BACKGROUND_COLOR,
    icons: {
      icon192: PWA_ICONS.icon192,
      icon512: PWA_ICONS.icon512,
      maskable512: PWA_ICONS.maskable512,
      appleTouch: PWA_ICONS.appleTouch,
    },
  },
  // On portal.mishkatcafe.dev (its own origin, so its own app next to the store's).
  admin: {
    name: "MISHKAT Admin",
    shortName: "MISHKAT Admin",
    description: "MISHKAT CAFE — admin",
    id: "/",
    startUrl: "/",
    scope: "/",
    themeColor: "#2E1D15",
    backgroundColor: "#2E1D15",
    icons: {
      icon192: "/icons/admin-192.png",
      icon512: "/icons/admin-512.png",
      maskable512: "/icons/admin-maskable-512.png",
      appleTouch: "/icons/admin-apple-180.png",
    },
  },
  // On the store's own address, under /staff: its own id and scope, so it installs as a separate app.
  staff: {
    name: "MISHKAT Staff",
    shortName: "MISHKAT Staff",
    description: "MISHKAT CAFE — staff",
    id: "/staff",
    startUrl: "/staff",
    scope: "/staff",
    themeColor: "#0B6E70",
    backgroundColor: "#0B6E70",
    icons: {
      icon192: "/icons/staff-192.png",
      icon512: "/icons/staff-512.png",
      maskable512: "/icons/staff-maskable-512.png",
      appleTouch: "/icons/staff-apple-180.png",
    },
  },
};

export const MAIN_MANIFEST_PATH = "/manifest.webmanifest";

export const STAFF_MANIFEST_PATH = "/staff/manifest.webmanifest";
