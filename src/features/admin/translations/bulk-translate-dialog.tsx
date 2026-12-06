"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdminModal,
  AdminModalBody,
  AdminModalFooter,
  AdminModalHeader,
  AdminModalTitle,
} from "@/features/admin/components/admin-modal";
import { useT } from "@/components/providers/locale-provider";
import { translateBatch } from "@/lib/admin/translate-text";
import { cn } from "@/lib/utils";
import {
  collectApproved,
  type BulkTranslateApproved,
  type BulkTranslateDraft as Draft,
  type BulkTranslateRow,
} from "@/lib/admin/bulk-translate-rows";
type Phase = "translating" | "review" | "saving" | "done";

interface BulkTranslateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Rows with something missing, taken once when the window opens. */
  rows: BulkTranslateRow[];
  onSave: (approved: BulkTranslateApproved[]) => Promise<{ saved: number; failed: number }>;
}

export function BulkTranslateDialog({ open, onOpenChange, title, rows, onSave }: BulkTranslateDialogProps) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("translating");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<{ saved: number; failed: number } | null>(null);
  const runId = useRef(0);

  useEffect(() => {
    if (!open) return;
    const id = ++runId.current;
    setNotice(null);
    setResult(null);
    setDrafts(
      Object.fromEntries(
        rows.map((row) => [row.key, { ar: row.needAr ? "" : row.ar, en: row.needEn ? "" : row.en, approved: false }])
      )
    );
    if (rows.length === 0) {
      setPhase("review");
      return;
    }
    setPhase("translating");
    setProgress({ done: 0, total: rows.length });
    void translateBatch(
      rows.map((row) => ({ id: row.key, text: row.he })),
      (done, total) => {
        if (runId.current === id) setProgress({ done, total });
      }
    ).then(({ results, failed, denied }) => {
      if (runId.current !== id) return;
      setDrafts((prev) => {
        const next = { ...prev };
        for (const row of rows) {
          const hit = results.get(row.key);
          const ar = row.needAr ? hit?.ar ?? "" : prev[row.key].ar;
          const en = row.needEn ? hit?.en ?? "" : prev[row.key].en;
          const filled = (row.needAr && ar) || (row.needEn && en);
          next[row.key] = { ar, en, approved: Boolean(filled) };
        }
        return next;
      });
      if (denied) setNotice(t("admin.bulkTranslate.denied"));
      else if (failed > 0) setNotice(t("admin.bulkTranslate.someFailed").replace("{count}", String(failed)));
      setPhase("review");
    });
    // rows are taken once per opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const approved = useMemo(() => collectApproved(rows, drafts), [rows, drafts]);
  const allTicked = rows.length > 0 && rows.every((row) => drafts[row.key]?.approved);

  const edit = (key: string, side: "ar" | "en", value: string) => {
    setDrafts((prev) => ({ ...prev, [key]: { ...prev[key], [side]: value, approved: true } }));
  };
  const tick = (key: string, value: boolean) => {
    setDrafts((prev) => ({ ...prev, [key]: { ...prev[key], approved: value } }));
  };
  const tickAll = (value: boolean) => {
    setDrafts((prev) =>
      Object.fromEntries(Object.entries(prev).map(([key, d]) => [key, { ...d, approved: value }]))
    );
  };

  const save = async () => {
    if (phase !== "review" || approved.length === 0) return;
    setPhase("saving");
    const res = await onSave(approved);
    setResult(res);
    setPhase("done");
  };

  const close = () => {
    if (phase === "saving") return;
    runId.current++;
    onOpenChange(false);
  };

  const sideCell = (row: BulkTranslateRow, side: "ar" | "en") => {
    const need = side === "ar" ? row.needAr : row.needEn;
    const value = drafts[row.key]?.[side] ?? "";
    const label = side === "ar" ? t("admin.bulkTranslate.colAr") : t("admin.bulkTranslate.colEn");
    if (!need) {
      return (
        <p
          dir={side === "ar" ? "rtl" : "ltr"}
          className="rounded-lg bg-beige/30 px-3 py-2 text-sm text-coffee/55 dark:bg-white/5"
          title={t("admin.bulkTranslate.existing")}
        >
          <span className="sm:hidden text-xs text-coffee/45">{label}: </span>
          {value}
        </p>
      );
    }
    return (
      <Input
        dir={side === "ar" ? "rtl" : "ltr"}
        value={value}
        aria-label={`${label} — ${row.he}`}
        placeholder={label}
        disabled={phase !== "review"}
        onChange={(e) => edit(row.key, side, e.target.value)}
        className={cn("h-9 rounded-lg", !value && "border-amber-400")}
      />
    );
  };

  return (
    <AdminModal open={open} onOpenChange={(v) => (v ? onOpenChange(true) : close())} size="xl" preventOverlayClose>
      <div className="flex min-h-0 flex-1 flex-col">
        <AdminModalHeader onClose={close}>
          <AdminModalTitle className="text-start">{title}</AdminModalTitle>
        </AdminModalHeader>
        <AdminModalBody className="space-y-3">
          {phase === "translating" && (
            <p className="flex items-center gap-2 text-sm text-turquoise" role="status">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("admin.bulkTranslate.progress")
                .replace("{done}", String(progress.done))
                .replace("{total}", String(progress.total))}
            </p>
          )}
          {rows.length === 0 && phase === "review" && (
            <p className="py-8 text-center text-sm text-coffee/60">{t("admin.bulkTranslate.nothingMissing")}</p>
          )}
          {phase === "done" && result && (
            <p
              role="status"
              className={cn(
                "rounded-xl px-4 py-3 text-sm",
                result.failed ? "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200" : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
              )}
            >
              {t("admin.bulkTranslate.saved").replace("{count}", String(result.saved))}
              {result.failed > 0 && ` · ${t("admin.bulkTranslate.saveFailed").replace("{count}", String(result.failed))}`}
            </p>
          )}
          {notice && phase !== "done" && (
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              {notice}
            </p>
          )}
          {rows.length > 0 && phase !== "done" && (
            <>
              <p className="text-xs text-coffee/55">{t("admin.bulkTranslate.hint")}</p>
              <div className="hidden grid-cols-[1fr_1fr_1fr_auto] gap-2 px-1 text-xs font-semibold text-coffee/55 sm:grid">
                <span>{t("admin.bulkTranslate.colHe")}</span>
                <span>{t("admin.bulkTranslate.colAr")}</span>
                <span>{t("admin.bulkTranslate.colEn")}</span>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={allTicked}
                    disabled={phase !== "review"}
                    onChange={(e) => tickAll(e.target.checked)}
                    aria-label={t("admin.bulkTranslate.tickAll")}
                  />
                </label>
              </div>
              <ul className="space-y-2">
                {rows.map((row) => (
                  <li
                    key={row.key}
                    className="grid gap-2 rounded-xl border border-beige-dark/15 p-2 dark:border-white/10 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-center"
                  >
                    <div className="min-w-0">
                      {row.context && <p className="truncate text-[11px] text-coffee/45">{row.context}</p>}
                      <p dir="rtl" className="text-start text-sm font-medium">{row.he}</p>
                    </div>
                    {sideCell(row, "ar")}
                    {sideCell(row, "en")}
                    <label className="flex items-center gap-2 text-xs text-coffee/60">
                      <input
                        type="checkbox"
                        checked={drafts[row.key]?.approved ?? false}
                        disabled={phase !== "review"}
                        onChange={(e) => tick(row.key, e.target.checked)}
                        aria-label={`${t("admin.bulkTranslate.approve")} — ${row.he}`}
                      />
                      <span className="sm:hidden">{t("admin.bulkTranslate.approve")}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        </AdminModalBody>
        <AdminModalFooter>
          <Button type="button" variant="outline" className="rounded-xl" disabled={phase === "saving"} onClick={close}>
            {phase === "done" || rows.length === 0 ? t("admin.bulkTranslate.close") : t("admin.action.cancel")}
          </Button>
          {phase !== "done" && rows.length > 0 && (
            <Button
              type="button"
              className="rounded-xl"
              disabled={phase !== "review" || approved.length === 0}
              onClick={() => void save()}
            >
              {phase === "saving" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                t("admin.bulkTranslate.saveApproved").replace("{count}", String(approved.length))
              )}
            </Button>
          )}
        </AdminModalFooter>
      </div>
    </AdminModal>
  );
}
