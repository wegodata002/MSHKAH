import type { PdfDirection, PdfLanguage, PdfMenuDraft } from "@/types/pdf-menu";

export const MENU_LANGUAGES: PdfLanguage[] = ["he", "ar", "en"];

/** English reads left to right; Hebrew and Arabic right to left. */
export function menuDirection(language: PdfLanguage): PdfDirection {
  return language === "en" ? "ltr" : "rtl";
}

/** The menu's language: the one picked in the wizard, else the admin's interface language. */
export function resolveMenuLanguage(draft: Pick<PdfMenuDraft, "menuLanguage">, interfaceLanguage: PdfLanguage): PdfLanguage {
  const picked = draft.menuLanguage;
  return picked && MENU_LANGUAGES.includes(picked) ? picked : interfaceLanguage;
}

/** Words the printed menu adds itself, in the menu's language (not the admin's). */
export const MENU_TEXTS: Record<PdfLanguage, { templateName: string; coverSubtitle: string; scanToOrder: string; emptyPage: string }> = {
  he: { templateName: "תפריט PDF", coverSubtitle: "התפריט", scanToOrder: "סרקו להזמנה", emptyPage: "עמוד ריק" },
  ar: { templateName: "قائمة PDF", coverSubtitle: "القائمة", scanToOrder: "امسح للطلب", emptyPage: "صفحة فارغة" },
  en: { templateName: "PDF menu", coverSubtitle: "Menu", scanToOrder: "Scan to order", emptyPage: "Empty page" },
};

export function menuTexts(language: PdfLanguage | undefined | null) {
  return MENU_TEXTS[language && MENU_TEXTS[language] ? language : "ar"];
}

/** On-screen preview font per menu language (the PDF capture uses system fonts that cover all three). */
export const MENU_PREVIEW_FONTS: Record<PdfLanguage, string> = {
  ar: 'var(--font-cairo), var(--font-tajawal), "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif',
  he: 'var(--font-heebo), var(--font-assistant), "Segoe UI", Tahoma, Arial, sans-serif',
  en: 'var(--font-inter), "Segoe UI", Tahoma, Arial, sans-serif',
};
