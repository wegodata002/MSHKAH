"use client";

import { Smartphone } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { openInstallDialog, runInstallPrompt, useInstallState } from "@/components/pwa/install-store";
import { useInstallEnv } from "@/components/pwa/use-install-env";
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

/** "Download the app" in the ☰ menu and the footer. Hidden inside the app and once installed. */
export function InstallAppLink({
  className,
  iconClassName,
  onClick,
  variant,
}: {
  className?: string;
  iconClassName?: string;
  onClick?: () => void;
  variant: "menu" | "footer";
}) {
  const t = useT();
  const env = useInstallEnv();
  const { deferred, installed } = useInstallState();
  if (!env.ready || !showInstallLink({ standalone: env.standalone, installed, platform: env.platform })) return null;

  return (
    <button
      type="button"
      onClick={() => {
        onClick?.();
        startInstall(Boolean(deferred));
      }}
      className={className}
      data-install-link={variant}
    >
      <Smartphone className={iconClassName} strokeWidth={1.75} />
      <span className="flex-1">{t("pwa.app.download")}</span>
    </button>
  );
}
