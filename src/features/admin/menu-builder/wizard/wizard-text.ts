import type { PdfLanguage } from "@/types/pdf-menu";
import { CONTINUATION_SUFFIX, sourceCategoryId } from "@/lib/pdf-menu/presentation";

/**
 * Category names for the layout and design steps, in the interface language (like steps 1–2).
 * A part of a split category ("<id>__p2", …) reads "<name> — continued", in the same words the printed menu uses.
 */
export function wizardCategoryNames(
  interfaceNames: Record<string, string>,
  ids: string[],
  language: PdfLanguage
): Record<string, string> {
  const map: Record<string, string> = { ...interfaceNames };
  for (const id of ids) {
    const source = sourceCategoryId(id);
    const base = interfaceNames[source] ?? map[id] ?? source;
    map[id] = id !== source ? `${base} — ${CONTINUATION_SUFFIX[language]}` : base;
  }
  return map;
}

/** "{count} products" → "12 products". Unknown placeholders stay as they are. */
export function fillText(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

/** Each language in its own name and direction, for the menu-language picker. */
export const MENU_LANGUAGE_OPTIONS: { id: PdfLanguage; label: string; dir: "rtl" | "ltr" }[] = [
  { id: "he", label: "עברית", dir: "rtl" },
  { id: "ar", label: "العربية", dir: "rtl" },
  { id: "en", label: "English", dir: "ltr" },
];
