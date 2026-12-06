import { geminiGenerateJson } from "@/lib/ai/gemini-client";

/** One Hebrew text to translate; `id` comes back with its translation. */
export type TranslateItem = { id: string; text: string };
export type TranslateResult = { id: string; ar: string | null; en: string | null };

/** Most texts in one request: keeps one Gemini call short enough for the route's time limit. */
export const TRANSLATE_MAX_ITEMS = 40;
/** Longest text taken (a product description); longer text is cut, not refused. */
export const TRANSLATE_MAX_CHARS = 1000;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          ar: { type: "STRING" },
          en: { type: "STRING" },
        },
        required: ["id", "ar", "en"],
      },
    },
  },
  required: ["items"],
};

export function buildTranslatePrompt(items: TranslateItem[]): string {
  return `You translate a café menu from Hebrew into Arabic and English.
The texts are product names, product descriptions, add-on groups and add-on options
(milk types, syrups, toppings, sizes, sauces, breads…).
Rules:
- Arabic: natural Modern Standard Arabic as used on menus in Israel / Palestine.
- English: short natural menu English.
- Keep brand names, numbers, units, emojis and punctuation as they are.
- Translate meaning, not word by word. Do not add words that are not in the text.
- Return one entry per input id, with the same id.
Return JSON only: {"items":[{"id":"…","ar":"…","en":"…"}]}
Input:
${JSON.stringify(items.map((item) => ({ id: item.id, he: item.text })))}`;
}

const HEBREW = /[֐-׿]/;

/**
 * Keeps only answers for ids that were asked, trimmed. Empty, or still in Hebrew (not translated),
 * is null. Text that is the same as the source is fine when it has no Hebrew (brand names: "Oreo").
 */
export function parseTranslateResponse(text: string, items: TranslateItem[]): TranslateResult[] {
  let parsed: { items?: { id?: unknown; ar?: unknown; en?: unknown }[] } = {};
  try {
    parsed = JSON.parse(text.replace(/^```json\s*|```$/g, "").trim());
  } catch {
    parsed = {};
  }
  const byId = new Map<string, { ar: string | null; en: string | null }>();
  for (const row of parsed.items ?? []) {
    if (typeof row.id !== "string") continue;
    byId.set(row.id, {
      ar: typeof row.ar === "string" ? row.ar.trim() || null : null,
      en: typeof row.en === "string" ? row.en.trim() || null : null,
    });
  }
  return items.map((item) => {
    const hit = byId.get(item.id);
    const keep = (value: string | null) => (value && HEBREW.test(value) ? null : value);
    return { id: item.id, ar: keep(hit?.ar ?? null), en: keep(hit?.en ?? null) };
  });
}

export async function translateWithGemini(
  items: TranslateItem[]
): Promise<{ results: TranslateResult[]; model: string }> {
  const { text, model } = await geminiGenerateJson({
    parts: [{ text: buildTranslatePrompt(items) }],
    temperature: 0.1,
    schema: SCHEMA,
  });
  return { results: parseTranslateResponse(text, items), model };
}

// --- MyMemory: the backup when Gemini is not set up or fails ---

async function myMemoryOne(text: string, target: "ar" | "en"): Promise<string | null> {
  try {
    const url = new URL("https://api.mymemory.translated.net/get");
    url.searchParams.set("q", text.slice(0, 500));
    url.searchParams.set("langpair", `he|${target}`);
    const res = await fetch(url.toString(), { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      responseData?: { translatedText?: string };
      responseStatus?: number;
    };
    if (data.responseStatus !== 200) return null;
    const translated = data.responseData?.translatedText?.trim();
    if (!translated || translated.toUpperCase() === text.trim().toUpperCase()) return null;
    return translated;
  } catch {
    return null;
  }
}

export async function translateWithMyMemory(items: TranslateItem[]): Promise<TranslateResult[]> {
  const results: TranslateResult[] = [];
  // A few at a time: MyMemory is free and slows down / refuses bursts.
  for (let i = 0; i < items.length; i += 4) {
    const chunk = items.slice(i, i + 4);
    const done = await Promise.all(
      chunk.map(async (item) => {
        const [ar, en] = await Promise.all([myMemoryOne(item.text, "ar"), myMemoryOne(item.text, "en")]);
        return { id: item.id, ar, en };
      })
    );
    results.push(...done);
  }
  return results;
}
