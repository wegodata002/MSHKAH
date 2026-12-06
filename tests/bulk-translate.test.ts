import { describe, expect, it } from "vitest";
import { isMissingTranslation } from "@/lib/admin/translate-text";
import {
  addonTranslateRows,
  addonUpdates,
  collectApproved,
  productTranslateRows,
  productUpdates,
} from "@/lib/admin/bulk-translate-rows";
import { parseTranslateResponse } from "@/lib/ai/gemini-translate";

describe("missing translation", () => {
  it("empty or a copy of the Hebrew is missing; real text is not", () => {
    expect(isMissingTranslation("חלב", "")).toBe(true);
    expect(isMissingTranslation("חלב", undefined)).toBe(true);
    expect(isMissingTranslation("חלב", " חלב ")).toBe(true);
    expect(isMissingTranslation("חלב", "حليب")).toBe(false);
  });
});

describe("add-on rows", () => {
  const groups = [
    { id: "g1", name_he: "חלב", name_ar: "חלב", name_en: "Milk" },
    { id: "g2", name_he: "סירופ", name_ar: "شراب", name_en: "Syrup" },
  ];
  const options = [
    { id: "o1", groupId: "g1", name_he: "סויה", name_ar: "صويا", name_en: "סויה" },
    { id: "o2", groupId: "g1", name_he: "שקדים", name_ar: "لوز", name_en: "Almond" },
    { id: "o3", groupId: "gone", name_he: "ישן", name_ar: "", name_en: "" },
    { id: "o4", groupId: "g2", name_he: "", name_ar: "", name_en: "" },
  ];

  it("lists only what is missing, keeps existing text, skips hidden groups and empty Hebrew", () => {
    const rows = addonTranslateRows(groups, options, "קבוצה");
    expect(rows.map((r) => r.key)).toEqual(["group:g1", "option:o1"]);
    expect(rows[0]).toMatchObject({ needAr: true, needEn: false, ar: "", en: "Milk" });
    expect(rows[1]).toMatchObject({ needAr: false, needEn: true, ar: "صويا", en: "", context: "חלב" });
  });

  it("saves only ticked rows and only the missing sides", () => {
    const rows = addonTranslateRows(groups, options, "קבוצה");
    const approved = collectApproved(rows, {
      "group:g1": { ar: "حليب", en: "CHANGED", approved: true },
      "option:o1": { ar: "", en: "Soy", approved: false },
    });
    expect(approved).toEqual([{ key: "group:g1", ar: "حليب" }]);
    expect(addonUpdates(approved)).toEqual([{ kind: "group", id: "g1", patch: { nameAr: "حليب" } }]);
  });

  it("a ticked row with nothing typed is not saved", () => {
    const rows = addonTranslateRows(groups, options, "קבוצה");
    expect(collectApproved(rows, { "group:g1": { ar: "  ", en: "Milk", approved: true } })).toEqual([]);
  });
});

describe("product rows", () => {
  const products = [
    {
      id: "p1",
      name_he: "קפוצ'ינו",
      name_ar: "",
      name_en: "",
      description_he: "קפה עם חלב",
      description_ar: "قهوة مع حليب",
      description_en: "קפה עם חלב",
    },
    { id: "p2", name_he: "", name_ar: "وافل", name_en: "", description_he: "", description_ar: "", description_en: "" },
  ];

  it("name and description each get a row; Arabic-only products are skipped", () => {
    const rows = productTranslateRows(products, "תיאור");
    expect(rows.map((r) => r.key)).toEqual(["product:p1:name", "product:p1:description"]);
    expect(rows[1]).toMatchObject({ needAr: false, needEn: true });
  });

  it("one write per product with name and description together", () => {
    expect(
      productUpdates([
        { key: "product:p1:name", ar: "كابتشينو", en: "Cappuccino" },
        { key: "product:p1:description", en: "Coffee with milk" },
      ])
    ).toEqual([
      { id: "p1", patch: { nameAr: "كابتشينو", nameEn: "Cappuccino", descriptionEn: "Coffee with milk" } },
    ]);
  });
});

describe("Gemini answer", () => {
  const items = [
    { id: "a", text: "חלב" },
    { id: "b", text: "Oreo" },
  ];

  it("keeps asked ids, drops unknown ones; an answer still in Hebrew is no translation, a brand name is fine", () => {
    const text = JSON.stringify({
      items: [
        { id: "a", ar: " حليب ", en: "חלב" },
        { id: "b", ar: "أوريو", en: "Oreo" },
        { id: "x", ar: "?", en: "?" },
      ],
    });
    expect(parseTranslateResponse(text, items)).toEqual([
      { id: "a", ar: "حليب", en: null },
      { id: "b", ar: "أوريو", en: "Oreo" },
    ]);
  });

  it("broken JSON gives nulls, not a crash", () => {
    expect(parseTranslateResponse("not json", items)).toEqual([
      { id: "a", ar: null, en: null },
      { id: "b", ar: null, en: null },
    ]);
  });
});
