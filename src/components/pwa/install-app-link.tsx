"use client";

import { Smartphone } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { openInstallDialog, runInstallPrompt, useInstallState } from "@/components/pwa/install-store";
import { useInstallAppKind, useInstallEnv } from "@/components/pwa/use-install-env";
import { showInstallLink } from "@/lib/pwa/install";

/**
 * What every "Download the app" button does: the browser's own install window when it offers one
 * (Android / computer), otherwise our window (iPhone steps, browser menu, open in browser).
 */
export function startInstall(canPrompt: boolean) {
  if (canPrompt) {
    void runInstallPrompt().then((opened) => {
      if (!opened) openInstallDialog();
    });
    return;
  }
  openInstallDialog();
}

/**
 * "Download the app": the store's ☰ menu and footer, the admin's user menu and sign-in page, the
 * staff screen. It installs the app of the page it is on (store / MISHKAT Admin / MISHKAT Staff).
 * A fixed link, never a pop-up; hidden inside the installed app and once that app is installed.
 */
export function InstallAppLink({
  className,
  iconClassName,
  labelClassName = "flex-1",
  onClick,
  variant,
}: {
  className?: string;
  iconClassName?: string;
  labelClassName?: string;
  onClick?: () => void;
  variant: "menu" | "footer" | "admin-menu" | "login" | "staff";
}) {
  const t = useT();
  const env = useInstallEnv();
  const kind = useInstallAppKind();
  const { deferred, installed } = useInstallState();
  if (!env.ready || !showInstallLink({ standalone: env.standalone, installed: installed[kind], platform: env.platform })) return null;
  const label = t("pwa.app.download");

  return (
    <button
      type="button"
      onClick={() => {
        onClick?.();
        startInstall(Boolean(deferred));
      }}
      className={className}
      title={label}
      data-install-link={variant}
      data-install-app={kind}
    >
      <Smartphone className={iconClassName} strokeWidth={1.75} aria-hidden />
      <span className={labelClassName}>{label}</span>
    </button>
  );
}
