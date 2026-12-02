"use client";

import { ImageIcon } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { cn } from "@/lib/utils";
import type { MenuFontScale, PageTemplateId, PdfLanguage, PdfMenuCustomColors, PdfMenuDraft } from "@/types/pdf-menu";
import type { PageTemplateDefinition } from "@/lib/pdf-menu/page-templates";
import { WIZARD_TEMPLATES } from "@/lib/pdf-menu/page-templates";
import { PDF_COLOR_THEMES } from "@/lib/pdf-menu/color-themes";
import { TemplateThumbnail } from "../template-thumbnail";
import { ImageUpload } from "@/features/admin/image-upload";
import { uploadSettingsImage } from "@/services/storageService";
import { SafeMenuImage } from "../safe-menu-image";
import { MENU_LANGUAGE_OPTIONS, fillText } from "./wizard-text";

interface StepDesignProps {
  draft: PdfMenuDraft;
  /** The language the printed menu is in now (picked, or the interface language). */
  menuLanguage: PdfLanguage;
  logoUrl: string;
  hasOrderUrl: boolean;
  categoryNames: Record<string, string>;
  onChange: (patch: Partial<PdfMenuDraft>) => void;
  onMenuLanguage: (language: PdfLanguage) => void;
}

const FONT_SCALES: MenuFontScale[] = ["sm", "md", "lg"];

function templateName(tmpl: PageTemplateDefinition, locale: string): string {
  return locale === "he" ? tmpl.nameHe : locale === "en" ? tmpl.nameEn : tmpl.nameAr;
}

export function StepDesign({ draft, menuLanguage, logoUrl, hasOrderUrl, categoryNames, onChange, onMenuLanguage }: StepDesignProps) {
  const { t, locale } = useLocale();
  return (
    <div>
      <h2 className="text-2xl font-bold text-dark-brown">{t("admin.pdfMenu.design.title")}</h2>
      <p className="mt-1 text-sm text-coffee/55">{t("admin.pdfMenu.design.hint")}</p>

      <div className="mt-5 rounded-2xl border border-beige-dark/15 bg-warm-white p-4" data-testid="pdf-menu-language">
        <p id="pdf-menu-language-label" className="text-sm font-bold text-dark-brown">{t("admin.pdfMenu.design.language")}</p>
        <p className="mt-0.5 text-xs text-coffee/50">{t("admin.pdfMenu.design.languageHint")}</p>
        <div role="radiogroup" aria-labelledby="pdf-menu-language-label" className="mt-3 flex flex-wrap gap-2">
          {MENU_LANGUAGE_OPTIONS.map((option) => {
            const on = menuLanguage === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={on}
                lang={option.id}
                dir={option.dir}
                onClick={() => onMenuLanguage(option.id)}
                className={cn(
                  "min-h-11 rounded-full border px-4 py-2 text-sm font-semibold",
                  on ? "border-[#E8A87C] bg-[#E8A87C] text-espresso" : "border-beige-dark/20 bg-[#FFF8F3] text-coffee"
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {WIZARD_TEMPLATES.map((tmpl) => (
          <button
            key={tmpl.id}
            type="button"
            onClick={() => onChange({ templateId: tmpl.id })}
            className={cn(
              "rounded-2xl border bg-warm-white p-2 text-start shadow-sm",
              draft.templateId === tmpl.id ? "border-[#E8A87C] ring-2 ring-[#E8A87C]/30" : "border-beige-dark/15"
            )}
          >
            <TemplateThumbnail templateId={tmpl.id} />
            <p className="mt-2 flex items-center gap-2 text-sm font-bold text-dark-brown">
              {templateName(tmpl, locale)}
              {tmpl.id === "elegant" && (
                <span className="rounded-full bg-[#E8A87C]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#9B4B5A]">{t("admin.pdfMenu.recommended")}</span>
              )}
            </p>
            <p className="line-clamp-2 text-[11px] text-coffee/50">{t(`admin.pdfMenu.template.${tmpl.id}.desc`)}</p>
          </button>
        ))}
      </div>

      {/* Right under the templates, where pictures are decided (was: low on the page, easy to miss). */}
      <div
        className={cn(
          "mt-4 flex items-start gap-3 rounded-2xl border p-4",
          draft.imageFit === "contain" ? "border-[#E8A87C] bg-[#FFF0E8]" : "border-beige-dark/15 bg-warm-white"
        )}
        data-design-image-fit
      >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E8A87C]/20 text-[#9B4B5A]">
          <ImageIcon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <Toggle
            label={t("admin.pdfMenu.design.imageWhole")}
            checked={draft.imageFit === "contain"}
            onChange={(v) => onChange({ imageFit: v ? "contain" : "cover" })}
          />
          <p className="mt-1 text-xs text-coffee/55">{t("admin.pdfMenu.design.imageWholeHint")}</p>
        </div>
      </div>

      <h3 className="mt-8 text-lg font-bold text-dark-brown">{t("admin.pdfMenu.design.colors")}</h3>
      <div className="mt-3 flex flex-wrap gap-2">
        {PDF_COLOR_THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            onClick={() => onChange({ colorThemeId: theme.id, customColors: theme.colors })}
            className={cn(
              "flex items-center gap-2 rounded-full border bg-warm-white px-3 py-2 text-xs font-semibold",
              draft.colorThemeId === theme.id ? "border-[#E8A87C] ring-2 ring-[#E8A87C]/25" : "border-beige-dark/15"
            )}
          >
            <span className="flex -space-x-1 rtl:space-x-reverse">
              {theme.swatches.map((c) => (
                <span key={c} className="h-4 w-4 rounded-full border border-white" style={{ background: c }} />
              ))}
            </span>
            {t(`admin.pdfMenu.theme.${theme.id}`)}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onChange({ colorThemeId: "custom" })}
          className={cn(
            "rounded-full border bg-warm-white px-3 py-2 text-xs font-semibold",
            draft.colorThemeId === "custom" ? "border-[#E8A87C] ring-2 ring-[#E8A87C]/25" : "border-beige-dark/15"
          )}
        >
          {t("admin.pdfMenu.design.custom")}
        </button>
      </div>

      {draft.colorThemeId === "custom" && (
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl bg-warm-white p-4 sm:grid-cols-5">
          {(
            [
              "primary",
              "secondary",
              "background",
              "text",
              "accent",
            ] as const
          ).map((key) => (
            <label key={key} className="text-xs text-coffee/60">
              {t(`admin.pdfMenu.color.${key}`)}
              <input
                type="color"
                className="mt-1 h-10 w-full cursor-pointer rounded-lg border"
                value={draft.customColors[key as keyof PdfMenuCustomColors]}
                onChange={(e) => onChange({ customColors: { ...draft.customColors, [key]: e.target.value } })}
              />
            </label>
          ))}
        </div>
      )}

      <div className="mt-6 space-y-4 rounded-2xl border border-beige-dark/15 bg-warm-white p-4" data-design-look>
        <div>
          <p id="pdf-menu-font-label" className="text-sm font-bold text-dark-brown">{t("admin.pdfMenu.design.fontSize")}</p>
          <p className="mt-0.5 text-xs text-coffee/50">{t("admin.pdfMenu.design.fontSizeHint")}</p>
          <div role="radiogroup" aria-labelledby="pdf-menu-font-label" className="mt-2 flex flex-wrap gap-2">
            {FONT_SCALES.map((scale) => {
              const on = draft.fontScale === scale;
              return (
                <button
                  key={scale}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onChange({ fontScale: scale })}
                  data-font-scale={scale}
                  className={cn(
                    "min-h-11 rounded-full border px-4 py-2 font-semibold",
                    scale === "sm" ? "text-xs" : scale === "lg" ? "text-base" : "text-sm",
                    on ? "border-[#E8A87C] bg-[#E8A87C] text-espresso" : "border-beige-dark/20 bg-[#FFF8F3] text-coffee"
                  )}
                >
                  {t(`admin.pdfMenu.design.font.${scale}`)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-6 space-y-4 rounded-2xl border border-beige-dark/15 bg-warm-white p-4">
        <div>
          <p className="mb-2 text-sm font-bold text-dark-brown">{t("admin.pdfMenu.design.logo")}</p>
          {logoUrl ? (
            <div className="mb-3 flex h-20 w-20 items-center justify-center overflow-hidden rounded-xl bg-[#FFF8F3]">
              <SafeMenuImage src={logoUrl} alt="" className="max-h-full max-w-full object-contain" style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
            </div>
          ) : (
            <ImageUpload
              compact
              value={draft.logoOverrideUrl}
              onChange={(url) => onChange({ logoOverrideUrl: url, showLogo: true })}
              onUpload={async (file, onProgress) => uploadSettingsImage(file, "logo", onProgress)}
            />
          )}
          <Toggle label={t("admin.pdfMenu.design.showLogo")} checked={draft.showLogo} onChange={(v) => onChange({ showLogo: v })} />
        </div>
        <Toggle label={t("admin.pdfMenu.design.showCover")} checked={draft.showCover} onChange={(v) => onChange({ showCover: v })} />
        <Toggle
          label={hasOrderUrl ? t("admin.pdfMenu.design.showQr") : t("admin.pdfMenu.design.showQrNoUrl")}
          checked={draft.showQr}
          onChange={(v) => onChange({ showQr: v })}
        />
      </div>

      <details className="mt-5 rounded-2xl border border-beige-dark/15 bg-warm-white p-4">
        <summary className="cursor-pointer text-sm font-semibold text-coffee/70">{t("admin.pdfMenu.advanced")}</summary>
        <p className="mt-2 text-xs text-coffee/45">{t("admin.pdfMenu.design.pageTemplateHint")}</p>
        <div className="mt-3 space-y-2">
          {draft.pageOrder.map((page, index) => (
            <label key={page.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-medium text-dark-brown">
                {fillText(t("admin.pdfMenu.page"), { n: index + 1 })} — {page.categoryIds.map((id) => categoryNames[id] ?? id).join(locale === "ar" ? "، " : ", ")}
              </span>
              <select
                className="rounded-xl border border-beige-dark/20 bg-[#FFF8F3] px-2 py-1 text-xs"
                value={draft.pageTemplateOverrides[page.id] ?? draft.templateId}
                onChange={(e) =>
                  onChange({
                    pageTemplateOverrides: {
                      ...draft.pageTemplateOverrides,
                      [page.id]: e.target.value as PageTemplateId,
                    },
                  })
                }
              >
                {WIZARD_TEMPLATES.map((tmpl) => (
                  <option key={tmpl.id} value={tmpl.id}>
                    {templateName(tmpl, locale)}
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

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between">
      <span className="text-sm text-dark-brown">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn("relative h-6 w-11 rounded-full", checked ? "bg-[#E8A87C]" : "bg-beige-dark/30")}
      >
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-warm-white shadow", checked ? "end-0.5" : "start-0.5")} />
      </button>
    </label>
  );
}
