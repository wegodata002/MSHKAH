"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { requestMyLocation, type MyLocationResult } from "@/lib/fulfillment/my-location";

type Failure = Extract<MyLocationResult, { ok: false }>["reason"];

/**
 * "📍 My location" next to the location-link field: the browser's location as a Waze link, put into
 * the field. If the customer says no (or the device can't tell), a short note — the field stays
 * theirs to fill by hand.
 */
export function MyLocationButton({ onLink }: { onLink: (url: string) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"done" | Failure | null>(null);

  async function locate() {
    if (busy) return;
    setBusy(true);
    setState(null);
    const result = await requestMyLocation();
    setBusy(false);
    if (result.ok) {
      onLink(result.url);
      setState("done");
    } else {
      setState(result.reason);
    }
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => void locate()}
        disabled={busy}
        aria-busy={busy}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-turquoise/50 px-3 text-sm font-semibold text-turquoise transition-colors hover:bg-turquoise/10 disabled:opacity-60"
        data-my-location
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <span aria-hidden>📍</span>}
        {t(busy ? "checkout.myLocationFinding" : "checkout.myLocation")}
      </button>
      {state ? (
        <p
          className={state === "done" ? "text-xs text-emerald-700 dark:text-emerald-400" : "text-xs text-amber-800 dark:text-amber-300"}
          role="status"
          data-my-location-state={state}
        >
          {t(state === "done" ? "checkout.myLocationDone" : state === "denied" ? "checkout.myLocationDenied" : "checkout.myLocationUnavailable")}
        </p>
      ) : null}
    </div>
  );
}
