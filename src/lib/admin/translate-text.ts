import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";

export type TranslateTarget = "ar" | "en";
export type TranslatedText = { ar: string | null; en: string | null };

/** Same as TRANSLATE_MAX_ITEMS on the server (kept here so the client bundle has no server code). */
export const TRANSLATE_CHUNK = 40;

type TranslateResponse = {
  results?: { id: string; ar: string | null; en: string | null }[];
  provider?: string;
};

/**
 * A translation is missing when the field is empty or is just the Hebrew copied over
 * (saving with an empty Arabic / English name stores the Hebrew there).
 */
export function isMissingTranslation(source: string, value: string | null | undefined): boolean {
  const he = source.trim();
  const v = (value ?? "").trim();
  return !v || v === he;
}

/**
 * Hebrew → Arabic + English through /api/admin/translate (Gemini, MyMemory as backup).
 * Sends TRANSLATE_CHUNK texts per request; `onProgress` gets how many are done.
 * A chunk that fails leaves its ids out of the map and counts in `failed`.
 */
export async function translateBatch(
  items: { id: string; text: string }[],
  onProgress?: (done: number, total: number) => void
): Promise<{ results: Map<string, TranslatedText>; failed: number; denied: boolean }> {
  const results = new Map<string, TranslatedText>();
  const todo = items.filter((item) => item.text.trim());
  let failed = 0;
  let denied = false;
  for (let i = 0; i < todo.length; i += TRANSLATE_CHUNK) {
    const chunk = todo.slice(i, i + TRANSLATE_CHUNK);
    const res = await clientAdminFetch<TranslateResponse>("/api/admin/translate", { items: chunk });
    if (res.status === 401 || res.status === 403) denied = true;
    for (const row of res.data?.results ?? []) {
      if (row.ar || row.en) results.set(row.id, { ar: row.ar, en: row.en });
    }
    failed += chunk.filter((item) => !results.has(item.id)).length;
    onProgress?.(Math.min(i + chunk.length, todo.length), todo.length);
    if (denied) break;
  }
  return { results, failed, denied };
}

/** One Hebrew text → Arabic and English (the 🔄 buttons). */
export async function translateOne(sourceHe: string): Promise<TranslatedText & { errors: TranslateTarget[] }> {
  const { results } = await translateBatch([{ id: "one", text: sourceHe }]);
  const row = results.get("one");
  const errors: TranslateTarget[] = [];
  if (!row?.ar) errors.push("ar");
  if (!row?.en) errors.push("en");
  return { ar: row?.ar ?? null, en: row?.en ?? null, errors };
}

/** Product form: name or description → Arabic and English. */
export async function translateProductFields(sourceHe: string): Promise<{
  ar: string | null;
  en: string | null;
  errors: string[];
}> {
  if (!sourceHe.trim()) return { ar: null, en: null, errors: ["ar", "en"] };
  return translateOne(sourceHe);
}
