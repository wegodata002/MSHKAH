"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/providers/locale-provider";
import { isPortalHost, isMenuHost } from "@/lib/domains/host-routing";
import { InstallDialog } from "@/components/pwa/install-dialog";
import { startInstall } from "@/components/pwa/install-app-link";
import { openInstallDialog, useInstallState } from "@/components/pwa/install-store";
import { useInstallAppKind, useInstallEnv } from "@/components/pwa/use-install-env";
import {
  INSTALL_QUERY_PARAM,
  INSTALL_STORAGE,
  readStoredNumber,
  shouldShowInstallBanner,
} from "@/lib/pwa/install";
import { PWA_APP_NAME } from "@/lib/pwa/config";

function storage(kind: "local" | "session"): Storage | null {
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/** One visit per browser session; answers the visits counted so far. */
function countVisit(): number {
  const local = storage("local");
  const session = storage("session");
  const visits = readStoredNumber(local?.getItem(INSTALL_STORAGE.visits) ?? null) ?? 0;
  if (session?.getItem(INSTALL_STORAGE.sessionCounted) === "1") return visits;
  session?.setItem(INSTALL_STORAGE.sessionCounted, "1");
  local?.setItem(INSTALL_STORAGE.visits, String(visits + 1));
  return visits + 1;
}

export function PwaManager() {
  const t = useT();
  const pathname = usePathname() ?? "/";
  const env = useInstallEnv();
  const kind = useInstallAppKind();
  const { deferred, installed } = useInstallState();
  const [updateReady, setUpdateReady] = useState(false);
  // The store's own address: the banner (store only). The install window: every address but the
  // menu screen (the admin and the staff screen have their own "Download the app" buttons).
  const [storeHost, setStoreHost] = useState(false);
  const [installHost, setInstallHost] = useState(false);
  const [visits, setVisits] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    const host = window.location.hostname;
    const onStore = !isPortalHost(host) && !isMenuHost(host);
    setStoreHost(onStore);
    setInstallHost(!isMenuHost(host));
    if (!onStore) return;
    setVisits(countVisit());
    setDismissedAt(readStoredNumber(storage("local")?.getItem(INSTALL_STORAGE.dismissedAt) ?? null));
  }, []);

  // ?install=1 (the "Download the app" QR): open the window, then drop the parameter.
  useEffect(() => {
    if (!env.ready || !installHost) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has(INSTALL_QUERY_PARAM)) return;
    url.searchParams.delete(INSTALL_QUERY_PARAM);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    openInstallDialog();
  }, [env.ready, installHost]);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") return;
    if (isPortalHost(window.location.hostname)) return;
    if (isMenuHost(window.location.hostname)) return;

    let cancelled = false;
    // A first visit gets a controller too (clients.claim): that is not an update, no reload then.
    const hadController = Boolean(navigator.serviceWorker.controller);

    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
        });
        if (cancelled) return;
        registrationRef.current = registration;

        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              setUpdateReady(true);
            }
          });
        });

        if (registration.waiting && navigator.serviceWorker.controller) {
          setUpdateReady(true);
        }
      } catch (error) {
        console.warn("[PWA] service worker registration failed", error);
      }
    };

    void register();

    const onControllerChange = () => {
      if (hadController) window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void registrationRef.current?.update();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    const waiting = registrationRef.current?.waiting;
    if (waiting) {
      waiting.postMessage({ type: "SKIP_WAITING" });
    }
    setUpdateReady(false);
  }, []);

  const dismissInstall = useCallback(() => {
    const now = Date.now();
    storage("local")?.setItem(INSTALL_STORAGE.dismissedAt, String(now));
    setDismissedAt(now);
  }, []);

  const showInstall =
    storeHost &&
    kind === "customer" &&
    env.ready &&
    shouldShowInstallBanner({
      standalone: env.standalone,
      installed: installed.customer,
      platform: env.platform,
      inAppBrowser: env.inAppBrowser,
      canPrompt: Boolean(deferred),
      visits,
      dismissedAt,
      now: Date.now(),
      pathname,
    });

  return (
    <>
      {installHost ? <InstallDialog kind={kind} /> : null}
      {updateReady || showInstall ? (
        <div data-pwa-install className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--mobile-bottom-nav-height)+env(safe-area-inset-bottom,0px)+0.75rem)] z-[95] flex justify-center px-4 print:hidden lg:bottom-6 max-lg:[body:has([data-cart-fab])_&]:bottom-[calc(var(--mobile-bottom-nav-height)+env(safe-area-inset-bottom,0px)+4.75rem)] lg:[body:has([data-cart-fab])_&]:bottom-24 [body:has([data-unsaved-bar])_&]:hidden">
          <div className="pointer-events-auto flex w-full max-w-md flex-col gap-2">
            {updateReady && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-beige-dark/25 bg-warm-white/95 px-4 py-3 shadow-elevated backdrop-blur-md">
                <p className="text-sm text-coffee/80">
                  {t("pwa.updateAvailable", "עדכון זמין — רענון מומלץ")}
                </p>
                <Button variant="turquoise" size="sm" onClick={applyUpdate}>
                  {t("pwa.refresh", "רענן")}
                </Button>
              </div>
            )}
            {showInstall && (
              <div
                className="flex items-center justify-between gap-3 rounded-2xl border border-beige-dark/25 bg-warm-white/95 px-4 py-3 shadow-elevated backdrop-blur-md"
                data-install-banner={env.platform}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-dark-brown">
                    {t("pwa.app.bannerTitle").replace("{app}", PWA_APP_NAME)}
                  </p>
                  <p className="text-xs text-coffee/60">{t("pwa.app.bannerHint")}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="turquoise" size="sm" onClick={() => startInstall(Boolean(deferred))} data-install-banner-button>
                    <Download className="h-3.5 w-3.5" />
                    {t("pwa.app.bannerButton")}
                  </Button>
                  <button
                    type="button"
                    onClick={dismissInstall}
                    aria-label={t("common.close", "Close")}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-coffee/45 hover:bg-beige/50"
                    data-install-dismiss
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
