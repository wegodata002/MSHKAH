"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Bike, KeyRound, Loader2, Pencil, Plus, Shuffle, Trash2, Unplug, UtensilsCrossed } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { BidiText } from "@/components/ui/bidi-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AdminPageHeader } from "@/features/admin/components/admin-page-header";
import { ShowMoreButton, useShowMore } from "@/components/ui/show-more";
import { ADMIN_LIST_STEP } from "@/features/admin/components/admin-list-steps";
import { StaffDevicesSection } from "@/features/admin/staff-devices-section";
import { StaffFilters } from "@/features/admin/staff-filters";
import { DEFAULT_STAFF_FILTER, filterStaff, staffCounts, type StaffFilter } from "@/lib/staff/filter";
import {
  AdminModal,
  AdminModalBody,
  AdminModalFooter,
  AdminModalHeader,
  AdminModalTitle,
} from "@/features/admin/components/admin-modal";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { cn } from "@/lib/utils";
import type { StaffMemberView } from "@/lib/staff/types";

const ERROR_KEYS = new Set(["PIN_IN_USE", "PIN_WEAK", "PIN_FORMAT", "NAME", "PHONE"]);
/** The list holds couriers only (waiters join with the waiters' QR). */
const COURIER_FILTER: StaffFilter = { ...DEFAULT_STAFF_FILTER, role: "courier" };

/** 4 random digits, never an easy one (same digit ×4, straight runs). */
export function randomPin(): string {
  for (;;) {
    const values = new Uint32Array(4);
    crypto.getRandomValues(values);
    const pin = Array.from(values, (v) => String(v % 10)).join("");
    const d = pin.split("").map(Number);
    const steps = d.slice(1).map((x, i) => x - d[i]!);
    const weak = /^(\d)\1{3}$/.test(pin) || steps.every((s) => s === 1) || steps.every((s) => s === -1);
    if (!weak) return pin;
  }
}

function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 text-sm disabled:opacity-50"
    >
      <span className={cn("relative h-6 w-10 rounded-full transition-colors", checked ? "bg-turquoise" : "bg-beige-dark/60")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-warm-white shadow transition-all", checked ? "end-0.5" : "start-0.5")} />
      </span>
      <span className="text-coffee/80">{label}</span>
    </button>
  );
}

function PinField({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) {
  const t = useT();
  return (
    <div>
      <Label htmlFor={id}>{t("admin.staff.pin")}</Label>
      <div className="mt-1 flex gap-2">
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
          inputMode="numeric"
          autoComplete="off"
          dir="ltr"
          className="h-11 w-28 text-center text-lg tracking-[0.4em]"
        />
        <Button type="button" variant="outline" className="h-11" onClick={() => onChange(randomPin())}>
          <Shuffle className="h-4 w-4" />
          {t("admin.staff.randomPin")}
        </Button>
      </div>
      <p className="mt-1.5 text-xs text-coffee/55">{t("admin.staff.pinHint")}</p>
    </div>
  );
}

type Dialog =
  | { kind: "create" }
  | { kind: "edit"; member: StaffMemberView }
  | { kind: "pin"; member: StaffMemberView }
  | null;

/**
 * Admin → Staff (Admin only): couriers, each with a personal 4-digit code. Waiters need no record
 * (their devices join with the waiters' QR, listed under "Waiter devices"); old waiter records are
 * shown apart until deleted. Deleting removes the record only: orders keep the names saved on them.
 */
export function StaffAdmin() {
  const t = useT();
  const [staff, setStaff] = useState<StaffMemberView[] | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<StaffFilter>(COURIER_FILTER);
  const couriers = useMemo(() => (staff ?? []).filter((m) => m.role === "courier"), [staff]);
  const oldWaiters = useMemo(() => (staff ?? []).filter((m) => m.role === "waiter"), [staff]);
  const shown = useMemo(() => filterStaff(couriers, filter), [couriers, filter]);
  const moreStaff = useShowMore(shown, ADMIN_LIST_STEP, JSON.stringify(filter));
  const counts = useMemo(() => staffCounts(couriers, filter.query), [couriers, filter.query]);

  // Dialog form.
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete confirmation.
  const [deleting, setDeleting] = useState<StaffMemberView | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const errorText = (code?: string) => t(code && ERROR_KEYS.has(code) ? `admin.staff.error.${code}` : "admin.staff.error.generic");

  const load = useCallback(async () => {
    const result = await clientAdminFetch<{ staff: StaffMemberView[] }>("/api/admin/staff", { action: "list" });
    if (result.ok && result.data) setStaff(result.data.staff);
    else {
      setStaff([]);
      setNotice({ text: t("admin.staff.error.generic"), tone: "error" });
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (next: Dialog) => {
    setFormError(null);
    setName(next && next.kind !== "create" ? next.member.name : "");
    setPhone(next && next.kind !== "create" ? next.member.phone : "");
    setPin(next && next.kind === "edit" ? "" : randomPin());
    setDialog(next);
  };

  const replace = (member: StaffMemberView) =>
    setStaff((list) => {
      const rest = (list ?? []).filter((m) => m.id !== member.id);
      return [...rest, member].sort((a, b) => Number(b.active) - Number(a.active) || a.role.localeCompare(b.role) || a.name.localeCompare(b.name, "he"));
    });

  const submitDialog = async () => {
    if (!dialog) return;
    setSaving(true);
    setFormError(null);
    const body =
      dialog.kind === "create"
        ? { action: "create", name, phone, role: "courier", pin }
        : dialog.kind === "edit"
          ? { action: "update", id: dialog.member.id, name, phone }
          : { action: "set-pin", id: dialog.member.id, pin };
    const result = await clientAdminFetch<{ member: StaffMemberView }>("/api/admin/staff", body);
    setSaving(false);
    if (!result.ok || !result.data) {
      setFormError(errorText(result.code));
      return;
    }
    replace(result.data.member);
    setNotice({
      text:
        dialog.kind === "pin"
          ? `${t("admin.staff.pinChanged")} (${pin})`
          : dialog.kind === "create"
            ? `${t("admin.staff.saved")} · ${result.data.member.name} · ${pin}`
            : t("admin.staff.saved"),
      tone: "ok",
    });
    setDialog(null);
  };

  const patch = async (member: StaffMemberView, change: { active?: boolean; worksToday?: boolean }) => {
    setBusyId(member.id);
    const result = await clientAdminFetch<{ member: StaffMemberView }>("/api/admin/staff", { action: "update", id: member.id, ...change });
    setBusyId(null);
    if (result.ok && result.data) replace(result.data.member);
    else setNotice({ text: errorText(result.code), tone: "error" });
  };

  const askDelete = (member: StaffMemberView) => {
    setDeleteError(null);
    setDeleting(member);
  };

  // "Disconnect from all devices" (a courier): asks first; the code stays the same.
  const [signingOut, setSigningOut] = useState<StaffMemberView | null>(null);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const confirmSignOut = async () => {
    if (!signingOut) return;
    setSignOutBusy(true);
    const result = await clientAdminFetch<{ member: StaffMemberView }>("/api/admin/staff", { action: "sign-out-everywhere", id: signingOut.id });
    setSignOutBusy(false);
    const member = signingOut;
    setSigningOut(null);
    setNotice(
      result.ok
        ? { text: t("admin.staff.signedOutAll").replace("{name}", member.name), tone: "ok" }
        : { text: errorText(result.code), tone: "error" }
    );
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const result = await clientAdminFetch<{ ok: true }>("/api/admin/staff", { action: "delete", id: deleting.id });
    setDeleteBusy(false);
    if (result.ok || result.code === "NOT_FOUND") {
      const removed = deleting;
      setStaff((list) => (list ?? []).filter((m) => m.id !== removed.id));
      setNotice({ text: t("admin.staff.deleted").replace("{name}", removed.name), tone: "ok" });
      setDeleting(null);
      return;
    }
    setDeleteError(t(result.code === "OPEN_DELIVERIES" ? "admin.staff.deleteOpenDeliveries" : "admin.staff.error.generic"));
  };

  return (
    <div className="space-y-6" data-staff-admin>
      <AdminPageHeader
        title={t("admin.staff.title")}
        subtitle={t("admin.staff.subtitle")}
        actions={
          <Button type="button" onClick={() => open({ kind: "create" })} data-staff-add>
            <Plus className="h-4 w-4" />
            {t("admin.staff.addCourier")}
          </Button>
        }
      />
      {/* How staff sign in: three short lines; Latin words and numbers isolated so RTL reads in order. */}
      <ul className="list-disc space-y-0.5 ps-5 text-sm text-coffee/60 marker:text-turquoise/70" data-staff-login-hint>
        {(["how", "block", "session"] as const).map((k) => (
          <li key={k}>
            <BidiText text={t(`admin.staff.loginHint.${k}`)} />
          </li>
        ))}
      </ul>

      {notice && (
        <p
          role="status"
          className={cn("rounded-xl px-4 py-3 text-sm", notice.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700")}
          data-staff-notice
        >
          {notice.text}
        </p>
      )}

      {staff === null ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-turquoise" />
        </div>
      ) : couriers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-beige-dark/40 p-8 text-center">
          <p className="font-semibold text-dark-brown">{t("admin.staff.empty")}</p>
          <p className="mt-1 text-sm text-coffee/60">{t("admin.staff.emptyHint")}</p>
        </div>
      ) : (
        <>
          <StaffFilters filter={filter} counts={counts} onChange={setFilter} />
          {shown.length === 0 && (
            <div className="rounded-2xl border border-dashed border-beige-dark/40 p-6 text-center" data-staff-no-results>
              <p className="text-sm text-coffee/70">{t("admin.staff.filter.none")}</p>
              <button type="button" onClick={() => setFilter(COURIER_FILTER)} className="mt-2 text-sm font-semibold text-turquoise underline" data-staff-clear-filters>
                {t("admin.staff.filter.clear")}
              </button>
            </div>
          )}
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-staff-list>
            {moreStaff.visible.map((member) => (
              <li
                key={member.id}
                className={cn("rounded-2xl border border-beige-dark/15 bg-warm-white p-4 shadow-soft dark:bg-white/5", !member.active && "opacity-60")}
                data-staff-member={member.name}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-turquoise/10 text-turquoise">
                      <Bike className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-dark-brown">{member.name}</p>
                      <p className="text-xs text-coffee/60">
                        {t("admin.staff.role.courier")} · <span dir="ltr">{member.phone}</span>
                      </p>
                    </div>
                  </div>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", member.active ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-600")}>
                    {t(member.active ? "admin.staff.active" : "admin.staff.disabled")}
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
                  {member.active && (
                    <Toggle
                      checked={member.worksToday}
                      label={t("admin.staff.worksToday")}
                      disabled={busyId === member.id}
                      onChange={(v) => void patch(member, { worksToday: v })}
                    />
                  )}
                  <Toggle checked={member.active} label={t("admin.staff.active")} disabled={busyId === member.id} onChange={(v) => void patch(member, { active: v })} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "edit", member })}>
                    <Pencil className="h-3.5 w-3.5" />
                    {t("admin.staff.edit")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "pin", member })} data-staff-change-pin>
                    <KeyRound className="h-3.5 w-3.5" />
                    {t("admin.staff.changePin")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setSigningOut(member)} data-staff-sign-out-all>
                    <Unplug className="h-3.5 w-3.5" />
                    {t("admin.staff.signOutAll")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="border-red-200 text-red-700" onClick={() => askDelete(member)} data-staff-delete>
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("admin.staff.delete")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <ShowMoreButton hidden={moreStaff.hidden} onClick={moreStaff.showMore} className="my-3" />
        </>
      )}

      {/* Old waiter records (from before the waiters' QR): shown apart, until deleted. */}
      {oldWaiters.length > 0 && (
        <section className="space-y-3" data-staff-old-waiters>
          <div>
            <h2 className="flex items-center gap-2 font-display text-xl font-bold text-dark-brown">
              <UtensilsCrossed className="h-5 w-5 text-coffee/50" />
              {t("admin.staff.oldWaiters")}
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-coffee/60">{t("admin.staff.oldWaitersHint")}</p>
          </div>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {oldWaiters.map((member) => (
              <li key={member.id} className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-beige-dark/40 p-4" data-staff-old-waiter={member.name}>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-dark-brown">{member.name}</p>
                  <p className="text-xs text-coffee/60" dir="ltr">
                    {member.phone}
                  </p>
                </div>
                <Button type="button" size="sm" variant="outline" className="shrink-0 border-red-200 text-red-700" onClick={() => askDelete(member)} data-staff-delete>
                  <Trash2 className="h-3.5 w-3.5" />
                  {t("admin.staff.delete")}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Devices signed in to the waiter screen (joined with the waiters' QR). */}
      <StaffDevicesSection />

      <AdminModal open={!!dialog} onOpenChange={(next) => !saving && !next && setDialog(null)} size="sm">
        <AdminModalHeader onClose={() => setDialog(null)}>
          <AdminModalTitle>
            {dialog?.kind === "create"
              ? t("admin.staff.addCourier")
              : dialog?.kind === "pin"
                ? t("admin.staff.newPinFor").replace("{name}", dialog.member.name)
                : t("admin.staff.edit")}
          </AdminModalTitle>
        </AdminModalHeader>
        <AdminModalBody className="space-y-4">
          {dialog?.kind !== "pin" && (
            <>
              <div>
                <Label htmlFor="staff-name">{t("admin.staff.name")}</Label>
                <Input id="staff-name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1 h-11" />
              </div>
              <div>
                <Label htmlFor="staff-phone">{t("admin.staff.phone")}</Label>
                <Input id="staff-phone" value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" dir="ltr" className="mt-1 h-11" />
              </div>
            </>
          )}
          {dialog?.kind !== "edit" && <PinField id="staff-pin" value={pin} onChange={setPin} />}
          {formError && (
            <p className="text-sm text-red-600" role="alert" data-staff-form-error>
              {formError}
            </p>
          )}
        </AdminModalBody>
        <AdminModalFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={() => setDialog(null)}>
            {t("admin.staff.cancel")}
          </Button>
          <Button type="button" disabled={saving} onClick={() => void submitDialog()} data-staff-save>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t("admin.staff.save")}
          </Button>
        </AdminModalFooter>
      </AdminModal>

      <AdminModal open={!!signingOut} onOpenChange={(next) => !signOutBusy && !next && setSigningOut(null)} size="sm">
        <AdminModalHeader onClose={() => setSigningOut(null)}>
          <AdminModalTitle>{t("admin.staff.signOutAll")}</AdminModalTitle>
        </AdminModalHeader>
        <AdminModalBody data-staff-sign-out-dialog>
          <p className="text-sm text-coffee/80">{signingOut ? t("admin.staff.signOutAllCourierConfirm").replace("{name}", signingOut.name) : ""}</p>
        </AdminModalBody>
        <AdminModalFooter>
          <Button type="button" variant="outline" disabled={signOutBusy} onClick={() => setSigningOut(null)}>
            {t("admin.staff.cancel")}
          </Button>
          <Button type="button" className="bg-red-600 text-white hover:bg-red-700" disabled={signOutBusy} onClick={() => void confirmSignOut()} data-staff-sign-out-confirm>
            {signOutBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}
            {t("admin.staff.confirmDisconnect")}
          </Button>
        </AdminModalFooter>
      </AdminModal>

      <AdminModal open={!!deleting} onOpenChange={(next) => !deleteBusy && !next && setDeleting(null)} size="sm">
        <AdminModalHeader onClose={() => setDeleting(null)}>
          <AdminModalTitle>{deleting ? t("admin.staff.deleteTitle").replace("{name}", deleting.name) : ""}</AdminModalTitle>
        </AdminModalHeader>
        <AdminModalBody className="space-y-3" data-staff-delete-dialog>
          <p className="text-sm text-coffee/80">{t("admin.staff.deleteQuestion")}</p>
          {deleteError && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-staff-delete-error>
              {deleteError}
            </p>
          )}
        </AdminModalBody>
        <AdminModalFooter>
          <Button type="button" variant="outline" disabled={deleteBusy} onClick={() => setDeleting(null)}>
            {t("admin.staff.cancel")}
          </Button>
          <Button type="button" className="bg-red-600 text-white hover:bg-red-700" disabled={deleteBusy} onClick={() => void confirmDelete()} data-staff-delete-confirm>
            {deleteBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            {t("admin.staff.delete")}
          </Button>
        </AdminModalFooter>
      </AdminModal>
    </div>
  );
}
