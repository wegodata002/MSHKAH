"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { detectPlatform, installAppKind, isInAppBrowser, isStandaloneDisplay, type InstallPlatform } from "@/lib/pwa/install";
import type { PwaAppKind } from "@/lib/pwa/config";

export type InstallEnv = {
  /** False until read in the browser (nothing install-related shows before that). */
  ready: boolean;
  platform: InstallPlatform;
  inAppBrowser: boolean;
  standalone: boolean;
};

const SERVER_ENV: InstallEnv = { ready: false, platform: "desktop", inAppBrowser: false, standalone: false };

/** Which app this page installs (store / admin / staff), read in the browser. */
export function useInstallAppKind(): PwaAppKind {
  const pathname = usePathname() ?? "/";
  const [hostname, setHostname] = useState("");
  useEffect(() => setHostname(window.location.hostname), []);
  return installAppKind({ hostname, pathname });
}

/** Which device / browser, and whether the page runs inside the installed app. */
export function useInstallEnv(): InstallEnv {
  const [env, setEnv] = useState<InstallEnv>(SERVER_ENV);
  useEffect(() => {
    const read = () => {
      const ua = navigator.userAgent;
      setEnv({
        ready: true,
        platform: detectPlatform({ userAgent: ua, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints }),
        inAppBrowser: isInAppBrowser(ua),
        standalone: isStandaloneDisplay({
          displayModeStandalone: window.matchMedia?.("(display-mode: standalone)").matches ?? false,
          navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone,
        }),
      });
    };
    read();
    const media = window.matchMedia?.("(display-mode: standalone)");
    media?.addEventListener?.("change", read);
    return () => media?.removeEventListener?.("change", read);
  }, []);
  return env;
}
