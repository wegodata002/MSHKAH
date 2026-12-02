"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { presetRange, REPORT_PRESETS, reportRange, type BundleReport, type ReportPreset } from "@/lib/bundles/report";
import type { BundleText } from "@/lib/bundles/bundle";
import { jerusalemDate } from "@/lib/staff/types";
import { cn, displayPrice } from "@/lib/utils";

type Choice = ReportPreset | "custom";

/**
 * Admin → Offers → Bundles → "Sales report" (Admin only, read only): per bundle, how many were
 * sold, in how many orders, the bundle revenue, add-ons paid on top and what customers saved, for
 * a range of Israel days (today / 7 days / 30 days / this month / other, up to 92 days).
 * A table on a computer, cards on a phone.
 */
export function BundleSalesReport({ names }: { names: ReadonlyMap<string, BundleText> }) {
  const t = useT();
  const { locale } = useLocale();
  const [today] = useState(() => jerusalemDate());
  const [choice, setChoice] = useState<Choice>("7d");
  const [custom, setCustom] = useState(() => presetRange("30d", today));
  const [report, setReport] = useState<BundleReport | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "range">("loading");

  const run = useCallback(async (from: string, to: string) => {
    if (!reportRange(from, to)) {
      setState("range");
      return;
    }
    setState("loading");
    const result = await clientAdminFetch<{ report: BundleReport }>("/api/admin/bundles", { action: "report", from, to });
    if (result.ok && result.data?.report) {
      setReport(result.data.report);
      setState("ready");
    } else setState("error");
  }, []);

  useEffect(() => {
    if (choice === "custom") return;
    const r = presetRange(choice, today);
    void run(r.from, r.to);
  }, [choice, today, run]);

  const nameOf = (id: string, saved: string) => {
    const n = names.get(id);
    if (n) return n[locale] || n.he;
    return `${saved || id} ${t("admin.bundles.report.deleted")}`;
  };
  const cols = [
    { key: "sold", label: t("admin.bundles.report.col.sold"), money: false },
    { key: "orders", label: t("admin.bundles.report.col.orders"), money: false },
    { key: "revenue", label: t("admin.bundles.report.col.revenue"), money: true },
    { key: "addons", label: t("admin.bundles.report.col.addons"), money: true },
    { key: "saved", label: t("admin.bundles.report.col.saved"), money: true },
  ] as const;
  const cell = (v: number, money: boolean) => (money ? displayPrice(v) : String(v));

  return (
    <div className="space-y-4" data-bundle-report>
      <p className="text-sm text-coffee/70">{t("admin.bundles.report.intro")}</p>

      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("admin.bundles.report.title")}>
        {[...REPORT_PRESETS, "custom" as const].map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={choice === p}
            onClick={() => setChoice(p)}
            className={cn(
              "inline-flex min-h-10 items-center rounded-full border px-4 text-sm",
              choice === p ? "border-turquoise bg-turquoise/10 font-semibold text-turquoise" : "border-beige-dark/40 text-coffee hover:bg-beige/30"
            )}
            data-bundle-report-range={p}
          >
            {t(`admin.bundles.report.range.${p}`)}
          </button>
        ))}
      </div>

      {choice === "custom" && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(custom.from, custom.to);
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="bundle-report-from">{t("admin.bundles.report.from")}</Label>
            <Input id="bundle-report-from" type="date" value={custom.from} max={today} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="h-10 w-44" data-bundle-report-from />
          </div>
          <div className="space-y-1">
            <Label htmlFor="bundle-report-to">{t("admin.bundles.report.to")}</Label>
            <Input id="bundle-report-to" type="date" value={custom.to} max={today} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="h-10 w-44" data-bundle-report-to />
          </div>
          <Button type="submit" className="h-10" data-bundle-report-show>{t("admin.bundles.report.show")}</Button>
        </form>
      )}

      {state === "range" ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200" data-bundle-report-range-error>{t("admin.bundles.report.rangeError")}</p>
      ) : state === "error" ? (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200" data-bundle-report-error>{t("admin.bundles.report.loadError")}</p>
      ) : state === "loading" || !report ? (
        <Loader2 className="h-5 w-5 animate-spin text-coffee/40" />
      ) : report.rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-beige-dark/40 p-6 text-center text-sm text-coffee/60" data-bundle-report-empty>{t("admin.bundles.report.empty")}</p>
      ) : (
        <>
          {/* Computer: a table. */}
          <div className="hidden overflow-x-auto rounded-2xl bg-warm-white shadow-soft md:block dark:bg-white/5">
            <table className="w-full text-sm" data-bundle-report-table>
              <thead>
                <tr className="border-b border-beige-dark/20 text-xs text-coffee/60">
                  <th className="px-4 py-3 text-start font-semibold">{t("admin.bundles.report.col.bundle")}</th>
                  {cols.map((c) => (
                    <th key={c.key} className="px-4 py-3 text-end font-semibold">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.bundleId} className="border-b border-beige-dark/10 last:border-0" data-bundle-report-row={r.bundleId}>
                    <td className="px-4 py-3 font-medium text-dark-brown">{nameOf(r.bundleId, r.savedName)}</td>
                    {cols.map((c) => (
                      <td key={c.key} className="px-4 py-3 text-end tabular-nums text-coffee">{cell(r[c.key], c.money)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-beige-dark/25 font-bold text-dark-brown" data-bundle-report-total>
                  <td className="px-4 py-3">{t("admin.bundles.report.total")}</td>
                  {cols.map((c) => (
                    <td key={c.key} className="px-4 py-3 text-end tabular-nums">{cell(report.totals[c.key], c.money)}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Phone: a card per bundle, then the total. */}
          <ul className="space-y-2 md:hidden" data-bundle-report-cards>
            {[...report.rows.map((r) => ({ id: r.bundleId, name: nameOf(r.bundleId, r.savedName), values: r, total: false })), { id: "__total", name: t("admin.bundles.report.total"), values: report.totals, total: true }].map((row) => (
              <li key={row.id} className={cn("rounded-2xl bg-warm-white p-3 shadow-soft dark:bg-white/5", row.total && "ring-2 ring-turquoise/30")} data-bundle-report-card={row.id}>
                <p className={cn("mb-2 text-sm text-dark-brown", row.total ? "font-bold" : "font-semibold")}>{row.name}</p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  {cols.map((c) => (
                    <div key={c.key} className="flex justify-between gap-2">
                      <dt className="text-coffee/60">{c.label}</dt>
                      <dd className="font-semibold tabular-nums text-dark-brown">{cell(row.values[c.key], c.money)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>

          <p className="text-xs text-coffee/55" data-bundle-report-counted>
            {t("admin.bundles.report.ordersCounted").replace("{n}", String(report.ordersCounted)).replace("{m}", String(report.totals.orders))}
          </p>
        </>
      )}
    </div>
  );
}
