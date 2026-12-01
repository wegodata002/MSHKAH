"use client";

import { useEffect, useId, useState } from "react";
import { Loader2, MapPin, Navigation, Phone, Truck } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/hooks/useSettings";
import { zoneName } from "@/lib/fulfillment/settings";
import { normalizeIsraeliPhone } from "@/lib/customers/phone";
import { parseLocationLink } from "@/lib/fulfillment/location-link";
import { ADDRESS_MAX_LENGTH, cleanPhoneInput } from "@/lib/customers/checkout-details";
import type { CheckoutDetails } from "@/lib/customers/checkout-details";
import { MyLocationButton } from "@/features/checkout/my-location-button";

type Form = { phone: string; zoneId: string; address: string; locationUrl: string };
type SaveState = "idle" | "saving" | "saved" | "phone_invalid" | "zone_unknown" | "address_too_long" | "link_invalid" | "error";

const toForm = (details: CheckoutDetails | undefined): Form => ({
  phone: details?.phone ?? "",
  zoneId: details?.zoneId ?? "",
  address: details?.address ?? "",
  locationUrl: details?.locationUrl ?? "",
});

/**
 * "Order details" for a club member logged in on this device: phone, delivery area, address and
 * location link — the ones the checkout fills next time, on any device. Shown only when the server
 * says this is a member (same route as the checkout); saved through the server for that member only.
 */
export function MemberOrderDetails() {
  const t = useT();
  const { locale } = useLocale();
  const { settings } = useSettings();
  const zones = settings?.fulfillment?.delivery?.zones ?? [];
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState<Form | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const phoneId = useId();
  const zoneId = useId();
  const addressId = useId();
  const linkId = useId();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/checkout/details", { cache: "no-store" })
      .then((res) => res.json() as Promise<{ ok?: boolean; member?: boolean; details?: CheckoutDetails }>)
      .then((data) => {
        if (cancelled || !data?.ok || !data.member) return;
        const next = toForm(data.details);
        setForm(next);
        setSaved(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!form) return null;

  // Functional: "My location" answers later, after other fields may have changed.
  const set = (patch: Partial<Form>) => {
    setForm((current) => (current ? { ...current, ...patch } : current));
    setState("idle");
  };
  const changed = JSON.stringify(form) !== JSON.stringify(saved);
  // The area that was saved may have been removed from the settings since: shown empty.
  const zoneKnown = !form.zoneId || zones.some((z) => z.id === form.zoneId);

  async function save() {
    if (!form) return;
    if (form.phone.trim() && !normalizeIsraeliPhone(form.phone)) return setState("phone_invalid");
    if (form.locationUrl.trim() && !parseLocationLink(form.locationUrl)) return setState("link_invalid");
    setState("saving");
    const body = { ...form, zoneId: zoneKnown ? form.zoneId : "" };
    const answer = (await fetch("/api/club/me/checkout-details", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
      .then((res) => res.json())
      .catch(() => null)) as { ok?: boolean; reason?: SaveState; details?: CheckoutDetails } | null;
    if (!answer?.ok) {
      const reason = answer?.reason;
      setState(reason === "phone_invalid" || reason === "zone_unknown" || reason === "address_too_long" || reason === "link_invalid" ? reason : "error");
      return;
    }
    const next = toForm(answer.details);
    setForm(next);
    setSaved(next);
    setState("saved");
  }

  const message =
    state === "saved"
      ? t("account.details.saved")
      : state === "phone_invalid"
        ? t("checkout.phoneInvalid")
        : state === "link_invalid"
          ? t("checkout.locationLinkInvalid")
          : state === "zone_unknown"
            ? t("account.details.zoneUnknown")
            : state === "address_too_long" || state === "error"
              ? t("account.details.error")
              : "";

  return (
    <section className="space-y-3 rounded-2xl bg-warm-white p-4 shadow-soft" data-account-order-details>
      <div>
        <h2 className="font-display text-lg font-bold text-dark-brown">{t("account.details.title")}</h2>
        <p className="mt-0.5 text-xs text-coffee/60">{t("account.details.hint")}</p>
      </div>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="space-y-1">
          <Label htmlFor={phoneId} className="flex items-center gap-1">
            <Phone className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("checkout.phone")}
          </Label>
          <Input
            id={phoneId}
            type="tel"
            inputMode="tel"
            dir="ltr"
            autoComplete="tel"
            maxLength={10}
            value={form.phone}
            onChange={(e) => set({ phone: cleanPhoneInput(e.target.value) })}
            placeholder="0501234567"
            className="rtl:text-right"
            data-details-phone
          />
        </div>
        {zones.length > 0 ? (
          <div className="space-y-1">
            <Label htmlFor={zoneId} className="flex items-center gap-1">
              <Truck className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("checkout.deliveryArea")}
            </Label>
            <select
              id={zoneId}
              value={zoneKnown ? form.zoneId : ""}
              onChange={(e) => set({ zoneId: e.target.value })}
              className="h-10 w-full rounded-xl border border-beige-dark/40 bg-warm-white/80 px-3 text-base text-dark-brown focus:border-turquoise/50 focus:outline-none focus:ring-2 focus:ring-turquoise/20 lg:text-sm"
              data-details-zone
            >
              <option value="">{t("account.details.noZone")}</option>
              {zones.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zoneName(zone, locale)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="space-y-1">
          <Label htmlFor={addressId} className="flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("checkout.address")}
          </Label>
          <Input
            id={addressId}
            value={form.address}
            onChange={(e) => set({ address: e.target.value })}
            autoComplete="street-address"
            maxLength={ADDRESS_MAX_LENGTH}
            data-details-address
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={linkId} className="flex items-center gap-1">
            <Navigation className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("checkout.locationLink")}
            <span className="text-xs font-normal text-coffee/50">({t("checkout.optional")})</span>
          </Label>
          <Input
            id={linkId}
            type="text"
            inputMode="url"
            dir="ltr"
            autoComplete="off"
            maxLength={1000}
            value={form.locationUrl}
            onChange={(e) => set({ locationUrl: e.target.value })}
            placeholder="https://waze.com/ul/…"
            data-details-link
          />
          <MyLocationButton onLink={(url) => set({ locationUrl: url })} />
        </div>
        <Button type="submit" variant="turquoise" className="h-11 w-full" disabled={!changed || state === "saving"} data-details-save>
          {state === "saving" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t("account.details.save")}
        </Button>
        {message ? (
          <p
            className={state === "saved" ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-red-700 dark:text-red-400"}
            role={state === "saved" ? "status" : "alert"}
            data-details-state={state}
          >
            {message}
          </p>
        ) : null}
      </form>
    </section>
  );
}
