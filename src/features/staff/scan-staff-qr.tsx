"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/providers/locale-provider";
import { joinKeyFromScan } from "@/lib/staff/join-link";

// The camera (and jsQR) load only when the button is pressed.
const QrCamera = dynamic(() => import("@/features/admin/club-scan/qr-camera").then((m) => m.QrCamera), { ssr: false });

type Status = { kind: "idle" } | { kind: "camera" } | { kind: "joining" } | { kind: "error"; key: string };

/**
 * "Scan the staff QR" inside the staff screen. On iPhone / iPad the app added to the home screen
 * has its own sign-in, apart from Safari, and the camera app opens links in Safari — so the QR is
 * read here, and this device joins (same request as /staff/join).
 */
export function ScanStaffQr({ onJoined }: { onJoined: () => void }) {
  const t = useT();
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const onResult = useCallback(
    async (text: string) => {
      const key = joinKeyFromScan(text);
      if (!key) {
        setStatus({ kind: "error", key: "staff.scanQr.notStaff" });
        return;
      }
      setStatus({ kind: "joining" });
      try {
        const res = await fetch("/api/staff/device/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key }),
          cache: "no-store",
          referrerPolicy: "no-referrer",
        });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
        if (res.ok && data?.ok) {
          onJoined();
          return;
        }
        setStatus({
          kind: "error",
          key: data?.code === "INVALID_KEY" ? "waiter.join.invalid" : data?.code === "BLOCKED" ? "waiter.join.blocked" : "staff.error",
        });
      } catch {
        setStatus({ kind: "error", key: "staff.error" });
      }
    },
    [onJoined]
  );

  if (status.kind === "camera") {
    return (
      <div className="w-full max-w-sm space-y-3" data-staff-scan-camera>
        <QrCamera onResult={(text) => void onResult(text)} onClose={() => setStatus({ kind: "idle" })} />
        <Button type="button" variant="outline" className="w-full" onClick={() => setStatus({ kind: "idle" })}>
          {t("staff.scanQr.cancel")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-2 text-center" data-staff-scan>
      <Button
        type="button"
        variant="turquoise"
        size="lg"
        className="w-full"
        disabled={status.kind === "joining"}
        onClick={() => setStatus({ kind: "camera" })}
        data-staff-scan-start
      >
        {status.kind === "joining" ? <Loader2 className="h-5 w-5 animate-spin" /> : <ScanLine className="h-5 w-5" />}
        {status.kind === "joining" ? t("waiter.join.connecting") : t("staff.scanQr.button")}
      </Button>
      {status.kind === "error" ? (
        <p className="text-sm font-medium text-red-600 dark:text-red-300" role="alert" data-staff-scan-error={status.key}>
          {t(status.key)}
        </p>
      ) : null}
    </div>
  );
}
