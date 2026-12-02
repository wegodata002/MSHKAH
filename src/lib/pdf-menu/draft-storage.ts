import {
  DEFAULT_PDF_DRAFT,
  type PdfMenuDraft,
  type PdfMenuPageSlot,
  type PdfPageSize,
  type PageTemplateId,
  type WizardStep,
} from "@/types/pdf-menu";
import { MENU_LANGUAGES } from "@/lib/pdf-menu/menu-language";

const KEY = "mishkat-pdf-menu-draft";

const SIZES: PdfPageSize[] = ["AUTO", "QUARTER", "HALF", "THREE_QUARTERS", "FULL"];
const TEMPLATES: PageTemplateId[] = ["cover", "minimal", "image-focus", "elegant", "split", "two-categories", "full-background", "promo"];

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : []);
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback);

function pageOrderOf(v: unknown): PdfMenuPageSlot[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(isObject)
    .map((slot) => ({ id: str(slot.id, ""), categoryIds: strings(slot.categoryIds) }))
    .filter((slot) => slot.id && slot.categoryIds.length > 0);
}

function recordOf<T extends string>(v: unknown, allowed: readonly T[]): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isObject(v)) return out;
  for (const [k, value] of Object.entries(v)) {
    if (typeof value === "string" && (allowed as readonly string[]).includes(value)) out[k] = value as T;
  }
  return out;
}

/**
 * A saved draft as the wizard uses it: every field this version knows, each one checked. A draft
 * saved by an older version keeps all it had (categories, products, order, design) and gets the
 * new fields' defaults (text size normal, cropped pictures, nothing removed or joined). A broken
 * field falls back to its default alone instead of throwing the whole draft away.
 */
export function normalizePdfDraft(parsed: unknown): PdfMenuDraft {
  const d = DEFAULT_PDF_DRAFT;
  if (!isObject(parsed)) return { ...d, customColors: { ...d.customColors } };
  const colors = isObject(parsed.customColors) ? parsed.customColors : {};
  const step = Number(parsed.currentStep);
  const language = parsed.menuLanguage;
  return {
    selectedCategoryIds: strings(parsed.selectedCategoryIds),
    excludedProductIds: strings(parsed.excludedProductIds),
    layoutMode: parsed.layoutMode === "manual" ? "manual" : "auto",
    pageOrder: pageOrderOf(parsed.pageOrder),
    templateId: TEMPLATES.includes(parsed.templateId as PageTemplateId) && parsed.templateId !== "cover" ? (parsed.templateId as PageTemplateId) : d.templateId,
    colorThemeId: str(parsed.colorThemeId, d.colorThemeId) || d.colorThemeId,
    customColors: {
      primary: str(colors.primary, d.customColors.primary),
      secondary: str(colors.secondary, d.customColors.secondary),
      background: str(colors.background, d.customColors.background),
      text: str(colors.text, d.customColors.text),
      accent: str(colors.accent, d.customColors.accent),
    },
    showLogo: bool(parsed.showLogo, d.showLogo),
    showCover: bool(parsed.showCover, d.showCover),
    showQr: bool(parsed.showQr, d.showQr),
    currentStep: ([1, 2, 3, 4, 5] as number[]).includes(step) ? (step as WizardStep) : d.currentStep,
    categorySizes: recordOf(parsed.categorySizes, SIZES),
    logoOverrideUrl: str(parsed.logoOverrideUrl, d.logoOverrideUrl),
    pageTemplateOverrides: recordOf(parsed.pageTemplateOverrides, TEMPLATES),
    menuLanguage: typeof language === "string" && (MENU_LANGUAGES as string[]).includes(language) ? (language as PdfMenuDraft["menuLanguage"]) : null,
    fontScale: parsed.fontScale === "sm" || parsed.fontScale === "lg" ? parsed.fontScale : "md",
    imageFit: parsed.imageFit === "contain" ? "contain" : "cover",
    hiddenPartIds: strings(parsed.hiddenPartIds),
    mergedPartIds: strings(parsed.mergedPartIds),
  };
}

export function loadPdfDraft(): PdfMenuDraft {
  if (typeof window === "undefined") return normalizePdfDraft(null);
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return normalizePdfDraft(null);
    return normalizePdfDraft(JSON.parse(raw));
  } catch {
    return normalizePdfDraft(null);
  }
}

export function savePdfDraft(draft: PdfMenuDraft): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    /* storage full or blocked: the wizard keeps working, only autosave is skipped */
  }
}
