import { normalizeText } from "@/lib/assistant/fuzzy";
import { typoTextMatch } from "@/lib/search/typo";

/**
 * The admin's top search (pure, no data loading): which groups a role may see, how a result matches,
 * and the groups in order with at most a few results each. Read only — nothing here writes anywhere.
 *
 * Matching is the menu's: case, niqqud and Arabic vowel marks are ignored (normalizeText), and only
 * when nothing matches exactly does a small typo count (typoTextMatch: "לאטע" → "לאטה").
 */

export type AdminSearchRole = "Admin" | "Manager" | "Employee";

export type SearchGroupId = "pages" | "products" | "categories" | "orders" | "customers" | "members" | "inventory";

/** The order of the groups in the list. */
export const SEARCH_GROUP_ORDER: readonly SearchGroupId[] = ["pages", "products", "categories", "orders", "customers", "members", "inventory"];

/** Results shown per group (the rest: "All results"). */
export const RESULTS_PER_GROUP = 5;

/**
 * Who sees which group: customers (names, phones) — Manager and system Admin; club members and raw
 * materials (inventory) — system Admin only (as the pages / rules); the rest — all staff.
 */
export function allowedSearchGroups(role: AdminSearchRole | null | undefined): Set<SearchGroupId> {
  const groups = new Set<SearchGroupId>(["pages", "products", "categories", "orders"]);
  if (role === "Admin" || role === "Manager") groups.add("customers");
  if (role === "Admin") {
    groups.add("members");
    groups.add("inventory");
  }
  return groups;
}

export type SearchItem = {
  /** Unique within the group. */
  id: string;
  group: SearchGroupId;
  title: string;
  subtitle?: string;
  /** Short text at the end of the row (price, count…). */
  meta?: string;
  /** Admin page (segment) + query to open the result. */
  segment: string;
  query?: Record<string, string>;
  /** Searchable texts (every language). */
  texts: string[];
  /** Searchable digits (phone): matched on any 3+ digits of the search. */
  digits?: string[];
};

export type SearchGroup = { id: SearchGroupId; items: SearchItem[]; total: number };

/** Digits only ("052-555 1234" → "0525551234"). */
export function onlyDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

/**
 * Order numbers look like "MC-2026-K3X9ZQ1A" (generateOrderNumber). The prefixes to look up for a
 * search (upper-cased, "#" and spaces ignored):
 * - the number from its start ("MC-2026-K3…") → as typed;
 * - 3–8 letters / digits (the part staff read off a ticket, "K3X9") → this year's and last year's
 *   "MC-<year>-K3X9…".
 * Anything else → none (no read at all).
 */
export function orderNumberPrefixes(query: string, now: Date = new Date()): string[] {
  const q = query.trim().toUpperCase().replace(/^#/, "").replace(/\s+/g, "");
  if (/^MC-\d{4}(-[A-Z0-9]{0,8})?$/.test(q) || /^MC-\d{1,3}$/.test(q)) return [q];
  if (/^[A-Z0-9]{3,8}$/.test(q)) {
    const year = now.getFullYear();
    return [`MC-${year}-${q}`, `MC-${year - 1}-${q}`];
  }
  return [];
}

/**
 * Niqqud and Arabic vowel marks removed (normalizeText alone turns them into spaces: "לָאטֶה" would
 * become "ל אט ה"), then the menu's normalising (case, punctuation).
 */
export function normalizeSearchText(value: string): string {
  return normalizeText(value.normalize("NFD").replace(/\p{M}+/gu, ""));
}

/** 0 = exact (contains the search), 1 = small typo, null = no match. */
export function matchScore(query: string, item: Pick<SearchItem, "texts" | "digits">): 0 | 1 | null {
  const q = normalizeSearchText(query);
  if (!q) return null;
  const digits = onlyDigits(query);
  if (digits.length >= 3 && digits.length === query.replace(/[\s()+-]/g, "").length) {
    if ((item.digits ?? []).some((d) => d.includes(digits))) return 0;
  }
  if (item.texts.some((text) => normalizeSearchText(text).includes(q))) return 0;
  if (q.length >= 3 && item.texts.some((text) => typoTextMatch(q, normalizeSearchText(text)))) return 1;
  return null;
}

/**
 * The groups (allowed for the role, in order, non-empty) with at most `perGroup` results each.
 * Within a group: exact matches first; typo matches only when the group has no exact match (so a
 * typo never adds unrelated results next to real ones). `total` = all matches of the group.
 */
export function searchAdmin(
  query: string,
  items: readonly SearchItem[],
  role: AdminSearchRole | null | undefined,
  perGroup = RESULTS_PER_GROUP
): SearchGroup[] {
  if (!normalizeSearchText(query)) return [];
  const allowed = allowedSearchGroups(role);
  const groups: SearchGroup[] = [];
  for (const id of SEARCH_GROUP_ORDER) {
    if (!allowed.has(id)) continue;
    const exact: SearchItem[] = [];
    const typo: SearchItem[] = [];
    for (const item of items) {
      if (item.group !== id) continue;
      const score = matchScore(query, item);
      if (score === 0) exact.push(item);
      else if (score === 1) typo.push(item);
    }
    const matches = exact.length ? exact : typo;
    if (matches.length) groups.push({ id, items: matches.slice(0, perGroup), total: matches.length });
  }
  return groups;
}

/** Groups whose page can show "All results" with the search filled in (?q=…). */
export const ALL_RESULTS_SEGMENT: Partial<Record<SearchGroupId, { segment: string; query?: Record<string, string> }>> = {
  products: { segment: "products" },
  customers: { segment: "customers" },
  orders: { segment: "orders" },
  inventory: { segment: "costing", query: { hub: "inventory", tab: "products" } },
};
