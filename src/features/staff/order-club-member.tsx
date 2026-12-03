"use client";

import { useState } from "react";
import { Camera, Coffee, Loader2, Search, UserRound, X } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { QrCamera } from "@/features/admin/club-scan/qr-camera";
import type { ScanSummary } from "@/lib/loyalty/coffee";
import type { CoffeeCard } from "@/features/club/coffee-at-checkout";

/**
 * Staff screen → new order: "Club member" — scan the member's card (camera) or type the member
 * number. The order then gets the club points and the coffee card (the free cup in the same order)
 * when it is paid. Same lookup as the staff screen's "scan card" (this device's sign-in).
 */

export type OrderMember = { id: string; name: string; memberNumber: string; card: CoffeeCard | null };

export function memberFromSummary(summary: ScanSummary): OrderMember {
  const auto = summary.coffee.enabled && summary.coffee.auto ? summary.coffee.auto : null;
  return {
    id: summary.member.id,
    name: summary.member.name,
    memberNumber: summary.member.memberNumber,
    card: auto ? { cups: summary.coffee.cups, size: summary.coffee.size, categoryIds: auto.categoryIds } : null,
  };
}

export function OrderClubMember({
  member,
  onChange,
  onSignedOut,
}: {
  member: OrderMember | null;
  onChange: (member: OrderMember | null) => void;
  onSignedOut: () => void;
}) {
  const t = useT();
  const [camera, setCamera] = useState(false);
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookup = async (input: { qr?: string; memberNumber?: string }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/staff/club/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      if (res.status === 401) return onSignedOut();
      const data = (await res.json().catch(() => null)) as { ok?: boolean; summary?: ScanSummary } | null;
      if (!res.ok || !data?.summary) {
        setError(t(res.status === 404 ? "club3.scan.notFound" : "club3.scan.error"));
        return;
      }
      if (data.summary.member.status !== "active") {
        setError(t("club3.scan.inactive"));
        return;
      }
      setNumber("");
      onChange(memberFromSummary(data.summary));
    } catch {
      setError(t("club3.scan.error"));
    } finally {
      setBusy(false);
    }
  };

  if (member) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-turquoise/40 bg-turquoise/5 px-3 py-2" data-order-member={member.memberNumber}>
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-semibold text-dark-brown">
            <UserRound className="h-4 w-4 shrink-0 text-turquoise" />
            <span className="truncate">{member.name || "—"}</span>
          </p>
          <p className="text-xs text-coffee/65">
            <span dir="ltr" className="font-mono">{member.memberNumber}</span>
            {member.card ? (
              <span className="ms-2 inline-flex items-center gap-1">
                <Coffee className="h-3 w-3" />
                {t("club3.scan.cups").replace("{n}", String(member.card.cups))}
              </span>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-coffee/60 hover:bg-beige/50"
          aria-label={t("coffeeOrder.removeMember")}
          data-order-member-remove
        >
          <X className="h-5 w-5" />
        </button>
      </div>
    );
  }

  return (
    <div data-order-member-pick>
      {camera ? (
        <QrCamera
          onResult={(text) => {
            setCamera(false);
            void lookup({ qr: text });
          }}
          onClose={() => setCamera(false)}
        />
      ) : null}
      <div className="mt-1 flex gap-2">
        {!camera ? (
          <button
            type="button"
            onClick={() => setCamera(true)}
            className="flex h-12 shrink-0 items-center gap-1.5 rounded-xl border border-beige-dark/40 bg-cream px-3 text-sm font-semibold text-dark-brown"
            data-order-member-camera
          >
            <Camera className="h-4 w-4" />
            {t("coffeeOrder.scanCard")}
          </button>
        ) : null}
        <input
          value={number}
          onChange={(e) => setNumber(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (number.trim()) void lookup({ memberNumber: number });
            }
          }}
          placeholder="M-1234-ABCD"
          dir="ltr"
          autoCapitalize="characters"
          autoComplete="off"
          aria-label={t("club3.scan.memberNumber")}
          className="h-12 min-w-0 flex-1 rounded-xl border border-beige-dark/40 bg-cream px-3 font-mono text-base tracking-wider"
          data-order-member-number
        />
        <button
          type="button"
          disabled={busy || !number.trim()}
          onClick={() => void lookup({ memberNumber: number })}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-beige-dark/40 bg-warm-white disabled:opacity-50"
          aria-label={t("club3.scan.find")}
          data-order-member-find
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
        </button>
      </div>
      {error ? (
        <p className="mt-2 text-sm text-red-700" role="alert" data-order-member-error>
          {error}
        </p>
      ) : null}
    </div>
  );
}
