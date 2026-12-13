"use client";

import { useSyncExternalStore } from "react";
import { installAppKind, installedStorageKey } from "@/lib/pwa/install";
import type { PwaAppKind } from "@/lib/pwa/config";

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
  /**
   * Per app, the browser said it was installed (now or on an earlier visit). Per app: the store and
   * the staff screen share an address, and one being installed says nothing about the other.
   */
  installed: Record<PwaAppKind, boolean>;
  dialogOpen: boolean;
};

const NONE_INSTALLED: Record<PwaAppKind, boolean> = { customer: false, admin: false, staff: false };
let state: InstallState = { deferred: null, installed: NONE_INSTALLED, dialogOpen: false };
const listeners = new Set<() => void>();
const SERVER_STATE: InstallState = { deferred: null, installed: NONE_INSTALLED, dialogOpen: false };

/** The app of the page open now (the browser's offer and "installed" are about that app). */
function pageKind(): PwaAppKind {
  return installAppKind({ hostname: window.location.hostname, pathname: window.location.pathname });
}

function markInstalled(kind: PwaAppKind, installed: boolean) {
  if (installed) safeStorage()?.setItem(installedStorageKey(kind), "1");
  else safeStorage()?.removeItem(installedStorageKey(kind));
  return { ...state.installed, [kind]: installed };
}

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
  const stored = safeStorage();
  state.installed = {
    customer: stored?.getItem(installedStorageKey("customer")) === "1",
    admin: stored?.getItem(installedStorageKey("admin")) === "1",
    staff: stored?.getItem(installedStorageKey("staff")) === "1",
  };
  window.addEventListener("beforeinstallprompt", (event) => {
    // Our own banner / button asks instead of the browser's bar at the bottom.
    event.preventDefault();
    // Offered again = not installed (anymore): an uninstalled app is offered again.
    set({ deferred: event, installed: markInstalled(pageKind(), false) });
  });
  window.addEventListener("appinstalled", () => {
    set({ deferred: null, installed: markInstalled(pageKind(), true), dialogOpen: false });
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
      set({ installed: markInstalled(pageKind(), true), dialogOpen: false });
    }
  } catch {
    return false;
  }
  return true;
}
