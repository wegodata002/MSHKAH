import { geminiGenerateJson } from "@/lib/ai/gemini-client";

import { glossaryPromptLines } from "@/lib/admin/coffee-glossary";
import { isCleanTranslation, type TextLang } from "@/lib/i18n/text-script";

/** One text to translate; `id` comes back with its translation. */
export type TranslateItem = { id: string; text: string };
/** The asked languages, each a translation or null (not done / not usable). */
export type TranslateResult = { id: string } & Partial<Record<TextLang, string | null>>;
/** From which language into which (default: Hebrew → Arabic + English, as the add-ons window asks). */
export type TranslateDirection = { from: TextLang; to: TextLang[] };
export const DEFAULT_DIRECTION: TranslateDirection = { from: "he", to: ["ar", "en"] };

/** Most texts in one request: keeps one Gemini call short enough for the route's time limit. */
export const TRANSLATE_MAX_ITEMS = 40;
/** Longest text taken (a product description); longer text is cut, not refused. */
export const TRANSLATE_MAX_CHARS = 1000;

const LANG_NAME: Record<TextLang, string> = { he: "Hebrew", ar: "Arabic", en: "English" };

function schemaFor(to: TextLang[]) {
  const props = Object.fromEntries([["id", { type: "STRING" }], ...to.map((lang) => [lang, { type: "STRING" }])]);
  return {
    type: "OBJECT",
    properties: { items: { type: "ARRAY", items: { type: "OBJECT", properties: props, required: ["id", ...to] } } },
    required: ["items"],
  };
}

export function buildTranslatePrompt(items: TranslateItem[], direction: TranslateDirection = DEFAULT_DIRECTION): string {
  const { from, to } = direction;
  const targets = to.map((lang) => LANG_NAME[lang]).join(" and ");
  const example = JSON.stringify({ items: [Object.fromEntries([["id", "…"], ...to.map((lang) => [lang, "…"])])] });
  return `You translate a café menu from ${LANG_NAME[from]} into ${targets}.
The texts are product names, product descriptions, categories, add-on groups and add-on options
(milk types, syrups, toppings, sizes, sauces, breads…).
Rules:
- Hebrew: natural menu Hebrew as used in Israeli cafés.
- Arabic: natural Modern Standard Arabic as used on menus in Israel / Palestine.
- English: short natural menu English.
- Coffee drinks and pastries keep the name they are known by in each language, never a word-by-word
  translation (a latte is לאטה / لاتيه / Latte). Use these names:
${glossaryPromptLines()}
- Keep brand names, numbers, units, emojis and punctuation as they are.
- Translate meaning, not word by word. Do not add words that are not in the text.
- Return one entry per input id, with the same id.
Return JSON only: ${example}
Input:
${JSON.stringify(items.map((item) => ({ id: item.id, [from]: item.text })))}`;
}

/**
 * Keeps only answers for ids that were asked, trimmed. Empty, or written in another language (still the
 * source, Hebrew in the Arabic answer…), is null. Latin text is fine anywhere (brand names: "Oreo").
 */
export function parseTranslateResponse(
  text: string,
  items: TranslateItem[],
  direction: TranslateDirection = DEFAULT_DIRECTION
): TranslateResult[] {
  let parsed: { items?: Record<string, unknown>[] } = {};
  try {
    parsed = JSON.parse(text.replace(/^```json\s*|```$/g, "").trim());
  } catch {
    parsed = {};
  }
  const byId = new Map<string, Record<string, unknown>>();
  for (const row of parsed.items ?? []) if (typeof row?.id === "string") byId.set(row.id, row);
  return items.map((item) => {
    const hit = byId.get(item.id);
    const out: TranslateResult = { id: item.id };
    for (const lang of direction.to) {
      const raw = typeof hit?.[lang] === "string" ? (hit[lang] as string).trim() : "";
      out[lang] = raw && isCleanTranslation(lang, raw) ? raw : null;
    }
    return out;
  });
}

export async function translateWithGemini(
  items: TranslateItem[],
  direction: TranslateDirection = DEFAULT_DIRECTION
): Promise<{ results: TranslateResult[]; model: string }> {
  const { text, model } = await geminiGenerateJson({
    parts: [{ text: buildTranslatePrompt(items, direction) }],
    temperature: 0.1,
    schema: schemaFor(direction.to),
  });
  return { results: parseTranslateResponse(text, items, direction), model };
}

// --- MyMemory: the backup when Gemini is not set up or fails ---

async function myMemoryOne(text: string, from: TextLang, target: TextLang): Promise<string | null> {
  try {
    const url = new URL("https://api.mymemory.translated.net/get");
    url.searchParams.set("q", text.slice(0, 500));
    url.searchParams.set("langpair", `${from}|${target}`);
    const res = await fetch(url.toString(), { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      responseData?: { translatedText?: string };
      responseStatus?: number;
    };
    if (data.responseStatus !== 200) return null;
    const translated = data.responseData?.translatedText?.trim();
    if (!translated || translated.toUpperCase() === text.trim().toUpperCase()) return null;
    return isCleanTranslation(target, translated) ? translated : null;
  } catch {
    return null;
  }
}

export async function translateWithMyMemory(
  items: TranslateItem[],
  direction: TranslateDirection = DEFAULT_DIRECTION
): Promise<TranslateResult[]> {
  const results: TranslateResult[] = [];
  // A few at a time: MyMemory is free and slows down / refuses bursts.
  for (let i = 0; i < items.length; i += 4) {
    const chunk = items.slice(i, i + 4);
    const done = await Promise.all(
      chunk.map(async (item) => {
        const done = await Promise.all(direction.to.map((lang) => myMemoryOne(item.text, direction.from, lang)));
        const out: TranslateResult = { id: item.id };
        direction.to.forEach((lang, i) => (out[lang] = done[i] ?? null));
        return out;
      })
    );
    results.push(...done);
  }
  return results;
}
