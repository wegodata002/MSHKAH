"use client";

import { useEffect, useRef } from "react";
import { STAFF_KEEP_ALIVE_MS } from "@/lib/staff/renewal";

/**
 * Keeps a courier / staff device signed in while the screen is used: asks /api/staff/me (which
 * renews a sign-in more than a day old to 90 days) when the screen comes back into view and every
 * few hours while it stays open. A 401 means the sign-in ended (disconnected by the manager):
 * back to the start screen.
 */
export function useStaffKeepAlive(onSignedOut: () => void) {
  const onSignedOutRef = useRef(onSignedOut);
  onSignedOutRef.current = onSignedOut;

  useEffect(() => {
    let last = Date.now();
    const check = async () => {
      last = Date.now();
      try {
        const res = await fetch("/api/staff/me", { cache: "no-store" });
        if (res.status === 401) onSignedOutRef.current();
      } catch {
        // Offline for a moment: try again on the next check.
      }
    };
    const onVisible = () => {
      // Back in view after a while (the phone was locked overnight): check now.
      if (document.visibilityState === "visible" && Date.now() - last > 60_000) void check();
    };
    const timer = window.setInterval(() => void check(), STAFF_KEEP_ALIVE_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}
