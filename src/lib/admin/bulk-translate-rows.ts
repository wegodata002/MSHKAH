import { isMissingTranslation } from "@/lib/admin/translate-text";

/** One Hebrew text with its Arabic / English; `needAr` / `needEn` = that side is missing. */
export type BulkTranslateRow = {
  key: string;
  /** Small label above the row (group name, "description"…). */
  context?: string;
  he: string;
  ar: string;
  en: string;
  needAr: boolean;
  needEn: boolean;
};

/** What the person approved: only the sides that were missing, never empty. */
export type BulkTranslateApproved = { key: string; ar?: string; en?: string };

/** What the review table holds for a row while the person checks it. */
export type BulkTranslateDraft = { ar: string; en: string; approved: boolean };

/** Only the sides that were missing and have text, from rows that are ticked. Existing text is never sent. */
export function collectApproved(
  rows: BulkTranslateRow[],
  drafts: Record<string, BulkTranslateDraft>
): BulkTranslateApproved[] {
  const out: BulkTranslateApproved[] = [];
  for (const r of rows) {
    const draft = drafts[r.key];
    if (!draft?.approved) continue;
    const ar = r.needAr ? draft.ar.trim() : "";
    const en = r.needEn ? draft.en.trim() : "";
    if (!ar && !en) continue;
    out.push({ key: r.key, ...(ar ? { ar } : {}), ...(en ? { en } : {}) });
  }
  return out;
}

type Named = { id: string; name_he: string; name_ar: string; name_en: string };
type Described = Named & { description_he?: string; description_ar?: string; description_en?: string };

function row(key: string, he: string, ar: string, en: string, context?: string): BulkTranslateRow | null {
  const source = he.trim();
  if (!source) return null; // nothing in Hebrew to translate from
  const needAr = isMissingTranslation(source, ar);
  const needEn = isMissingTranslation(source, en);
  if (!needAr && !needEn) return null;
  return {
    key,
    context,
    he: source,
    ar: needAr ? "" : ar.trim(),
    en: needEn ? "" : en.trim(),
    needAr,
    needEn,
  };
}

/** Add-on groups and their options that miss Arabic or English. Options of hidden groups are left out. */
export function addonTranslateRows(
  groups: Named[],
  options: (Named & { groupId: string })[],
  groupLabel: string
): BulkTranslateRow[] {
  const rows: BulkTranslateRow[] = [];
  for (const group of groups) {
    const g = row(`group:${group.id}`, group.name_he, group.name_ar, group.name_en, groupLabel);
    if (g) rows.push(g);
    for (const option of options.filter((o) => o.groupId === group.id)) {
      const o = row(`option:${option.id}`, option.name_he, option.name_ar, option.name_en, group.name_he);
      if (o) rows.push(o);
    }
  }
  return rows;
}

/** Products: name and description, one row each, when Arabic or English is missing. */
export function productTranslateRows(products: Described[], descriptionLabel: string): BulkTranslateRow[] {
  const rows: BulkTranslateRow[] = [];
  for (const product of products) {
    const name = row(`product:${product.id}:name`, product.name_he, product.name_ar, product.name_en);
    if (name) rows.push(name);
    const description = row(
      `product:${product.id}:description`,
      product.description_he ?? "",
      product.description_ar ?? "",
      product.description_en ?? "",
      `${product.name_he} · ${descriptionLabel}`
    );
    if (description) rows.push(description);
  }
  return rows;
}

export type NameUpdate = { kind: "group" | "option"; id: string; patch: { nameAr?: string; nameEn?: string } };

/** Approved add-on rows → one write per group / option, with only the approved sides. */
export function addonUpdates(approved: BulkTranslateApproved[]): NameUpdate[] {
  const out: NameUpdate[] = [];
  for (const item of approved) {
    const [kind, id] = item.key.split(":");
    if ((kind !== "group" && kind !== "option") || !id) continue;
    const patch: NameUpdate["patch"] = {};
    if (item.ar) patch.nameAr = item.ar;
    if (item.en) patch.nameEn = item.en;
    if (Object.keys(patch).length) out.push({ kind, id, patch });
  }
  return out;
}

export type ProductTextPatch = {
  nameAr?: string;
  nameEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
};

/** Approved product rows → one write per product (name and description together). */
export function productUpdates(approved: BulkTranslateApproved[]): { id: string; patch: ProductTextPatch }[] {
  const byId = new Map<string, ProductTextPatch>();
  for (const item of approved) {
    const [kind, id, field] = item.key.split(":");
    if (kind !== "product" || !id || (field !== "name" && field !== "description")) continue;
    const patch = byId.get(id) ?? {};
    if (field === "name") {
      if (item.ar) patch.nameAr = item.ar;
      if (item.en) patch.nameEn = item.en;
    } else {
      if (item.ar) patch.descriptionAr = item.ar;
      if (item.en) patch.descriptionEn = item.en;
    }
    if (Object.keys(patch).length) byId.set(id, patch);
  }
  return [...byId.entries()].map(([id, patch]) => ({ id, patch }));
}
