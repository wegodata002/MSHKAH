import { isContinuationCategoryId, sourceCategoryId } from "@/lib/pdf-menu/presentation";

/** 1 for "<category>", 2 for "<category>__p2", … */
export function partNumber(id: string): number {
  const match = /__p(\d+)$/.exec(id);
  return match ? Number(match[1]) : 1;
}

/** The part of the same category right before `id` on the menu (what "join" adds it to), or null. */
export function partBefore(partIds: readonly string[], id: string): string | null {
  const source = sourceCategoryId(id);
  const n = partNumber(id);
  let target: string | null = null;
  let best = 0;
  for (const other of partIds) {
    if (sourceCategoryId(other) !== source) continue;
    const k = partNumber(other);
    if (k < n && k > best) {
      best = k;
      target = other;
    }
  }
  return target;
}

/**
 * For "split again": which joined parts sit inside each part on the pages. A joined part belongs to
 * the closest part of the same category before it. Joined ids that no longer belong anywhere (the
 * category is gone or split differently now) are left out.
 */
export function joinedPartsByTarget(partIds: readonly string[], mergedPartIds: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const merged of mergedPartIds) {
    if (!isContinuationCategoryId(merged)) continue;
    const target = partBefore(partIds, merged);
    if (target) (out[target] ??= []).push(merged);
  }
  return out;
}
