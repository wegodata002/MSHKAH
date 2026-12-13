import { isPortalHost } from "@/lib/domains/host-routing";
import type { PwaAppKind } from "@/lib/pwa/config";

/**
 * "Download the app" decisions — plain functions (no React), so they can be tested.
 *
 * Android and computers (Chrome / Edge): the browser offers its own install window
 * (beforeinstallprompt); the button opens it. iPhone / iPad: there is no install window, so the
 * button opens three steps (Share → Add to Home Screen → Add). Inside WhatsApp / Instagram /
 * Facebook there is no "Add to Home Screen" at all: the steps say to open the site in the browser.
 */

export type InstallPlatform = "ios" | "android" | "desktop";

/**
 * Which app this page installs: the admin (portal. or /admin), the staff screen (/staff: couriers,
 * waiters, the cafe tablet), otherwise the store. Each has its own name, icon and manifest.
 */
export function installAppKind(input: { hostname: string; pathname: string }): PwaAppKind {
  if (isPortalHost(input.hostname) || input.pathname === "/admin" || input.pathname.startsWith("/admin/")) return "admin";
  if (input.pathname === "/staff" || input.pathname.startsWith("/staff/")) return "staff";
  return "customer";
}

/** What the install window shows. */
export type InstallMode = "prompt" | "ios" | "in-app" | "manual" | "installed";

export const INSTALL_STORAGE = {
  /** When ✕ was pressed on the banner (ms); the banner comes back after 30 days. */
  dismissedAt: "mishkat-install-dismissed-at",
  /** Visits counted (one per browser session). */
  visits: "mishkat-install-visits",
  /** sessionStorage: this session was already counted. */
  sessionCounted: "mishkat-install-session",
  /** The browser said the app was installed (Android / computer; iPhone never tells). */
  installed: "mishkat-app-installed",
} as const;

/** "Installed" is kept per app (the store's key stays as it was). */
export function installedStorageKey(kind: PwaAppKind): string {
  return kind === "customer" ? INSTALL_STORAGE.installed : `${INSTALL_STORAGE.installed}-${kind}`;
}

export const INSTALL_BANNER_MIN_VISITS = 2;
export const INSTALL_BANNER_SNOOZE_DAYS = 30;

/** Opening the site with ?install=1 (the "Download the app" QR) opens the install window. */
export const INSTALL_QUERY_PARAM = "install";

/** Pages where the banner never shows (paying, staff tools, the admin, the menu screen). */
const BANNER_HIDDEN_PREFIXES = ["/checkout", "/payment", "/admin", "/staff", "/menu-display", "/offline", "/pdf-smoke"];

export function detectPlatform(input: { userAgent: string; platform?: string; maxTouchPoints?: number }): InstallPlatform {
  const ua = input.userAgent || "";
  if (/iPad|iPhone|iPod/i.test(ua)) return "ios";
  // iPadOS 13+ says "Macintosh"; a Mac has no touch screen.
  if (/Macintosh/i.test(ua) && (input.maxTouchPoints ?? 0) > 1) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

/** Browsers built into apps (no install, no "Add to Home Screen"). */
export function isInAppBrowser(userAgent: string): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|Snapchat|TikTok|musical_ly|Twitter|LinkedInApp|GSA\//i.test(userAgent || "");
}

/** Opened from the installed app (home screen / desktop app window), not in a browser tab. */
export function isStandaloneDisplay(input: { displayModeStandalone: boolean; navigatorStandalone?: boolean }): boolean {
  return input.displayModeStandalone || input.navigatorStandalone === true;
}

export function installMode(input: {
  platform: InstallPlatform;
  inAppBrowser: boolean;
  canPrompt: boolean;
  standalone: boolean;
}): InstallMode {
  if (input.standalone) return "installed";
  if (input.inAppBrowser) return "in-app";
  if (input.canPrompt) return "prompt";
  if (input.platform === "ios") return "ios";
  return "manual";
}

/**
 * The "Download the app" link in the menu and the footer: hidden inside the app, and on Android /
 * computers once the browser said it was installed. On iPhone it stays (the site cannot know).
 */
export function showInstallLink(input: { standalone: boolean; installed: boolean; platform: InstallPlatform }): boolean {
  if (input.standalone) return false;
  if (input.installed && input.platform !== "ios") return false;
  return true;
}

export function isBannerHiddenPath(pathname: string): boolean {
  return BANNER_HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * The small banner: from the second visit, never inside the app, not for 30 days after ✕, not on
 * paying / staff / admin pages. Android / computer: only when the browser can install now (so not
 * when it is already installed). iPhone: always (it cannot know), unless closed.
 */
export function shouldShowInstallBanner(input: {
  standalone: boolean;
  installed: boolean;
  platform: InstallPlatform;
  inAppBrowser: boolean;
  canPrompt: boolean;
  visits: number;
  dismissedAt: number | null;
  now: number;
  pathname: string;
}): boolean {
  if (input.standalone || input.inAppBrowser) return false;
  if (isBannerHiddenPath(input.pathname)) return false;
  if (input.visits < INSTALL_BANNER_MIN_VISITS) return false;
  if (input.dismissedAt !== null && input.now - input.dismissedAt < INSTALL_BANNER_SNOOZE_DAYS * 86_400_000) return false;
  if (input.platform === "ios") return true;
  return input.canPrompt && !input.installed;
}

/** A stored number, or null when missing / not a number. */
export function readStoredNumber(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
