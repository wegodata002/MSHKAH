"use client";

import { useEffect, useState } from "react";
import { Loader2, Store, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { cleanOwnerName, OWNER_NAME_MAX } from "@/lib/staff/device-owner";

export type DeviceOwnerState = { name: string; ownerName: string | null; ownerSet: boolean };

/**
 * "Whose phone is this?" — asked once on a device that joined with the staff QR (and again from the
 * device name). A worker's name (suggestions: names already given on other phones), or "Shared cafe
 * device" for the tablet. A label: the manager can then disconnect all of a worker's phones at once.
 */
export function DeviceOwnerDialog({
  open,
  current,
  onClose,
  onSaved,
}: {
  open: boolean;
  current: DeviceOwnerState;
  onClose: () => void;
  onSaved: (next: DeviceOwnerState) => void;
}) {
  const t = useT();
  const { dir } = useLocale();
  const [name, setName] = useState(current.ownerName ?? "");
  const [owners, setOwners] = useState<string[]>([]);
  const [busy, setBusy] = useState<"name" | "shared" | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(current.ownerName ?? "");
    setError(false);
    let cancelled = false;
    fetch("/api/staff/device/owner", { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as { owners?: string[] }) : null))
      .then((data) => !cancelled && setOwners((data?.owners ?? []).filter(Boolean)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, current.ownerName]);

  const save = async (ownerName: string | null) => {
    setBusy(ownerName === null ? "shared" : "name");
    setError(false);
    try {
      const res = await fetch("/api/staff/device/owner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerName }),
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; device?: DeviceOwnerState } | null;
      if (res.ok && data?.ok && data.device) onSaved(data.device);
      else setError(true);
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  };

  const clean = cleanOwnerName(name);

  return (
    <Dialog open={open} onOpenChange={(next) => (next || busy ? undefined : onClose())}>
      <DialogContent dir={dir} className="max-w-sm gap-4 text-start" style={{ backgroundColor: "var(--color-warm-white)" }} data-device-owner-dialog>
        <div className="flex items-center gap-3 pe-8">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-turquoise/10 text-turquoise">
            <UserRound className="h-6 w-6" />
          </span>
          <DialogTitle className="text-lg">{t("staff.owner.title")}</DialogTitle>
        </div>
        <DialogDescription className="text-coffee/75">{t("staff.owner.hint")}</DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (clean) void save(clean);
          }}
        >
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={OWNER_NAME_MAX}
            placeholder={t("staff.owner.placeholder")}
            aria-label={t("staff.owner.placeholder")}
            autoComplete="name"
            className="h-12 text-base"
            data-device-owner-input
          />
          {owners.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs text-coffee/60">{t("staff.owner.suggestions")}</p>
              <div className="flex flex-wrap gap-1.5">
                {owners.map((owner) => (
                  <button
                    key={owner}
                    type="button"
                    onClick={() => setName(owner)}
                    className="rounded-full border border-beige-dark/40 px-3 py-1 text-sm text-dark-brown hover:bg-beige/50"
                    data-device-owner-suggestion={owner}
                  >
                    {owner}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <Button type="submit" variant="turquoise" className="w-full" disabled={!clean || busy !== null} data-device-owner-save>
            {busy === "name" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t("staff.owner.save")}
          </Button>
        </form>
        <Button type="button" variant="outline" className="w-full" disabled={busy !== null} onClick={() => void save(null)} data-device-owner-shared>
          {busy === "shared" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Store className="h-4 w-4" />}
          {t("staff.owner.shared")}
        </Button>
        {error ? (
          <p className="text-sm text-red-600 dark:text-red-300" role="alert">
            {t("staff.error")}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
