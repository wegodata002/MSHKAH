"use client";

import { Sparkles, Hand, ChevronUp, ChevronDown } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { cn } from "@/lib/utils";
import { fillText } from "./wizard-text";
import type { ArrangeMode, PdfMenuPageSlot, PdfPageSize } from "@/types/pdf-menu";

interface StepLayoutProps {
  layoutMode: ArrangeMode;
  onLayoutMode: (mode: ArrangeMode) => void;
  pageOrder: PdfMenuPageSlot[];
  categoryNames: Record<string, string>;
  categoryCount: number;
  categorySizes: Record<string, PdfPageSize>;
  onCategorySize: (id: string, size: PdfPageSize) => void;
  onMovePage: (index: number, dir: -1 | 1) => void;
  onMoveCategory: (fromPage: number, categoryId: string, toPage: number) => void;
}

const SIZES: PdfPageSize[] = ["AUTO", "QUARTER", "HALF", "THREE_QUARTERS", "FULL"];

export function StepLayout({
  layoutMode,
  onLayoutMode,
  pageOrder,
  categoryNames,
  categoryCount,
  categorySizes,
  onCategorySize,
  onMovePage,
  onMoveCategory,
}: StepLayoutProps) {
  const { t } = useLocale();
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

      {pageOrder.length > 0 && (
        <div className="mt-6 rounded-2xl border border-beige-dark/15 bg-warm-white p-4 shadow-sm">
          <p className="text-sm font-semibold text-dark-brown">
            {fillText(t("admin.pdfMenu.layout.summary"), { categories: categoryCount, pages: pageOrder.length })}
          </p>
          <div className="mt-3 space-y-3">
            {pageOrder.map((page, index) => (
              <div
                key={page.id}
                className="rounded-xl bg-[#FFF5F0] p-3"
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
                  <span className="text-xs font-bold text-[#9B4B5A]">{fillText(t("admin.pdfMenu.page"), { n: index + 1 })}</span>
                  <div className="flex gap-1">
                    <button type="button" className="rounded-lg bg-warm-white p-1" aria-label={t("admin.pdfMenu.moveUp")} onClick={() => onMovePage(index, -1)}>
                      <ChevronUp className="h-4 w-4" />
                    </button>
                    <button type="button" className="rounded-lg bg-warm-white p-1" aria-label={t("admin.pdfMenu.moveDown")} onClick={() => onMovePage(index, 1)}>
                      <ChevronDown className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {page.categoryIds.map((id) => (
                    <span
                      key={id}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", `${index}:${id}`)}
                      className="inline-flex cursor-grab items-center gap-1 rounded-full bg-warm-white px-3 py-1 text-xs font-semibold text-dark-brown shadow-sm"
                    >
                      {categoryNames[id] ?? id}
                      {pageOrder.length > 1 && (
                        <select
                          className="bg-transparent text-[10px] text-coffee/50"
                          aria-label={t("admin.pdfMenu.moveToPage")}
                          value={index}
                          onChange={(e) => onMoveCategory(index, id, Number(e.target.value))}
                        >
                          {pageOrder.map((_, i) => (
                            <option key={i} value={i}>
                              {fillText(t("admin.pdfMenu.moveToPageN"), { n: i + 1 })}
                            </option>
                          ))}
                        </select>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <details className="mt-5 rounded-2xl border border-beige-dark/15 bg-warm-white p-4">
        <summary className="cursor-pointer text-sm font-semibold text-coffee/70">{t("admin.pdfMenu.advanced")}</summary>
        <p className="mt-2 text-xs text-coffee/45">{t("admin.pdfMenu.layout.sizesHint")}</p>
        <div className="mt-3 space-y-2">
          {pageOrder.flatMap((p) => p.categoryIds).map((id) => (
            <label key={id} className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-dark-brown">{categoryNames[id] ?? id}</span>
              <select
                className="rounded-xl border border-beige-dark/20 bg-[#FFF8F3] px-2 py-1 text-xs"
                value={categorySizes[id] ?? "AUTO"}
                onChange={(e) => onCategorySize(id, e.target.value as PdfPageSize)}
              >
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {t(`admin.pdfMenu.size.${s}`)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}
