import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const requireAdmin = vi.fn();
const geminiConfigured = vi.fn();
const gemini = vi.fn();
const myMemory = vi.fn();

vi.mock("@/lib/auth/verify-admin", () => ({ requireAdmin: (...a: unknown[]) => requireAdmin(...a) }));
vi.mock("@/lib/ai/gemini-config", () => ({ isGeminiConfigured: () => geminiConfigured() }));
vi.mock("@/lib/ai/gemini-translate", async (orig) => ({
  ...(await orig<object>()),
  translateWithGemini: (...a: unknown[]) => gemini(...a),
  translateWithMyMemory: (...a: unknown[]) => myMemory(...a),
}));

const { POST } = await import("@/app/api/admin/translate/route");

const call = (body: unknown) =>
  POST(new Request("http://x/api/admin/translate", { method: "POST", body: JSON.stringify(body) }) as unknown as NextRequest);

beforeEach(() => {
  requireAdmin.mockReset().mockResolvedValue({ uid: "u", role: "Admin" });
  geminiConfigured.mockReset().mockReturnValue(true);
  gemini.mockReset();
  myMemory.mockReset().mockImplementation(async (items: { id: string }[]) =>
    items.map((i) => ({ id: i.id, ar: "mm-ar", en: "mm-en" }))
  );
});

describe("/api/admin/translate", () => {
  it("refuses without a manager sign-in and translates nothing", async () => {
    requireAdmin.mockResolvedValue(Response.json({ error: "Unauthorized" }, { status: 401 }));
    const res = await call({ items: [{ id: "a", text: "חלב" }] });
    expect(res.status).toBe(401);
    expect(gemini).not.toHaveBeenCalled();
    expect(myMemory).not.toHaveBeenCalled();
  });

  it("uses Gemini; MyMemory only fills what Gemini missed", async () => {
    gemini.mockResolvedValue({
      model: "m",
      results: [
        { id: "a", ar: "حليب", en: "Milk" },
        { id: "b", ar: "سكر", en: null },
      ],
    });
    const res = await call({ items: [{ id: "a", text: "חלב" }, { id: "b", text: "סוכר" }] });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(myMemory).toHaveBeenCalledWith([{ id: "b", text: "סוכר" }], { from: "he", to: ["ar", "en"] });
    expect(json.results).toEqual([
      { id: "a", ar: "حليب", en: "Milk" },
      { id: "b", ar: "سكر", en: "mm-en" },
    ]);
    expect(json.provider).toBe("mixed");
  });

  it("Gemini down → MyMemory for all", async () => {
    gemini.mockRejectedValue(new Error("429"));
    const json = await (await call({ items: [{ id: "a", text: "חלב" }] })).json();
    expect(json).toEqual({ results: [{ id: "a", ar: "mm-ar", en: "mm-en" }], provider: "mymemory" });
  });

  it("rejects bad bodies and too many items", async () => {
    expect((await call({})).status).toBe(400);
    expect((await call({ items: [{ id: "a", text: "  " }] })).status).toBe(400);
    const many = Array.from({ length: 41 }, (_, i) => ({ id: String(i), text: "x" }));
    expect((await call({ items: many })).status).toBe(400);
  });
});
