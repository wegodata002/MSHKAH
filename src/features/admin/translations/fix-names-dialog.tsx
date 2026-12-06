"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  AdminModal,
  AdminModalBody,
  AdminModalFooter,
  AdminModalHeader,
  AdminModalTitle,
} from "@/features/admin/components/admin-modal";
import { useT } from "@/components/providers/locale-provider";
import { translateDirected } from "@/lib/admin/translate-text";
import { glossaryLookup } from "@/lib/admin/coffee-glossary";
import {
  buildFixPatches,
  buildFixRows,
  changedLangs,
  FIX_LANGS,
  translationGroups,
  type CategoryNamePatch,
  type FixDraft,
  type FixKind,
  type FixRow,
  type ProductNamePatch,
} from "@/lib/admin/fix-names-rows";
import type { TextLang } from "@/lib/i18n/text-script";
import { cn } from "@/lib/utils";
import type { Category, Product } from "@/types";

type Phase = "translating" | "review" | "saving" | "done";

export type FixPatches = ReturnType<typeof buildFixPatches>;

const TABS: FixKind[] = ["productName", "productDescription", "categoryName"];
const DIR: Record<TextLang, "rtl" | "ltr"> = { he: "rtl", ar: "rtl", en: "ltr" };

interface FixNamesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  categories: Category[];
  /** The tab the window opens on (the categories page opens on categories). */
  initialTab?: FixKind;
  onSave: (patches: FixPatches) => Promise<{ saved: number; failed: number }>;
}

/**
 * "Fix and translate all products": Arabic found in the Hebrew field moves to the Arabic field, what
 * is missing is translated (Gemini, MyMemory as backup; coffee names by the known name), and nothing
 * is written until the person saves — only ticked rows, only the cells that changed.
 */
export function FixNamesDialog({ open, onOpenChange, products, categories, initialTab = "productName", onSave }: FixNamesDialogProps) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("translating");
  const [tab, setTab] = useState<FixKind>(initialTab);
  const [showAll, setShowAll] = useState(false);
  const [rows, setRows] = useState<FixRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, FixDraft>>({});
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<{ saved: number; failed: number } | null>(null);
  const runId = useRef(0);

  // Taken once per opening (the lists may refresh while the window is open).
  useEffect(() => {
    if (!open) return;
    const id = ++runId.current;
    const planned = buildFixRows(products, categories);
    setTab(initialTab);
    setShowAll(false);
    setNotice(null);
    setResult(null);
    setRows(planned);

    // Coffee names first, from the list (no request); the rest is translated.
    const values: Record<string, FixDraft> = {};
    const toTranslate: FixRow[] = [];
    for (const row of planned) {
      const next = { ...row.proposed };
      const known = row.source ? glossaryLookup(row.source.text) : null;
      const still = known ? [] : row.need;
      if (known) for (const lang of row.need) next[lang] = known[lang];
      values[row.key] = { values: next, approved: changedLangs(row, next).length > 0 };
      if (still.length) toTranslate.push(row);
    }
    setDrafts(values);
    const groups = translationGroups(toTranslate);
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    if (total === 0) {
      setPhase("review");
      return;
    }
    setPhase("translating");
    setProgress({ done: 0, total });
    void (async () => {
      let failed = 0;
      let denied = false;
      let done = 0;
      const found = new Map<string, Partial<Record<TextLang, string | null>>>();
      for (const group of groups) {
        const res = await translateDirected(group.items, { from: group.from, to: group.to }, (n) => {
          done += n;
          if (runId.current === id) setProgress({ done, total });
        });
        res.results.forEach((value, key) => found.set(key, value));
        failed += res.failed;
        if (res.denied) {
          denied = true;
          break;
        }
      }
      if (runId.current !== id) return;
      setDrafts((prev) => {
        const next = { ...prev };
        for (const row of toTranslate) {
          const hit = found.get(row.key);
          const filled = { ...prev[row.key].values };
          for (const lang of row.need) if (!filled[lang] && hit?.[lang]) filled[lang] = hit[lang]!;
          next[row.key] = { values: filled, approved: changedLangs(row, filled).length > 0 };
        }
        return next;
      });
      if (denied) setNotice(t("admin.bulkTranslate.denied"));
      else if (failed > 0) setNotice(t("admin.bulkTranslate.someFailed").replace("{count}", String(failed)));
      setPhase("review");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // "Show all": every product / category, also those with nothing to fix (to correct any cell by hand).
  const toggleShowAll = (value: boolean) => {
    setShowAll(value);
    const all = buildFixRows(products, categories, { showAll: true });
    const keep = new Set(rows.filter((r) => r.need.length || r.moved.length).map((r) => r.key));
    const next = value ? [...rows, ...all.filter((r) => !rows.some((x) => x.key === r.key))] : rows.filter((r) => keep.has(r.key));
    setRows(next);
    setDrafts((prev) => {
      const out = { ...prev };
      for (const row of next) if (!out[row.key]) out[row.key] = { values: { ...row.proposed }, approved: false };
      return out;
    });
  };

  const order = useMemo(() => new Map(buildFixRows(products, categories, { showAll: true }).map((r, i) => [r.key, i])), [products, categories]);
  const shown = useMemo(
    () => rows.filter((r) => r.kind === tab).sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0)),
    [order, rows, tab]
  );
  const patches = useMemo(() => buildFixPatches(rows, drafts), [rows, drafts]);
  const saveCount = useMemo(
    () => rows.filter((r) => drafts[r.key]?.approved && changedLangs(r, drafts[r.key].values).length > 0).length,
    [rows, drafts]
  );
  const counts = useMemo(() => Object.fromEntries(TABS.map((k) => [k, rows.filter((r) => r.kind === k).length])) as Record<FixKind, number>, [rows]);
  const allTicked = shown.length > 0 && shown.every((r) => drafts[r.key]?.approved);
  const editable = phase === "review";

  const edit = (key: string, lang: TextLang, value: string) =>
    setDrafts((prev) => ({ ...prev, [key]: { values: { ...prev[key].values, [lang]: value }, approved: true } }));
  const tick = (key: string, value: boolean) => setDrafts((prev) => ({ ...prev, [key]: { ...prev[key], approved: value } }));
  const tickShown = (value: boolean) =>
    setDrafts((prev) => {
      const out = { ...prev };
      for (const row of shown) out[row.key] = { ...out[row.key], approved: value };
      return out;
    });

  const save = async () => {
    if (phase !== "review" || saveCount === 0) return;
    setPhase("saving");
    const res = await onSave(patches);
    setResult(res);
    setPhase("done");
  };

  const close = () => {
    if (phase === "saving") return;
    runId.current++;
    onOpenChange(false);
  };

  const langLabel = (lang: TextLang) => t(`admin.fixNames.col.${lang}`);

  const cell = (row: FixRow, lang: TextLang) => {
    const value = drafts[row.key]?.values[lang] ?? "";
    const changed = value.trim() !== "" && value.trim() !== row.current[lang];
    const missing = !value.trim();
    const common = {
      dir: DIR[lang],
      value,
      disabled: !editable,
      "aria-label": `${langLabel(lang)} — ${row.label}`,
      placeholder: langLabel(lang),
      "data-fix-cell": `${row.key}:${lang}`,
      "data-changed": changed ? "yes" : undefined,
      className: cn(
        "rounded-lg text-sm",
        changed && "border-amber-400 bg-amber-50 dark:border-amber-400/60 dark:bg-amber-500/10",
        missing && "border-red-400 dark:border-red-400/70"
      ),
    } as const;
    return row.kind === "productDescription" ? (
      <Textarea rows={2} {...common} onChange={(e) => edit(row.key, lang, e.target.value)} />
    ) : (
      <Input {...common} className={cn("h-9", common.className)} onChange={(e) => edit(row.key, lang, e.target.value)} />
    );
  };

  return (
    <AdminModal open={open} onOpenChange={(v) => (v ? onOpenChange(true) : close())} size="xl" preventOverlayClose>
      <div className="flex min-h-0 flex-1 flex-col" data-fix-names>
        <AdminModalHeader onClose={close}>
          <AdminModalTitle className="text-start">{t("admin.fixNames.title")}</AdminModalTitle>
        </AdminModalHeader>
        <AdminModalBody className="space-y-3">
          {phase === "translating" && (
            <p className="flex items-center gap-2 text-sm text-turquoise" role="status">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("admin.bulkTranslate.progress").replace("{done}", String(progress.done)).replace("{total}", String(progress.total))}
            </p>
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
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{notice}</p>
          )}
          {phase !== "done" && (
            <>
              <p className="text-xs text-coffee/60">{t("admin.fixNames.hint")}</p>
              <div className="flex flex-wrap items-center gap-2">
                <div role="tablist" aria-label={t("admin.fixNames.title")} className="flex flex-wrap gap-1">
                  {TABS.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      role="tab"
                      aria-selected={tab === kind}
                      onClick={() => setTab(kind)}
                      data-fix-tab={kind}
                      className={cn(
                        "min-h-9 rounded-full px-3 text-sm font-semibold",
                        tab === kind ? "bg-turquoise text-ivory" : "bg-beige/50 text-coffee dark:bg-white/10 dark:text-stone-200"
                      )}
                    >
                      {t(`admin.fixNames.tab.${kind}`)} ({counts[kind] ?? 0})
                    </button>
                  ))}
                </div>
                <label className="ms-auto flex items-center gap-2 text-xs text-coffee/70">
                  <input type="checkbox" checked={showAll} disabled={!editable} onChange={(e) => toggleShowAll(e.target.checked)} data-fix-show-all />
                  {t("admin.fixNames.showAll")}
                </label>
              </div>

              {shown.length === 0 && phase === "review" ? (
                <p className="py-8 text-center text-sm text-coffee/60" data-fix-empty>
                  {t("admin.fixNames.nothing")}
                </p>
              ) : (
                <>
                  <div className="hidden grid-cols-[1.1fr_1fr_1fr_1fr_auto] gap-2 px-1 text-xs font-semibold text-coffee/55 md:grid">
                    <span>{t("admin.fixNames.col.current")}</span>
                    {FIX_LANGS.map((lang) => (
                      <span key={lang}>{langLabel(lang)}</span>
                    ))}
                    <input
                      type="checkbox"
                      checked={allTicked}
                      disabled={!editable}
                      onChange={(e) => tickShown(e.target.checked)}
                      aria-label={t("admin.bulkTranslate.tickAll")}
                      data-fix-tick-all
                    />
                  </div>
                  <ul className="space-y-2">
                    {shown.map((row) => (
                      <li
                        key={row.key}
                        data-fix-row={row.key}
                        className="grid gap-2 rounded-xl border border-beige-dark/15 p-2 dark:border-white/10 md:grid-cols-[1.1fr_1fr_1fr_1fr_auto] md:items-start"
                      >
                        <div className="min-w-0 text-xs">
                          <p className="truncate text-sm font-semibold text-dark-brown" dir="auto">
                            {row.label || "—"}
                          </p>
                          {FIX_LANGS.map((lang) => (
                            <p key={lang} className="truncate text-coffee/55" dir="auto">
                              <span className="font-semibold">{langLabel(lang)}:</span> {row.current[lang] || "—"}
                            </p>
                          ))}
                          {row.moved.map((m) => (
                            <p key={`${m.from}-${m.to}`} className="mt-1 inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-500/15 dark:text-sky-200" data-fix-moved>
                              <ArrowLeftRight className="h-3 w-3" />
                              {t("admin.fixNames.moved").replace("{from}", langLabel(m.from)).replace("{to}", langLabel(m.to))}
                            </p>
                          ))}
                        </div>
                        {FIX_LANGS.map((lang) => (
                          <label key={lang} className="block">
                            <span className="mb-0.5 block text-[11px] font-semibold text-coffee/55 md:hidden">{langLabel(lang)}</span>
                            {cell(row, lang)}
                          </label>
                        ))}
                        <label className="flex items-center gap-2 text-xs text-coffee/60 md:pt-2">
                          <input
                            type="checkbox"
                            checked={drafts[row.key]?.approved ?? false}
                            disabled={!editable}
                            onChange={(e) => tick(row.key, e.target.checked)}
                            aria-label={`${t("admin.bulkTranslate.approve")} — ${row.label}`}
                            data-fix-tick={row.key}
                          />
                          <span className="md:hidden">{t("admin.bulkTranslate.approve")}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </AdminModalBody>
        <AdminModalFooter>
          <Button type="button" variant="outline" className="rounded-xl" disabled={phase === "saving"} onClick={close}>
            {phase === "done" ? t("admin.bulkTranslate.close") : t("admin.action.cancel")}
          </Button>
          {phase !== "done" && (
            <Button type="button" className="rounded-xl" disabled={phase !== "review" || saveCount === 0} onClick={() => void save()} data-fix-save>
              {phase === "saving" ? <Loader2 className="h-4 w-4 animate-spin" /> : t("admin.bulkTranslate.saveApproved").replace("{count}", String(saveCount))}
            </Button>
          )}
        </AdminModalFooter>
      </div>
    </AdminModal>
  );
}

/** Product and category writes, one at a time; existing services (the same writes the edit forms make). */
export async function saveFixPatches(
  patches: FixPatches,
  write: {
    product: (id: string, patch: ProductNamePatch) => Promise<{ success: boolean }>;
    category: (id: string, patch: CategoryNamePatch) => Promise<{ success: boolean }>;
  }
): Promise<{ saved: number; failed: number }> {
  let saved = 0;
  let failed = 0;
  for (const { id, patch } of patches.products) ((await write.product(id, patch)).success ? saved++ : failed++);
  for (const { id, patch } of patches.categories) ((await write.category(id, patch)).success ? saved++ : failed++);
  return { saved, failed };
}
