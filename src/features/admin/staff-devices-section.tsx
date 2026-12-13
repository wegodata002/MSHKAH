"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, Loader2, Pencil, QrCode, Tablet, Unplug, UserRound, X } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import type { StaffDeviceView } from "@/lib/staff/device";
import { isActiveNow, sortDevicesByActivity } from "@/lib/staff/device-list";
import { distinctOwners, sameOwner } from "@/lib/staff/device-owner";

function dateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("he-IL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jerusalem" });
}

/**
 * Admin → Staff → Waiter devices: phones and tablets signed in to the waiter screen (joined with the
 * waiters' QR for 90 days, or linked earlier with a code). Rename (actions are recorded under the
 * name) or disconnect each one; "Replace QR" on the QR page disconnects all QR devices at once.
 */
export function StaffDevicesSection() {
  const t = useT();
  const [devices, setDevices] = useState<StaffDeviceView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** "New QR": asks first — every device is disconnected and the printed QR stops working. */
  const [confirmQr, setConfirmQr] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** "Disconnect from all devices" of one worker: asks first. */
  const [confirmOwner, setConfirmOwner] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await clientAdminFetch<{ devices: StaffDeviceView[] }>("/api/admin/staff", { action: "devices" });
    setDevices(result.ok && result.data ? sortDevicesByActivity(result.data.devices) : []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (device: StaffDeviceView) => {
    setBusy(device.id);
    setError(null);
    const result = await clientAdminFetch("/api/admin/staff", { action: "revoke-device", deviceId: device.id });
    setBusy(null);
    if (result.ok) await load();
    else setError(t("admin.staff.error.generic"));
  };

  const replaceQr = async () => {
    setBusy("qr");
    setError(null);
    setNotice(null);
    const result = await clientAdminFetch<{ qr: { disconnected: number } }>("/api/admin/staff", { action: "rotate-waiter-qr" });
    setBusy(null);
    setConfirmQr(false);
    if (result.ok && result.data) {
      setNotice(t("admin.waiterQr.replaced").replace("{n}", String(result.data.qr.disconnected)));
      await load();
    } else setError(t("admin.staff.error.generic"));
  };

  const revokeOwner = async (ownerName: string) => {
    setBusy(`owner:${ownerName}`);
    setError(null);
    setNotice(null);
    const result = await clientAdminFetch<{ disconnected: number }>("/api/admin/staff", { action: "revoke-owner-devices", ownerName });
    setBusy(null);
    setConfirmOwner(null);
    if (result.ok && result.data) {
      setNotice(t("admin.devices.workerDisconnected").replace("{n}", String(result.data.disconnected)).replace("{name}", ownerName));
      await load();
    } else setError(t("admin.staff.error.generic"));
  };

  const owners = distinctOwners((devices ?? []).map((d) => d.ownerName));

  const rename = async () => {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return;
    setBusy(editing.id);
    setError(null);
    const result = await clientAdminFetch("/api/admin/staff", { action: "rename-device", deviceId: editing.id, name });
    setBusy(null);
    if (result.ok) {
      setEditing(null);
      await load();
    } else setError(t(result.code === "DEVICE_NAME" ? "admin.devices.nameInvalid" : "admin.staff.error.generic"));
  };

  return (
    <section className="space-y-3" data-staff-devices>
      <div>
        <h2 className="flex items-center gap-2 font-display text-xl font-bold text-dark-brown">
          <Tablet className="h-5 w-5 text-turquoise" />
          {t("admin.devices.title")}
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-coffee/60">
          {t("admin.devices.hint")}{" "}
          <Link href="/admin/qr" className="font-medium text-turquoise underline" data-devices-qr-link>
            {t("admin.devices.qrLink")}
          </Link>
        </p>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800" role="status" data-devices-notice>
          {notice}
        </p>
      )}

      {/* "New QR" here too (it was only on the QR page): asks first. */}
      <div className="flex flex-wrap items-center gap-2" data-devices-new-qr>
        {confirmQr ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-200" role="alert">
            <span>{t("admin.devices.newQrConfirm")}</span>
            <Button type="button" size="sm" className="bg-red-700 text-white hover:bg-red-800" disabled={busy === "qr"} onClick={() => void replaceQr()} data-devices-new-qr-confirm>
              {busy === "qr" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <QrCode className="h-3.5 w-3.5" />}
              {t("admin.devices.newQrYes")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmQr(false)}>
              {t("admin.staff.cancel")}
            </Button>
          </div>
        ) : (
          <Button type="button" size="sm" variant="outline" className="border-red-200 text-red-700 dark:border-red-400/40 dark:text-red-300" onClick={() => setConfirmQr(true)} data-devices-new-qr-start>
            <QrCode className="h-3.5 w-3.5" />
            {t("admin.devices.newQr")}
          </Button>
        )}
      </div>

      {/* By worker ("Whose phone is this?"): every phone of one worker at once. */}
      {owners.length > 0 ? (
        <div className="space-y-2 rounded-2xl border border-beige-dark/20 p-4 dark:border-white/10" data-devices-by-worker>
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-dark-brown">
              <UserRound className="h-4 w-4 text-turquoise" />
              {t("admin.devices.byWorker")}
            </h3>
            <p className="mt-0.5 text-xs text-coffee/60">{t("admin.devices.byWorkerHint")}</p>
          </div>
          <ul className="divide-y divide-beige-dark/15 dark:divide-white/10">
            {owners.map((owner) => {
              const count = (devices ?? []).filter((d) => sameOwner(d.ownerName, owner)).length;
              return (
                <li key={owner} className="flex flex-wrap items-center justify-between gap-2 py-2" data-devices-worker={owner}>
                  <span className="text-sm text-dark-brown">
                    <span className="font-semibold">{owner}</span>{" "}
                    <span className="text-xs text-coffee/60">· {t("admin.devices.workerCount").replace("{n}", String(count))}</span>
                  </span>
                  {confirmOwner === owner ? (
                    <span className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-sm text-red-800 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-200" role="alert">
                      {t("admin.devices.signOutWorkerConfirm").replace("{name}", owner)}
                      <Button type="button" size="sm" className="bg-red-700 text-white hover:bg-red-800" disabled={busy === `owner:${owner}`} onClick={() => void revokeOwner(owner)} data-devices-worker-confirm>
                        {busy === `owner:${owner}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5" />}
                        {t("admin.staff.confirmDisconnect")}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmOwner(null)}>
                        {t("admin.staff.cancel")}
                      </Button>
                    </span>
                  ) : (
                    <Button type="button" size="sm" variant="outline" className="border-red-200 text-red-700 dark:border-red-400/40 dark:text-red-300" onClick={() => setConfirmOwner(owner)} data-devices-worker-disconnect>
                      <Unplug className="h-3.5 w-3.5" />
                      {t("admin.staff.signOutAll")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {devices === null ? (
        <Loader2 className="h-5 w-5 animate-spin text-turquoise" />
      ) : devices.length > 0 ? (
        <ul className="grid gap-3 md:grid-cols-2" data-device-list>
          {devices.map((device) => (
            <li key={device.id} className="rounded-2xl bg-warm-white p-4 shadow-soft dark:bg-white/5" data-device={device.name}>
              {editing?.id === device.id ? (
                <div className="flex items-center gap-2">
                  <Input
                    value={editing.name}
                    onChange={(e) => setEditing({ id: device.id, name: e.target.value })}
                    maxLength={40}
                    className="h-10"
                    aria-label={t("admin.devices.name")}
                    autoFocus
                    data-device-name-input
                  />
                  <Button type="button" size="icon" className="h-10 w-10 shrink-0" disabled={busy === device.id || !editing.name.trim()} onClick={() => void rename()} aria-label={t("admin.staff.save")} data-device-rename-save>
                    {busy === device.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  </Button>
                  <Button type="button" size="icon" variant="ghost" className="h-10 w-10 shrink-0" onClick={() => setEditing(null)} aria-label={t("admin.staff.cancel")}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-semibold text-dark-brown">
                      {device.name}
                      {isActiveNow(device.lastSeenAt) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200" data-device-active>
                          <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
                          {t("admin.devices.activeNow")}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-coffee/60" data-device-owner={device.ownerName ?? (device.ownerSet ? "shared" : "unknown")}>
                      {device.ownerName
                        ? t("admin.devices.ownerOf").replace("{name}", device.ownerName)
                        : t(device.ownerSet ? "admin.devices.shared" : "admin.devices.ownerUnknown")}
                    </p>
                    <p className="text-xs text-coffee/60">
                      {t(device.source === "qr" ? "admin.devices.viaQr" : "admin.devices.viaCode")} ·{" "}
                      {t("admin.devices.lastSeen").replace("{when}", dateTime(device.lastSeenAt))} · {t("admin.devices.until").replace("{when}", dateTime(device.expiresAt))}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditing({ id: device.id, name: device.name })} data-device-rename>
                      <Pencil className="h-3.5 w-3.5" />
                      {t("admin.devices.rename")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="border-red-200 text-red-700" disabled={busy === device.id} onClick={() => void revoke(device)} data-device-revoke>
                      {busy === device.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5" />}
                      {t("admin.devices.disconnect")}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-coffee/60">{t("admin.devices.none")}</p>
      )}
    </section>
  );
}
