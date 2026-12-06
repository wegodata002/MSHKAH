import type { TextLang } from "@/lib/i18n/text-script";

/**
 * Café drinks and pastries by the name they are known by in each language (not translated word by
 * word). Used in the translation prompt, and directly when a whole name is one of these.
 */
export const COFFEE_GLOSSARY: readonly Record<TextLang, string>[] = [
  { he: "אספרסו", ar: "إسبريسو", en: "Espresso" },
  { he: "דאבל אספרסו", ar: "إسبريسو دبل", en: "Double espresso" },
  { he: "אספרסו קצר", ar: "إسبريسو قصير", en: "Ristretto" },
  { he: "לאטה", ar: "لاتيه", en: "Latte" },
  { he: "קפוצ'ינו", ar: "كابتشينو", en: "Cappuccino" },
  { he: "אמריקנו", ar: "أمريكانو", en: "Americano" },
  { he: "מקיאטו", ar: "ماكياتو", en: "Macchiato" },
  { he: "לאטה מקיאטו", ar: "لاتيه ماكياتو", en: "Latte macchiato" },
  { he: "קורטדו", ar: "كورتادو", en: "Cortado" },
  { he: "פלאט וייט", ar: "فلات وايت", en: "Flat white" },
  { he: "מוקה", ar: "موكا", en: "Mocha" },
  { he: "אפוגטו", ar: "أفوغاتو", en: "Affogato" },
  { he: "צ'אי לאטה", ar: "شاي لاتيه", en: "Chai latte" },
  { he: "מאצ'ה לאטה", ar: "ماتشا لاتيه", en: "Matcha latte" },
  { he: "אייס לאטה", ar: "آيس لاتيه", en: "Iced latte" },
  { he: "אייס אמריקנו", ar: "آيس أمريكانو", en: "Iced americano" },
  { he: "אייס קפה", ar: "آيس كوفي", en: "Iced coffee" },
  { he: "פרפה", ar: "فرابيه", en: "Frappe" },
  { he: "קפה טורקי", ar: "قهوة تركية", en: "Turkish coffee" },
  { he: "שוקו חם", ar: "شوكولاتة ساخنة", en: "Hot chocolate" },
  { he: "טירמיסו", ar: "تيراميسو", en: "Tiramisu" },
  { he: "קרואסון", ar: "كرواسون", en: "Croissant" },
  { he: "וופל בלגי", ar: "وافل بلجيكي", en: "Belgian waffle" },
  { he: "פנקייק", ar: "بانكيك", en: "Pancake" },
];

/** Same word written a little differently: alef forms, ta marbuta, Hebrew geresh, case, spaces. */
export function normalizeTerm(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "") // Arabic vowel marks, tatweel
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[׳'"`’״]/g, "")
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ");
}

/** Common other spellings that mean the same entry. */
const VARIANTS: Record<string, string> = {
  [normalizeTerm("اسبرسو")]: "Espresso",
  [normalizeTerm("كابوتشينو")]: "Cappuccino",
  [normalizeTerm("كابتشينو")]: "Cappuccino",
  [normalizeTerm("امريكانو")]: "Americano",
  [normalizeTerm("קפוצינו")]: "Cappuccino",
  [normalizeTerm("אמריקאנו")]: "Americano",
  [normalizeTerm("לאטה מקיאטו")]: "Latte macchiato",
};

const INDEX = (() => {
  const map = new Map<string, Record<TextLang, string>>();
  for (const entry of COFFEE_GLOSSARY) {
    for (const lang of ["he", "ar", "en"] as const) map.set(normalizeTerm(entry[lang]), entry);
  }
  for (const [variant, en] of Object.entries(VARIANTS)) {
    const entry = COFFEE_GLOSSARY.find((e) => e.en === en);
    if (entry) map.set(variant, entry);
  }
  return map;
})();

/** The known names of a whole text that is one of the terms ("לאטה" → Latte / لاتيه), else null. */
export function glossaryLookup(text: string): Record<TextLang, string> | null {
  return INDEX.get(normalizeTerm(text)) ?? null;
}

/** The list for the translation prompt. */
export function glossaryPromptLines(): string {
  return COFFEE_GLOSSARY.map((e) => `${e.he} = ${e.ar} = ${e.en}`).join("\n");
}
