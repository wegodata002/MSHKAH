import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/verify-admin";
import { isGeminiConfigured } from "@/lib/ai/gemini-config";
import {
  DEFAULT_DIRECTION,
  TRANSLATE_MAX_CHARS,
  TRANSLATE_MAX_ITEMS,
  translateWithGemini,
  translateWithMyMemory,
  type TranslateDirection,
  type TranslateItem,
  type TranslateResult,
} from "@/lib/ai/gemini-translate";

export const runtime = "nodejs";
export const maxDuration = 60;

const LANGS = ["he", "ar", "en"] as const;
const isLang = (v: unknown): v is (typeof LANGS)[number] => typeof v === "string" && (LANGS as readonly string[]).includes(v);

/** { from, to } from the body; nothing given = Hebrew → Arabic + English. Null = not valid. */
function readDirection(body: { from?: unknown; to?: unknown }): TranslateDirection | null {
  if (body.from === undefined && body.to === undefined) return DEFAULT_DIRECTION;
  if (!isLang(body.from) || !Array.isArray(body.to)) return null;
  const to = LANGS.filter((lang) => lang !== body.from && (body.to as unknown[]).includes(lang));
  return to.length ? { from: body.from, to } : null;
}

/**
 * Menu texts for the admin (Admin / Manager only): Hebrew → Arabic + English, or { from, to } any of
 * he / ar / en. Body: { items: [{ id, text }], from?, to? } — at most TRANSLATE_MAX_ITEMS.
 * Gemini first; whatever it could not do goes to MyMemory.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof Response) return auth;

  const body = (await request.json().catch(() => ({}))) as { items?: unknown; from?: unknown; to?: unknown };
  const direction = readDirection(body);
  if (!direction) return Response.json({ error: "Bad languages" }, { status: 400 });
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return Response.json({ error: "Missing items" }, { status: 400 });
  }
  if (body.items.length > TRANSLATE_MAX_ITEMS) {
    return Response.json({ error: "Too many items" }, { status: 400 });
  }

  const items: TranslateItem[] = [];
  const seen = new Set<string>();
  for (const raw of body.items as { id?: unknown; text?: unknown }[]) {
    const id = typeof raw?.id === "string" ? raw.id : "";
    const text = typeof raw?.text === "string" ? raw.text.trim().slice(0, TRANSLATE_MAX_CHARS) : "";
    if (!id || !text || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, text });
  }
  if (items.length === 0) {
    return Response.json({ error: "Missing text" }, { status: 400 });
  }

  const empty = (id: string): TranslateResult => Object.fromEntries([["id", id], ...direction.to.map((lang) => [lang, null])]) as TranslateResult;
  let results: TranslateResult[] = items.map((item) => empty(item.id));
  let provider: "gemini" | "mymemory" | "mixed" = "mymemory";

  if (isGeminiConfigured()) {
    try {
      results = (await translateWithGemini(items, direction)).results;
      provider = "gemini";
    } catch (error) {
      console.info("[translate]", { event: "GEMINI_FAILED", error: String(error) });
    }
  }

  const missing = items.filter((item) => {
    const row = results.find((r) => r.id === item.id);
    return !row || direction.to.some((lang) => !row[lang]);
  });
  if (missing.length > 0) {
    const backup = await translateWithMyMemory(missing, direction);
    results = results.map((row) => {
      const extra = backup.find((b) => b.id === row.id);
      if (!extra) return row;
      const merged: TranslateResult = { id: row.id };
      for (const lang of direction.to) merged[lang] = row[lang] ?? extra[lang] ?? null;
      return merged;
    });
    if (provider === "gemini") provider = "mixed";
  }

  const anything = results.some((row) => direction.to.some((lang) => row[lang]));
  if (!anything) {
    return Response.json({ error: "Translation failed", results, provider }, { status: 502 });
  }
  return Response.json({ results, provider });
}
