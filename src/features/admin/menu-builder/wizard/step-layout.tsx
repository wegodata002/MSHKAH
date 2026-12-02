"use client";

import { useState } from "react";
import { Sparkles, Hand, ChevronUp, ChevronDown, X, Undo2, Combine, Split, RotateCcw } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { cn } from "@/lib/utils";
import { isContinuationCategoryId, sourceCategoryId } from "@/lib/pdf-menu/presentation";
import { AdminModal, AdminModalBody, AdminModalFooter, AdminModalHeader, AdminModalTitle } from "@/features/admin/components/admin-modal";
import { partBefore } from "@/lib/pdf-menu/layout-edits";
import { fillText } from "./wizard-text";
import type { ArrangeMode, PdfMenuPageSlot, PdfPageSize } from "@/types/pdf-menu";

interface StepLayoutProps {
  layoutMode: ArrangeMode;
  onLayoutMode: (mode: ArrangeMode) => void;
  pageOrder: PdfMenuPageSlot[];
  categoryNames: Record<string, string>;
  categoryCount: number;
  /** Every part of the selected categories, in menu order (also the ones taken off the pages). */
  partIds: string[];
  hiddenPartIds: string[];
  /** Part id → the "continued" parts joined into it (for "split again"). */
  joinedInto: Record<string, string[]>;
  categorySizes: Record<string, PdfPageSize>;
  /** Category id → share of a page (%) it really takes (for a size it cannot fit). */
  sizeTaken?: Record<string, number>;
  onCategorySize: (categoryId: string, size: PdfPageSize) => void;
  onMovePage: (index: number, dir: -1 | 1) => void;
  /** `toPage` = pageOrder.length puts the part on a new page at the end. */
  onMoveCategory: (fromPage: number, categoryId: string, toPage: number) => void;
  onHidePart: (partId: string) => void;
  onRestorePart: (partId: string) => void;
  onMergePart: (partId: string) => void;
  onSplitPart: (partIds: string[]) => void;
  onReset: () => void;
}

const SIZES: PdfPageSize[] = ["AUTO", "QUARTER", "HALF", "THREE_QUARTERS", "FULL"];
const SIZE_SHARE: Record<string, number> = { QUARTER: 25, HALF: 50, THREE_QUARTERS: 75, FULL: 100 };
const SHARE_SIZE: Record<number, PdfPageSize> = { 25: "QUARTER", 50: "HALF", 75: "THREE_QUARTERS", 100: "FULL" };

const chipButton =
  "grid h-7 w-7 shrink-0 place-items-center rounded-full text-coffee/55 hover:bg-[#FFF0E8] hover:text-[#9B4B5A] focus-visible:outline-2 focus-visible:outline-[#E8A87C]";

export function StepLayout({
  layoutMode,
  onLayoutMode,
  pageOrder,
  categoryNames,
  categoryCount,
  partIds,
  hiddenPartIds,
  joinedInto,
  categorySizes,
  sizeTaken = {},
  onCategorySize,
  onMovePage,
  onMoveCategory,
  onHidePart,
  onRestorePart,
  onMergePart,
  onSplitPart,
  onReset,
}: StepLayoutProps) {
  const { t, locale } = useLocale();
  const [confirmReset, setConfirmReset] = useState(false);
  const hidden = new Set(hiddenPartIds);
  // Pages as the menu shows them: parts taken off are not drawn, and a page left empty is skipped.
  const pages = pageOrder
    .map((page, index) => ({ page, index, ids: page.categoryIds.filter((id) => !hidden.has(id)) }))
    .filter((p) => p.ids.length > 0);
  const removed = partIds.filter((id) => hidden.has(id));
  const sources = [...new Set(partIds.map(sourceCategoryId))];
  const name = (id: string) => categoryNames[id] ?? id;

  return (
    <div>
      <h2 className="text-2xl font-bold text-dark-brown">{t("admin.pdfMenu.layout.title")}</h2>
      <p className="mt-1 text-sm text-coffee/55">{t("admin.pdfMenu.layout.hint")}</p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onLayoutMode("auto")}
          className={cn(
            "rounded-2xl border bg-warm-white p-5 text-start shadow-sm",
            layoutMode === "auto" ? "border-[#E8A87C] ring-2 ring-[#E8A87C]/30" : "border-beige-dark/15"
          )}
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[#E07A5F]" />
            <span className="font-bold text-dark-brown">{t("admin.pdfMenu.layout.auto")}</span>
            <span className="rounded-full bg-[#E8A87C]/20 px-2 py-0.5 text-[10px] font-bold text-[#9B4B5A]">{t("admin.pdfMenu.recommended")}</span>
          </div>
          <p className="mt-2 text-sm text-coffee/55">{t("admin.pdfMenu.layout.autoHint")}</p>
        </button>
        <button
          type="button"
          onClick={() => onLayoutMode("manual")}
          className={cn(
            "rounded-2xl border bg-warm-white p-5 text-start shadow-sm",
            layoutMode === "manual" ? "border-[#E8A87C] ring-2 ring-[#E8A87C]/30" : "border-beige-dark/15"
          )}
        >
          <div className="flex items-center gap-2">
            <Hand className="h-5 w-5 text-coffee/60" />
            <span className="font-bold text-dark-brown">{t("admin.pdfMenu.layout.manual")}</span>
          </div>
          <p className="mt-2 text-sm text-coffee/55">{t("admin.pdfMenu.layout.manualHint")}</p>
        </button>
      </div>

      {(pages.length > 0 || removed.length > 0) && (
        <div className="mt-6 rounded-2xl border border-beige-dark/15 bg-warm-white p-4 shadow-sm" data-layout-pages>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-dark-brown">
              {fillText(t("admin.pdfMenu.layout.summary"), { categories: categoryCount, pages: pages.length })}
            </p>
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-beige-dark/20 bg-[#FFF8F3] px-3 text-xs font-semibold text-coffee hover:border-[#E8A87C]"
              data-layout-reset
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t("admin.pdfMenu.layout.reset")}
            </button>
          </div>
          <div className="mt-3 space-y-3">
            {pages.map(({ page, index, ids }, position) => (
              <div
                key={page.id}
                className="rounded-xl bg-[#FFF5F0] p-3"
                data-layout-page={position + 1}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const payload = e.dataTransfer.getData("text/plain");
                  if (!payload) return;
                  const [from, categoryId] = payload.split(":");
                  if (!categoryId) return;
                  onMoveCategory(Number(from), categoryId, index);
                }}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-[#9B4B5A]">{fillText(t("admin.pdfMenu.page"), { n: position + 1 })}</span>
                  <div className="flex gap-1">
                    <button type="button" className="rounded-lg bg-warm-white p-1 disabled:opacity-30" aria-label={t("admin.pdfMenu.moveUp")} disabled={position === 0} onClick={() => onMovePage(index, -1)}>
                      <ChevronUp className="h-4 w-4" />
                    </button>
                    <button type="button" className="rounded-lg bg-warm-white p-1 disabled:opacity-30" aria-label={t("admin.pdfMenu.moveDown")} disabled={position === pages.length - 1} onClick={() => onMovePage(index, 1)}>
                      <ChevronDown className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ids.map((id) => {
                    const joined = joinedInto[id] ?? [];
                    return (
                      <span
                        key={id}
                        draggable
                        data-layout-part={id}
                        onDragStart={(e) => e.dataTransfer.setData("text/plain", `${index}:${id}`)}
                        className="inline-flex max-w-full cursor-grab flex-wrap items-center gap-1 rounded-full bg-warm-white py-0.5 ps-3 pe-1 text-xs font-semibold text-dark-brown shadow-sm"
                      >
                        <span className="min-w-0 truncate">{name(id)}</span>
                        {joined.length > 0 && (
                          <span className="rounded-full bg-[#E8A87C]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#9B4B5A]">{t("admin.pdfMenu.layout.joined")}</span>
                        )}
                        <select
                          className="max-w-[8.5rem] bg-transparent text-[11px] text-coffee/60"
                          aria-label={fillText(t("admin.pdfMenu.layout.moveNamed"), { name: name(id) })}
                          value={index}
                          onChange={(e) => onMoveCategory(index, id, Number(e.target.value))}
                          data-layout-move={id}
                        >
                          {pages.map((p, i) => (
                            <option key={p.page.id} value={p.index}>
                              {fillText(t("admin.pdfMenu.moveToPageN"), { n: i + 1 })}
                            </option>
                          ))}
                          <option value={pageOrder.length}>{t("admin.pdfMenu.moveToNewPage")}</option>
                        </select>
                        {/* Join only into a part that is on the pages (else its products would vanish with it). */}
                        {isContinuationCategoryId(id) && !hidden.has(partBefore(partIds, id) ?? "") && (
                          <button
                            type="button"
                            className={chipButton}
                            title={t("admin.pdfMenu.layout.merge")}
                            aria-label={fillText(t("admin.pdfMenu.layout.mergeNamed"), { name: name(id) })}
                            onClick={() => onMergePart(id)}
                            data-layout-merge={id}
                          >
                            <Combine className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {joined.length > 0 && (
                          <button
                            type="button"
                            className={chipButton}
                            title={t("admin.pdfMenu.layout.split")}
                            aria-label={fillText(t("admin.pdfMenu.layout.splitNamed"), { name: name(id) })}
                            onClick={() => onSplitPart(joined)}
                            data-layout-split={id}
                          >
                            <Split className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          className={chipButton}
                          title={t("admin.pdfMenu.layout.remove")}
                          aria-label={fillText(t("admin.pdfMenu.layout.removeNamed"), { name: name(id) })}
                          onClick={() => onHidePart(id)}
                          data-layout-remove={id}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {Object.keys(joinedInto).length > 0 && <p className="mt-3 text-xs text-coffee/50">{t("admin.pdfMenu.layout.mergeHint")}</p>}

          {removed.length > 0 && (
            <div className="mt-4 rounded-xl border border-dashed border-beige-dark/30 p-3" data-layout-removed>
              <p className="text-xs font-bold text-coffee/70">{t("admin.pdfMenu.layout.removed")}</p>
              <p className="mt-0.5 text-[11px] text-coffee/50">{t("admin.pdfMenu.layout.removedHint")}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {removed.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full bg-[#FFF8F3] py-0.5 ps-3 pe-1 text-xs font-semibold text-coffee/60">
                    <span className="line-through decoration-coffee/30">{name(id)}</span>
                    <button
                      type="button"
                      className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-[#9B4B5A] hover:bg-[#FFF0E8]"
                      aria-label={fillText(t("admin.pdfMenu.layout.restoreNamed"), { name: name(id) })}
                      onClick={() => onRestorePart(id)}
                      data-layout-restore={id}
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      {t("admin.pdfMenu.layout.restore")}
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <details className="mt-5 rounded-2xl border border-beige-dark/15 bg-warm-white p-4">
        <summary className="cursor-pointer text-sm font-semibold text-coffee/70">{t("admin.pdfMenu.advanced")}</summary>
        <p className="mt-2 text-xs text-coffee/45">{t("admin.pdfMenu.layout.sizesHint")}</p>
        <p className="mt-1 text-xs text-coffee/45">{t("admin.pdfMenu.layout.sizesSplitHint")}</p>
        <div className="mt-3 space-y-2">
          {sources.map((id) => {
            const chosen = categorySizes[id] ?? "AUTO";
            const taken = sizeTaken[id];
            const tooSmall = chosen !== "AUTO" && chosen !== "FULL" && taken !== undefined && taken > SIZE_SHARE[chosen];
            return (
              <div key={id}>
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium text-dark-brown">{name(id)}</span>
                  <select
                    className="rounded-xl border border-beige-dark/20 bg-[#FFF8F3] px-2 py-1 text-xs"
                    value={chosen}
                    onChange={(e) => onCategorySize(id, e.target.value as PdfPageSize)}
                    data-layout-size={id}
                  >
                    {SIZES.map((s) => (
                      <option key={s} value={s}>
                        {t(`admin.pdfMenu.size.${s}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {tooSmall && (
                  <p className="mt-1 text-xs text-amber-800" data-layout-size-note={id}>
                    {fillText(t("admin.pdfMenu.layout.sizeTooSmall"), { size: t(`admin.pdfMenu.size.${SHARE_SIZE[taken] ?? "FULL"}`) })}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </details>

      <AdminModal open={confirmReset} onOpenChange={setConfirmReset} size="sm">
        <AdminModalHeader onClose={() => setConfirmReset(false)}>
          <AdminModalTitle>{t("admin.pdfMenu.layout.resetTitle")}</AdminModalTitle>
        </AdminModalHeader>
        <AdminModalBody>
          <p className="text-sm text-coffee/80 dark:text-ivory/80" data-layout-reset-body lang={locale}>
            {t("admin.pdfMenu.layout.resetBody")}
          </p>
        </AdminModalBody>
        <AdminModalFooter>
          <button
            type="button"
            onClick={() => setConfirmReset(false)}
            className="h-10 rounded-xl px-4 text-sm font-semibold text-coffee dark:text-ivory/80"
          >
            {t("admin.pdfMenu.layout.resetCancel")}
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmReset(false);
              onReset();
            }}
            className="h-10 rounded-xl bg-[#E8A87C] px-4 text-sm font-bold text-espresso hover:bg-[#de9a6c]"
            data-layout-reset-confirm
          >
            {t("admin.pdfMenu.layout.resetConfirm")}
          </button>
        </AdminModalFooter>
      </AdminModal>
    </div>
  );
}
