import { detectTextLang, fitsLangField, type TextLang } from "@/lib/i18n/text-script";

/**
 * "Fix and translate all products": for each product name, product description and category name,
 * what is in the wrong field (Arabic in the Hebrew field…), what is missing, and from which language
 * to translate it. Pure: nothing here reads or writes the database.
 */

export const FIX_LANGS: readonly TextLang[] = ["he", "ar", "en"];
export type Texts = Record<TextLang, string>;
export type FixKind = "productName" | "productDescription" | "categoryName";

export type FixRow = {
  key: string;
  kind: FixKind;
  /** Product / category id. */
  docId: string;
  /** What the person recognises the row by (the product's name). */
  label: string;
  /** As stored now (trimmed). */
  current: Texts;
  /** Start of the review: wrong-field text moved, wrong / missing fields empty (to translate). */
  proposed: Texts;
  /** Fields to translate. */
  need: TextLang[];
  /** Text moved to the field of its language (e.g. Arabic from the Hebrew field to the Arabic field). */
  moved: { from: TextLang; to: TextLang }[];
  /** What to translate from: Hebrew when it is good, else Arabic, else English. Null: nothing to start from. */
  source: { lang: TextLang; text: string } | null;
};

const trimTexts = (t: Partial<Texts>): Texts => ({ he: (t.he ?? "").trim(), ar: (t.ar ?? "").trim(), en: (t.en ?? "").trim() });

/**
 * The plan for one text in three languages, or null when nothing is wrong or missing.
 * A field is wrong when its text is in another language (Arabic in Hebrew, Hebrew in Arabic, either
 * in English); a copy of the Hebrew in the Arabic field is wrong that way too. Wrong text moves to
 * the field of its language when that one is empty; existing good text is never replaced.
 */
export function planTexts(input: Partial<Texts>): Pick<FixRow, "current" | "proposed" | "need" | "moved" | "source"> | null {
  const current = trimTexts(input);
  const proposed: Texts = { he: "", ar: "", en: "" };
  for (const lang of FIX_LANGS) if (current[lang] && fitsLangField(lang, current[lang])) proposed[lang] = current[lang];

  const moved: FixRow["moved"] = [];
  for (const lang of FIX_LANGS) {
    const text = current[lang];
    if (!text || fitsLangField(lang, text)) continue;
    const to = detectTextLang(text);
    if (to !== "none" && to !== lang && !proposed[to]) {
      proposed[to] = text;
      moved.push({ from: lang, to });
    }
  }

  const sourceLang = FIX_LANGS.find((lang) => proposed[lang]);
  if (!sourceLang) return null; // nothing in any language to start from
  const need = FIX_LANGS.filter((lang) => !proposed[lang]);
  if (need.length === 0 && moved.length === 0) return null;
  return { current, proposed, need, moved, source: { lang: sourceLang, text: proposed[sourceLang] } };
}

type NamedDoc = { id: string; name_he: string; name_ar: string; name_en: string };
type DescribedDoc = NamedDoc & { description_he?: string; description_ar?: string; description_en?: string };

/** Text in all three fields, nothing to do: shown only when the person asks to see everything. */
function plainRow(current: Texts): Pick<FixRow, "current" | "proposed" | "need" | "moved" | "source"> {
  return { current, proposed: { ...current }, need: [], moved: [], source: null };
}

function makeRow(
  kind: FixKind,
  docId: string,
  label: string,
  texts: Partial<Texts>,
  showAll: boolean
): FixRow | null {
  const plan = planTexts(texts) ?? (showAll && FIX_LANGS.some((l) => (texts[l] ?? "").trim()) ? plainRow(trimTexts(texts)) : null);
  if (!plan) return null;
  return { key: `${kind}:${docId}`, kind, docId, label, ...plan };
}

/** A name that is readable whatever went wrong: Hebrew, else Arabic, else English. */
export function anyName(doc: { name_he?: string; name_ar?: string; name_en?: string }): string {
  return (doc.name_he || doc.name_ar || doc.name_en || "").trim();
}

export function buildFixRows(
  products: DescribedDoc[],
  categories: NamedDoc[],
  options: { showAll?: boolean } = {}
): FixRow[] {
  const showAll = options.showAll === true;
  const rows: FixRow[] = [];
  for (const p of products) {
    const label = anyName(p);
    const name = makeRow("productName", p.id, label, { he: p.name_he, ar: p.name_ar, en: p.name_en }, showAll);
    if (name) rows.push(name);
    const description = makeRow(
      "productDescription",
      p.id,
      label,
      { he: p.description_he, ar: p.description_ar, en: p.description_en },
      showAll
    );
    if (description) rows.push(description);
  }
  for (const c of categories) {
    const row = makeRow("categoryName", c.id, anyName(c), { he: c.name_he, ar: c.name_ar, en: c.name_en }, showAll);
    if (row) rows.push(row);
  }
  return rows;
}

/** The review: the value in each cell and whether the row is ticked for saving. */
export type FixDraft = { values: Texts; approved: boolean };

export type ProductNamePatch = Partial<Record<"nameHe" | "nameAr" | "nameEn" | "descriptionHe" | "descriptionAr" | "descriptionEn", string>>;
export type CategoryNamePatch = Partial<Record<"nameHe" | "nameAr" | "nameEn", string>>;

const NAME_FIELD: Record<TextLang, "nameHe" | "nameAr" | "nameEn"> = { he: "nameHe", ar: "nameAr", en: "nameEn" };
const DESC_FIELD: Record<TextLang, "descriptionHe" | "descriptionAr" | "descriptionEn"> = {
  he: "descriptionHe",
  ar: "descriptionAr",
  en: "descriptionEn",
};

/** The cells that differ from what is stored now (and are not empty: saving never erases a text). */
export function changedLangs(row: FixRow, values: Texts): TextLang[] {
  return FIX_LANGS.filter((lang) => {
    const next = (values[lang] ?? "").trim();
    return next !== "" && next !== row.current[lang];
  });
}

/**
 * Ticked rows → one write per product (name and description together) and per category, with only
 * the fields that changed. Rows with nothing changed write nothing.
 */
export function buildFixPatches(
  rows: FixRow[],
  drafts: Record<string, FixDraft>
): { products: { id: string; patch: ProductNamePatch }[]; categories: { id: string; patch: CategoryNamePatch }[] } {
  const products = new Map<string, ProductNamePatch>();
  const categories = new Map<string, CategoryNamePatch>();
  for (const row of rows) {
    const draft = drafts[row.key];
    if (!draft?.approved) continue;
    const langs = changedLangs(row, draft.values);
    if (langs.length === 0) continue;
    if (row.kind === "categoryName") {
      const patch = categories.get(row.docId) ?? {};
      for (const lang of langs) patch[NAME_FIELD[lang]] = draft.values[lang].trim();
      categories.set(row.docId, patch);
    } else {
      const patch = products.get(row.docId) ?? {};
      const fields = row.kind === "productName" ? NAME_FIELD : DESC_FIELD;
      for (const lang of langs) patch[fields[lang]] = draft.values[lang].trim();
      products.set(row.docId, patch);
    }
  }
  return {
    products: [...products.entries()].map(([id, patch]) => ({ id, patch })),
    categories: [...categories.entries()].map(([id, patch]) => ({ id, patch })),
  };
}

/** Rows to translate, grouped by "from which language to which languages" (one request type each). */
export function translationGroups(rows: FixRow[]): { from: TextLang; to: TextLang[]; items: { id: string; text: string }[] }[] {
  const groups = new Map<string, { from: TextLang; to: TextLang[]; items: { id: string; text: string }[] }>();
  for (const row of rows) {
    if (!row.source || row.need.length === 0) continue;
    const id = `${row.source.lang}>${row.need.join(",")}`;
    const group = groups.get(id) ?? { from: row.source.lang, to: [...row.need], items: [] };
    group.items.push({ id: row.key, text: row.source.text });
    groups.set(id, group);
  }
  return [...groups.values()];
}
