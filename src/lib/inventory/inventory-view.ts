export const INVENTORY_VIEW_STORAGE_KEY = "mishkat-inventory-view";

export const INVENTORY_COLUMNS = [
  "product",
  "category",
  "source",
  "supplier",
  "opening",
  "incoming",
  "consumption",
  "current",
  "unit",
  "lastPrice",
  "best",
  "status",
  "priceInc",
  "paid",
  "conversion",
  "notes",
  "actions",
] as const;

export type InventoryColumnId = (typeof INVENTORY_COLUMNS)[number];
export type InventoryViewMode = "normal" | "wide" | "full";
export type InventoryDensity = "compact" | "regular" | "comfortable";

export const DEFAULT_VISIBLE_COLUMNS: InventoryColumnId[] = [
  "product",
  "category",
  "source",
  "supplier",
  "opening",
  "incoming",
  "consumption",
  "current",
  "unit",
  "lastPrice",
  "best",
  "status",
  "actions",
];

export const DEFAULT_COLUMN_WIDTH: Record<InventoryColumnId, number> = {
  product: 200,
  category: 120,
  source: 150,
  supplier: 130,
  opening: 80,
  incoming: 80,
  consumption: 84,
  current: 96,
  unit: 104,
  lastPrice: 104,
  best: 130,
  status: 110,
  actions: 64,
  priceInc: 110,
  paid: 110,
  conversion: 130,
  notes: 150,
};

/** Horizontal padding of every cell (px-2 on each side): part of the column's real width. */
export const CELL_PADDING_X = 16;
/** The checkbox column (sticky at the start). */
export const CHECKBOX_COLUMN_WIDTH = 40;

/** Below this width (tablet, small laptop) the less important columns start hidden. */
export const NARROW_TABLE_MAX_WIDTH = 1279.98;
/** Hidden by default on a narrow screen; each can be shown again from "Columns". */
export const NARROW_DEFAULT_HIDDEN: InventoryColumnId[] = ["category", "source", "supplier", "opening", "best"];

const DENSITY_HEIGHT: Record<InventoryDensity, number> = {
  compact: 32,
  regular: 40,
  comfortable: 56,
};

export type InventoryViewPrefs = {
  mode: InventoryViewMode;
  density: InventoryDensity;
  rowHeight: number;
  hidden: InventoryColumnId[];
  /** Hidden columns on a narrow screen (below 1280px), kept apart so the desktop choice is not lost. */
  hiddenNarrow: InventoryColumnId[];
  widths: Partial<Record<InventoryColumnId, number>>;
};

const BASE_HIDDEN: InventoryColumnId[] = ["priceInc", "paid", "conversion", "notes"];

export function defaultInventoryView(): InventoryViewPrefs {
  return { mode: "normal", density: "regular", rowHeight: DENSITY_HEIGHT.regular, hidden: [...BASE_HIDDEN], hiddenNarrow: [...BASE_HIDDEN, ...NARROW_DEFAULT_HIDDEN], widths: {} };
}

export function columnWidth(prefs: InventoryViewPrefs, id: InventoryColumnId): number {
  const width = prefs.widths[id];
  return clampColumnWidth(width ?? DEFAULT_COLUMN_WIDTH[id]);
}

export function clampColumnWidth(width: number): number {
  if (!Number.isFinite(width)) return 96;
  return Math.min(480, Math.max(64, Math.round(width)));
}

export function clampRowHeight(height: number): number {
  if (!Number.isFinite(height)) return DENSITY_HEIGHT.regular;
  return Math.min(72, Math.max(28, Math.round(height)));
}

export function densityHeight(density: InventoryDensity): number {
  return DENSITY_HEIGHT[density];
}

export function visibleInventoryColumns(prefs: InventoryViewPrefs, narrow = false): InventoryColumnId[] {
  const hidden = new Set(narrow ? prefs.hiddenNarrow : prefs.hidden);
  return INVENTORY_COLUMNS.filter((id) => id === "product" || id === "actions" || !hidden.has(id));
}

/** A column's real width on screen: its content width plus the cell padding. */
export function columnOuterWidth(prefs: InventoryViewPrefs, id: InventoryColumnId): number {
  return columnWidth(prefs, id) + CELL_PADDING_X;
}

/**
 * The table's width: the checkbox column plus every visible column WITH its padding. (The sum of
 * the content widths alone made the table ~16px per column too narrow: the browser squeezed the
 * columns and the fixed-width content spilled into the next column, under the sticky product.)
 */
export function inventoryTableWidth(prefs: InventoryViewPrefs, columns: readonly InventoryColumnId[]): number {
  return CHECKBOX_COLUMN_WIDTH + columns.reduce((sum, id) => sum + columnOuterWidth(prefs, id), 0);
}

export function resizeInventoryColumn(prefs: InventoryViewPrefs, id: InventoryColumnId, width: number): InventoryViewPrefs {
  return { ...prefs, widths: { ...prefs.widths, [id]: clampColumnWidth(width) } };
}

export function parseInventoryView(raw: string | null): InventoryViewPrefs {
  const base = defaultInventoryView();
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<InventoryViewPrefs>;
    const mode = parsed.mode === "wide" || parsed.mode === "full" ? parsed.mode : "normal";
    const density = parsed.density === "compact" || parsed.density === "comfortable" ? parsed.density : "regular";
    const cleanHidden = (list: unknown): InventoryColumnId[] | null =>
      Array.isArray(list)
        ? list.filter((id): id is InventoryColumnId => INVENTORY_COLUMNS.includes(id as InventoryColumnId) && id !== "product" && id !== "actions")
        : null;
    const hidden = cleanHidden(parsed.hidden) ?? base.hidden;
    // Saved before the narrow list existed: the desktop choice plus the narrow defaults.
    const hiddenNarrow = cleanHidden(parsed.hiddenNarrow) ?? [...new Set([...hidden, ...NARROW_DEFAULT_HIDDEN])];
    const widths: InventoryViewPrefs["widths"] = {};
    if (parsed.widths && typeof parsed.widths === "object") {
      for (const id of INVENTORY_COLUMNS) {
        const value = parsed.widths[id];
        if (typeof value === "number") widths[id] = clampColumnWidth(value);
      }
    }
    return {
      mode,
      density,
      rowHeight: clampRowHeight(typeof parsed.rowHeight === "number" ? parsed.rowHeight : DENSITY_HEIGHT[density]),
      hidden,
      hiddenNarrow,
      widths,
    };
  } catch {
    return base;
  }
}
