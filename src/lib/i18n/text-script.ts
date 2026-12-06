/**
 * Which language a short menu text is written in, by its letters: Hebrew, Arabic or Latin (English).
 * Mixed text counts as the script with the most letters (an Arabic description with one Hebrew word
 * is Arabic). "none" = no letters (numbers, emoji).
 */

export type TextLang = "he" | "ar" | "en";

const HEBREW_LETTER = /[א-ת]/g;
const ARABIC_LETTER = /[ء-يٱ-ۓۺ-ۿ]/g;
const LATIN_LETTER = /[A-Za-zÀ-ɏ]/g;

export function letterCounts(text: string): { he: number; ar: number; en: number } {
  return {
    he: text.match(HEBREW_LETTER)?.length ?? 0,
    ar: text.match(ARABIC_LETTER)?.length ?? 0,
    en: text.match(LATIN_LETTER)?.length ?? 0,
  };
}

export function detectTextLang(text: string): TextLang | "none" {
  const c = letterCounts(text);
  if (c.he === 0 && c.ar === 0) return c.en > 0 ? "en" : "none";
  return c.he >= c.ar ? "he" : "ar";
}

/**
 * Whether `text` may stay in the `lang` field. Latin (a brand name: "Oreo") and no letters fit
 * everywhere; Hebrew does not fit the Arabic field and the other way round; English takes neither.
 */
export function fitsLangField(lang: TextLang, text: string): boolean {
  const found = detectTextLang(text);
  if (lang === "he") return found !== "ar";
  if (lang === "ar") return found !== "he";
  return found === "en" || found === "none";
}

/** A translation answer for `lang`: no letters of the other right-to-left language (English: neither). */
export function isCleanTranslation(lang: TextLang, text: string): boolean {
  const c = letterCounts(text);
  if (lang === "he") return c.ar === 0;
  if (lang === "ar") return c.he === 0;
  return c.he === 0 && c.ar === 0;
}
