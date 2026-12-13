"use client";

import { useSyncExternalStore } from "react";
import { INSTALL_STORAGE } from "@/lib/pwa/install";

/**
 * One shared install state for the banner, the menu / footer link and the window. The browser's
 * install offer (beforeinstallprompt) can come before any of them mounts, so it is caught here as
 * soon as this file loads.
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
  }
}

type InstallState = {
  /** The browser's install offer, kept until used (Android / computer). */
  deferred: BeforeInstallPromptEvent | null;
  /** The browser said the app was installed (now or on an earlier visit). */
  installed: boolean;
  dialogOpen: boolean;
};

let state: InstallState = { deferred: null, installed: false, dialogOpen: false };
const listeners = new Set<() => void>();
const SERVER_STATE: InstallState = { deferred: null, installed: false, dialogOpen: false };

function set(patch: Partial<InstallState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

if (typeof window !== "undefined") {
  state.installed = safeStorage()?.getItem(INSTALL_STORAGE.installed) === "1";
  window.addEventListener("beforeinstallprompt", (event) => {
    // Our own banner / button asks instead of the browser's bar at the bottom.
    event.preventDefault();
    // Offered again = not installed (anymore): an uninstalled app is offered again.
    safeStorage()?.removeItem(INSTALL_STORAGE.installed);
    set({ deferred: event, installed: false });
  });
  window.addEventListener("appinstalled", () => {
    safeStorage()?.setItem(INSTALL_STORAGE.installed, "1");
    set({ deferred: null, installed: true, dialogOpen: false });
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
}

export function openInstallDialog() {
  set({ dialogOpen: true });
}

export function closeInstallDialog() {
  set({ dialogOpen: false });
}

/** Opens the browser's install window; false when there is none to open. */
export async function runInstallPrompt(): Promise<boolean> {
  const event = state.deferred;
  if (!event) return false;
  // An offer can be used once.
  set({ deferred: null });
  try {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === "accepted") {
      safeStorage()?.setItem(INSTALL_STORAGE.installed, "1");
      set({ installed: true, dialogOpen: false });
    }
  } catch {
    return false;
  }
  return true;
}
