import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/verify-admin";
import { isGeminiConfigured } from "@/lib/ai/gemini-config";
import {
  TRANSLATE_MAX_CHARS,
  TRANSLATE_MAX_ITEMS,
  translateWithGemini,
  translateWithMyMemory,
  type TranslateItem,
  type TranslateResult,
} from "@/lib/ai/gemini-translate";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Hebrew → Arabic + English for the admin (Admin / Manager only).
 * Body: { items: [{ id, text }] } — at most TRANSLATE_MAX_ITEMS.
 * Gemini first; whatever it could not do goes to MyMemory.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof Response) return auth;

  const body = (await request.json().catch(() => ({}))) as { items?: unknown };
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

  let results: TranslateResult[] = items.map((item) => ({ id: item.id, ar: null, en: null }));
  let provider: "gemini" | "mymemory" | "mixed" = "mymemory";

  if (isGeminiConfigured()) {
    try {
      results = (await translateWithGemini(items)).results;
      provider = "gemini";
    } catch (error) {
      console.info("[translate]", { event: "GEMINI_FAILED", error: String(error) });
    }
  }

  const missing = items.filter((item) => {
    const row = results.find((r) => r.id === item.id);
    return !row?.ar || !row?.en;
  });
  if (missing.length > 0) {
    const backup = await translateWithMyMemory(missing);
    results = results.map((row) => {
      const extra = backup.find((b) => b.id === row.id);
      if (!extra) return row;
      return { id: row.id, ar: row.ar ?? extra.ar, en: row.en ?? extra.en };
    });
    if (provider === "gemini") provider = "mixed";
  }

  const anything = results.some((row) => row.ar || row.en);
  if (!anything) {
    return Response.json({ error: "Translation failed", results, provider }, { status: 502 });
  }
  return Response.json({ results, provider });
}
