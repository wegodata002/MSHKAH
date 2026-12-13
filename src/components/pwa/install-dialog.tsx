"use client";

import { useState } from "react";
import Image from "next/image";
import { Check, Copy, Download, EllipsisVertical, MonitorDown, Share, SquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { closeInstallDialog, runInstallPrompt, useInstallState } from "@/components/pwa/install-store";
import { useInstallEnv } from "@/components/pwa/use-install-env";
import { installMode, INSTALL_QUERY_PARAM } from "@/lib/pwa/install";
import { PWA_APPS, type PwaAppKind } from "@/lib/pwa/config";

/** The window's intro and "already in the app" text per app. */
const INTRO_KEY: Record<PwaAppKind, string> = {
  customer: "pwa.app.dialogIntro",
  admin: "pwa.app.dialogIntroAdmin",
  staff: "pwa.app.dialogIntroStaff",
};
const INSTALLED_KEY: Record<PwaAppKind, string> = {
  customer: "pwa.app.installedHint",
  admin: "pwa.app.installedHintOther",
  staff: "pwa.app.installedHintOther",
};

/** iOS's own blue, so the drawn buttons look like the ones on the phone. */
const IOS_BLUE = "#0A84FF";

/** A drawn piece of the iPhone screen for one step (the button to look for). */
function IosStep({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3" data-install-step={n}>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-turquoise text-sm font-bold text-ivory">{n}</span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-semibold text-dark-brown">{title}</p>
        {hint ? <p className="text-xs text-coffee/65">{hint}</p> : null}
        {/* The mock-up keeps the phone's light look in dark mode too (that is what the phone shows). */}
        <div className="flex items-center gap-3 rounded-xl border border-black/10 bg-[#F2F2F7] px-3 py-2 text-[#1C1C1E]" aria-hidden>
          {children}
        </div>
      </div>
    </li>
  );
}

/**
 * "Download the app" for one of the three apps (store, admin, staff screen): Android / computer → the browser's install window (Install button);
 * iPhone / iPad → three drawn steps; WhatsApp / Instagram browser → open in the browser + copy link;
 * no install offer from the browser → where to find it in the browser menu.
 */
export function InstallDialog({ kind = "customer" }: { kind?: PwaAppKind }) {
  const t = useT();
  const app = PWA_APPS[kind];
  const withApp = (key: string) => t(key).replaceAll("{app}", app.name);
  const { dir } = useLocale();
  const { dialogOpen, deferred } = useInstallState();
  const env = useInstallEnv();
  const [copied, setCopied] = useState(false);
  const mode = installMode({ platform: env.platform, inAppBrowser: env.inAppBrowser, canPrompt: Boolean(deferred), standalone: env.standalone });

  const copyLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set(INSTALL_QUERY_PARAM, "1");
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const title = mode === "installed" ? t("pwa.app.installedTitle") : mode === "in-app" ? t("pwa.app.inAppTitle") : t("pwa.app.dialogTitle");

  return (
    <Dialog open={dialogOpen && env.ready} onOpenChange={(open) => (open ? undefined : closeInstallDialog())}>
      <DialogContent
        dir={dir}
        className="max-w-sm gap-5 overflow-y-auto border-beige-dark/25 text-start"
        style={{ backgroundColor: "var(--color-warm-white)" }}
        data-install-dialog={mode}
        data-install-app={kind}
      >
        <div className="flex items-center gap-3 pe-8">
          <Image src={app.icons.appleTouch} alt="" width={56} height={56} unoptimized priority className="h-14 w-14 shrink-0 rounded-[14px] shadow-soft" />
          <div className="min-w-0">
            <DialogTitle className="text-lg leading-snug">{title}</DialogTitle>
            <p className="text-xs font-semibold tracking-wide text-coffee/60" dir="ltr">{app.name}</p>
          </div>
        </div>

        {mode === "installed" ? (
          <DialogDescription className="text-coffee/75">{withApp(INSTALLED_KEY[kind])}</DialogDescription>
        ) : mode === "in-app" ? (
          <>
            <DialogDescription className="text-coffee/75">{t("pwa.app.inAppHint")}</DialogDescription>
            <Button variant="turquoise" onClick={() => void copyLink()} data-install-copy>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? t("pwa.app.copied") : t("pwa.app.copyLink")}
            </Button>
          </>
        ) : (
          <>
            <DialogDescription className="text-coffee/75">{withApp(INTRO_KEY[kind])}</DialogDescription>
            {mode === "prompt" ? (
              <Button variant="turquoise" onClick={() => void runInstallPrompt()} data-install-run>
                <Download className="h-4 w-4" />
                {t("pwa.app.installButton")}
              </Button>
            ) : mode === "ios" ? (
              <ol className="space-y-4">
                <IosStep n={1} title={t("pwa.app.iosStep1")} hint={t("pwa.app.iosStep1Hint")}>
                  <Share className="h-6 w-6" style={{ color: IOS_BLUE }} strokeWidth={2} />
                  <span className="text-xs text-[#3C3C43]/70">· · ·</span>
                </IosStep>
                <IosStep n={2} title={t("pwa.app.iosStep2")} hint={t("pwa.app.iosStep2Hint")}>
                  <span className="flex-1 text-sm">{t("pwa.app.iosHomeLabel")}</span>
                  <SquarePlus className="h-5 w-5 shrink-0" strokeWidth={1.75} />
                </IosStep>
                <IosStep n={3} title={t("pwa.app.iosStep3")}>
                  <span className="flex-1 text-sm font-semibold" dir="ltr">{app.name}</span>
                  <span className="text-sm font-semibold" style={{ color: IOS_BLUE }}>{t("pwa.app.iosAddWord")}</span>
                </IosStep>
              </ol>
            ) : (
              <ul className="space-y-3 text-sm text-dark-brown">
                <li className="flex items-start gap-3">
                  <EllipsisVertical className="mt-0.5 h-5 w-5 shrink-0 text-turquoise" />
                  <span>{t("pwa.app.manualPhone")}</span>
                </li>
                <li className="flex items-start gap-3">
                  <MonitorDown className="mt-0.5 h-5 w-5 shrink-0 text-turquoise" />
                  <span>{withApp("pwa.app.manualDesktop")}</span>
                </li>
                <li className="text-xs text-coffee/65">{withApp("pwa.app.manualInstalled")}</li>
              </ul>
            )}
          </>
        )}

        <Button variant="outline" onClick={closeInstallDialog} data-install-close>
          {t("pwa.app.gotIt")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
