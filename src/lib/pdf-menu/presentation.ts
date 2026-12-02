import type { PageTemplateId, PdfLanguage, PdfMenuCategoryWithProducts, PdfMenuProductView, PdfPageSize } from "@/types/pdf-menu";

export const IMAGE_COVERAGE_THRESHOLD = 0.7;
export const PAGE_BODY_HEIGHT_PX = 980;
export const TARGET_UTILIZATION_MIN = 70;
/** Leave header, footer, and a little breathing room before splitting a category. */
export const PAGE_CONTENT_BUDGET_PX = 900;
export const DESC_MIN_PX = 12;

export type CategoryLayoutKind = "list" | "grid" | "hero-list" | "hero-cards";
export type ProductPresentationSize = "compact" | "normal" | "expanded";
export type CategoryPresentationStyle = "compact-list" | "descriptive-list" | "cards";

export interface ProductPresentation {
  hasDescription: boolean;
  descriptionLength: number;
  size: ProductPresentationSize;
}

export interface CategoryPresentation {
  layout: CategoryLayoutKind;
  categoryLayout: CategoryPresentationStyle;
  columns: 1 | 2 | 3;
  estimatedHeight: number;
  contentHeight: number;
  preferredPageFraction: number;
  capacity: 25 | 50 | 75 | 100;
  imageCoverage: number;
  productCount: number;
  density: "large" | "medium" | "compact";
  titleSize: number;
  nameSize: number;
  descSize: number;
  priceSize: number;
  rowGap: number;
  showProductImages: boolean;
  useCategoryHero: boolean;
  preferList: boolean;
  avgDescLen: number;
  maxDescLen: number;
  /** Card size for card layouts (picture height, description lines, columns). */
  card: CardMetrics;
  /** List layouts in a size picked in "Advanced": descriptions cut to this many lines (null = full). */
  listDescLines: number | null;
  /** Characters per description line the list estimate used. */
  listCharsPerLine: number;
}

export interface CategoryPresentationInput {
  productCount: number;
  imageCount: number;
  avgNameLen?: number;
  avgDescLen?: number;
  maxDescLen?: number;
  hasCategoryImage?: boolean;
  templateId?: PageTemplateId;
  pageCategoryCount?: number;
  forceList?: boolean;
  products?: PdfMenuProductView[];
  narrow?: boolean;
  /** Wizard text size: 0.9 / 1 / 1.15 (default 1). Scales the type and the height estimate together. */
  fontScale?: number;
  /** Space a size picked in "Advanced" gives the category (px); cards get denser to fit it. */
  budgetPx?: number;
}

/**
 * Product cards (Image focus, Colorful): fixed picture height and a description cut to a few lines,
 * so the page holds the grid the template shows. Measured on the 690px page body: two cards across
 * ≈ 300px of text each, three ≈ 190px; characters per line are on the safe (narrow) side, so a cut
 * text never runs past its lines. `narrow` = a card in half a page (two categories side by side).
 */
export interface CardMetrics {
  columns: 1 | 2 | 3;
  imageHeight: number;
  charsPerLine: number;
  descLines: number;
}

const ONE = (imageHeight: number, descLines: number): CardMetrics => ({ columns: 1, imageHeight, charsPerLine: 80, descLines });
const TWO = (imageHeight: number, descLines: number): CardMetrics => ({ columns: 2, imageHeight, charsPerLine: 38, descLines });
const THREE = (imageHeight: number, descLines: number): CardMetrics => ({ columns: 3, imageHeight, charsPerLine: 22, descLines });

/**
 * Card sizes from largest to smallest. A size picked in "Advanced" takes the first one that fits its
 * space, so a smaller space never gets bigger cards: full page = 2×2 with large pictures, three
 * quarters = still 2×2 with smaller pictures, half = three across, quarter = three across, small.
 * (Was: straight to three narrow columns whenever 2×2 did not fit, so "large" looked like "half".)
 */
export function cardLevels(count: number): CardMetrics[] {
  // The last level has no description (picture, name, price): it fits a quarter page.
  if (count <= 1) return [ONE(300, 6), ONE(240, 5), ONE(180, 4), ONE(130, 3), ONE(90, 2), ONE(70, 0)];
  const two = [TWO(190, 4), TWO(160, 3), TWO(140, 3), TWO(120, 3)];
  if (count === 2) return [...two, TWO(100, 2), TWO(80, 1), TWO(60, 0)];
  return [...two, THREE(130, 3), THREE(100, 2), THREE(80, 1), THREE(60, 0)];
}

/** The largest card size (default when no size is picked). `narrow`: two categories side by side. */
export function cardMetrics(columns: 1 | 2 | 3, narrow?: boolean): CardMetrics {
  if (narrow) return { ...TWO(190, 4), columns: 1 };
  if (columns === 2) return TWO(190, 4);
  if (columns >= 3) return THREE(130, 3);
  return ONE(300, 6);
}

/** Description lines are drawn at least 12px with line-height 1.7. */
export function cardDescLineHeight(descSize: number): number {
  return Math.max(DESC_MIN_PX, descSize) * PRODUCT_DESCRIPTION_TEXT.lineHeight;
}

/**
 * The description as the card prints it: at most `descLines` lines (by the estimate above), cut at
 * a word with "…". Done in the text itself (not CSS line-clamp) so the PDF capture shows it too.
 */
export function clampCardDescription(text: string, metrics: CardMetrics): string {
  const source = text.replace(/\r\n/g, "\n").trim();
  if (!source) return "";
  const per = Math.max(8, metrics.charsPerLine);
  const lines = source.split("\n").map((line) => line.trim());
  const out: string[] = [];
  let left = metrics.descLines;
  // Cut `text` to `room` characters at a word when one is near, and end it with "…".
  const ellipsis = (text: string, room: number) => {
    const cut = text.length > room ? text.slice(0, room) : text;
    const space = cut.lastIndexOf(" ");
    const atWord = text.length > room && space > room * 0.6 ? cut.slice(0, space) : cut;
    return `${atWord.replace(/[\s,.;:–—-]+$/, "")}…`;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const needed = Math.max(1, Math.ceil(line.length / per));
    if (needed <= left) {
      left -= needed;
      if (left === 0 && i < lines.length - 1) {
        // Out of lines with more text to come: end this line with "…", still within its lines.
        out.push(ellipsis(line, needed * per - 1));
        return out.join("\n");
      }
      out.push(line);
      continue;
    }
    if (left > 0) out.push(ellipsis(line, left * per - 1));
    else if (out.length > 0) out.push(ellipsis(out.pop()!, per - 1));
    return out.join("\n");
  }
  return out.join("\n");
}

/** One card's height (picture, name, price, cut description, padding), as CardProduct draws it. */
export function estimateCardHeight(
  product: Pick<PdfMenuProductView, "name" | "description">,
  metrics: CardMetrics,
  sizes: { nameSize: number; descSize: number }
): number {
  const nameLines = Math.max(1, estimateLines(product.name || "", Math.max(10, Math.round(metrics.charsPerLine * 0.7))));
  const desc = clampCardDescription(product.description ?? "", metrics);
  const descLines = desc ? estimateLines(desc, metrics.charsPerLine) : 0;
  const padding = desc ? 32 : 20;
  const descBlock = desc ? 8 + descLines * cardDescLineHeight(sizes.descSize) : 0;
  return Math.ceil(padding + 2 + metrics.imageHeight + 10 + nameLines * sizes.nameSize * 1.35 + descBlock);
}

/** Rows of `perRow` cards; each row is as tall as its tallest card. */
export function cardGridHeight(
  products: Pick<PdfMenuProductView, "name" | "description">[],
  metrics: CardMetrics,
  sizes: { nameSize: number; descSize: number; rowGap: number },
  perRow: number
): number {
  let total = 0;
  for (let i = 0; i < products.length; i += perRow) {
    const row = products.slice(i, i + perRow).map((p) => estimateCardHeight(p, metrics, sizes));
    total += Math.max(...row) + (i > 0 ? sizes.rowGap : 0);
  }
  return total;
}

/** A sane text-size factor (anything odd counts as 1). */
export function clampFontScale(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0.8 && n <= 1.3 ? n : 1;
}

export interface ProductHeightSettings {
  columns: 1 | 2 | 3;
  nameSize: number;
  descSize: number;
  showImage?: boolean;
  layout?: "list" | "grid";
  narrow?: boolean;
}

const SIZE_NAME = {
  25: "quarter",
  50: "half",
  75: "three_quarters",
  100: "full",
} as const;

export const PRODUCT_DESCRIPTION_TEXT = {
  whiteSpace: "pre-line" as const,
  overflow: "visible" as const,
  textOverflow: "clip" as const,
  overflowWrap: "anywhere" as const,
  wordBreak: "normal" as const,
  lineHeight: 1.7,
};

function snapCapacity(fraction: number): 25 | 50 | 75 | 100 {
  if (fraction <= 0.3) return 25;
  if (fraction <= 0.55) return 50;
  if (fraction <= 0.8) return 75;
  return 100;
}

function listTemplate(template: PageTemplateId): boolean {
  return template === "minimal" || template === "elegant" || template === "two-categories";
}

export function sourceCategoryId(id: string): string {
  return id.replace(/__p\d+$/, "");
}

export function isContinuationCategoryId(id: string): boolean {
  return /__p\d+$/.test(id);
}

export function continuationCategoryId(id: string, chunkIndex: number): string {
  if (chunkIndex <= 0) return sourceCategoryId(id);
  return `${sourceCategoryId(id)}__p${chunkIndex + 1}`;
}

/** "continued" after a category that goes on to the next page, in the menu's language. */
export const CONTINUATION_SUFFIX: Record<PdfLanguage, string> = { he: "המשך", ar: "متابعة", en: "continued" };

/** Any suffix already in a name (pages saved before always carried the Arabic one). */
const CONTINUATION_SUFFIX_RE = /\s*—\s*(?:متابعة|המשך|continued)\s*$/i;

/** The category name without a "— continued" suffix in any language. */
export function baseCategoryName(name: string): string {
  return name.replace(CONTINUATION_SUFFIX_RE, "").trim();
}

/**
 * The page-split data keeps the name clean (the `continuation` flag marks the part on a new page);
 * the suffix is added only when drawing, where the menu's language is known. Was: "— متابعة"
 * stitched into the name, so a Hebrew or English menu showed Arabic.
 */
export function continuationTitle(name: string): string {
  return baseCategoryName(name);
}

/** The title to draw: "<name> — המשך / متابعة / continued" on a continuation, else the plain name. */
export function displayCategoryName(name: string, continuation: boolean | undefined, language: PdfLanguage): string {
  const base = baseCategoryName(name);
  return continuation || CONTINUATION_SUFFIX_RE.test(name) ? `${base} — ${CONTINUATION_SUFFIX[language]}` : base;
}

export function getProductPresentation(
  product: Pick<PdfMenuProductView, "name" | "description">
): ProductPresentation {
  const descriptionLength = product.description?.trim().length ?? 0;
  const hasDescription = descriptionLength > 0;
  let size: ProductPresentationSize = "compact";
  if (hasDescription) {
    if (descriptionLength > 180) size = "expanded";
    else if (descriptionLength > 40) size = "normal";
  }
  return { hasDescription, descriptionLength, size };
}

export function estimateLines(text: string, charsPerLine: number): number {
  const normalized = text.replace(/\r\n/g, "\n");
  if (!normalized.trim()) return 0;
  const per = Math.max(8, charsPerLine);
  return normalized.split("\n").reduce((total, line) => {
    const len = line.trim().length;
    if (!len) return total + 1;
    return total + Math.max(1, Math.ceil(len / per));
  }, 0);
}

/**
 * Characters per description line in a list, a safe ~25% under what the page really holds
 * (measured on the live menu in he / ar / en: one column ≥ 63, two columns ≥ 28; the PDF font is a
 * little wider). Was 34 / 18, about half the real width, so short categories split onto a second
 * page ("מבצעים — המשך" for 3 products). The PDF export still checks every page and moves a product
 * on if a page ever overflows.
 */
export function charsPerLineForColumns(columns: 1 | 2 | 3, narrow?: boolean): number {
  if (narrow) return 24;
  if (columns <= 1) return 52;
  if (columns >= 3) return 16;
  return 26;
}

export function estimateProductHeight(
  product: Pick<PdfMenuProductView, "name" | "description" | "image">,
  settings: ProductHeightSettings
): number {
  const copy = getProductPresentation(product);
  const chars = charsPerLineForColumns(settings.columns, settings.narrow);
  // Names are bigger and bold, and share the line with the price: fewer characters per line than a
  // description (measured: "Special Offer: 02 Mishkat Morning" takes 4 lines in two columns).
  const nameChars = Math.max(8, Math.floor(chars * (DESC_MIN_PX / Math.max(DESC_MIN_PX, settings.nameSize)) * 0.85) - 5);
  const nameLines = Math.max(1, estimateLines(product.name || "", nameChars));
  const descLines = copy.hasDescription ? estimateLines(product.description || "", chars) : 0;
  const titleHeight = nameLines * (settings.nameSize * 1.3);
  const descriptionHeight = descLines * (Math.max(DESC_MIN_PX, settings.descSize) * 1.7);
  const padding = copy.hasDescription ? 36 : 14;
  const gaps = copy.hasDescription ? 12 : 4;

  if (settings.layout === "grid") {
    const imageHeight = settings.showImage && product.image ? 148 : 0;
    return Math.ceil(titleHeight + descriptionHeight + 22 + imageHeight + padding + gaps);
  }

  return Math.ceil(titleHeight + descriptionHeight + padding + gaps);
}

function descStats(input: CategoryPresentationInput): { avgDesc: number; maxDesc: number; avgName: number } {
  const products = input.products;
  if (products && products.length > 0) {
    const descLens = products.map((p) => p.description?.trim().length ?? 0);
    const nameLens = products.map((p) => p.name?.length ?? 0);
    const avgDesc = descLens.reduce((s, n) => s + n, 0) / products.length;
    return {
      avgDesc,
      maxDesc: Math.max(0, ...descLens),
      avgName: nameLens.reduce((s, n) => s + n, 0) / products.length,
    };
  }
  const avgDesc = input.avgDescLen ?? 0;
  return {
    avgDesc,
    maxDesc: input.maxDescLen ?? avgDesc,
    avgName: input.avgNameLen ?? 0,
  };
}

/**
 * Density + layout for one category. Packing uses `capacity`;
 * the renderer uses typography, columns, and image vs list.
 */
export function getCategoryPresentation(input: CategoryPresentationInput): CategoryPresentation {
  const count = Math.max(0, input.productCount);
  const imageCoverage = count === 0 ? 0 : input.imageCount / count;
  const template = input.templateId ?? "elegant";
  const shared = (input.pageCategoryCount ?? 1) > 1;
  const { avgDesc, maxDesc, avgName } = descStats(input);
  const longCopy = avgDesc > 40 || maxDesc > 80 || avgName > 32;

  const preferList =
    Boolean(input.forceList) ||
    listTemplate(template) ||
    template === "split" ||
    imageCoverage < IMAGE_COVERAGE_THRESHOLD;

  const useCategoryHero = Boolean(input.hasCategoryImage) && preferList && !shared && count <= 10 && avgDesc < 40;

  let layout: CategoryLayoutKind;
  if (preferList) {
    layout = useCategoryHero ? "hero-list" : "list";
  } else if (count <= 3 && !shared) {
    layout = "hero-cards";
  } else {
    layout = "grid";
  }

  let density: "large" | "medium" | "compact" =
    count <= 3 ? "large" : count <= 12 ? "medium" : "compact";
  if (longCopy && density === "compact") density = "medium";

  let columns: 1 | 2 | 3 = 1;
  if (layout === "list" || layout === "hero-list") {
    if (count <= 1 || input.narrow) {
      columns = 1;
    } else if (maxDesc > 160 || avgDesc > 80) {
      columns = 1;
    } else if (avgDesc > 40 || maxDesc > 80) {
      columns = shared ? 1 : 2;
    } else if (count <= 3) {
      columns = shared ? 1 : 2;
    } else {
      columns = 2;
    }
  } else {
    // Cards: two across (the 2×2 the template shows); a long description is cut to a few lines
    // instead of turning the page into one wide card (was: one column once a text passed 80
    // characters, so "Image focus" printed one card per page).
    columns = count <= 1 ? 1 : 2;
  }

  const categoryLayout: CategoryPresentationStyle =
    layout === "grid" || layout === "hero-cards"
      ? "cards"
      : avgDesc < 8 && maxDesc < 20
        ? "compact-list"
        : "descriptive-list";

  const scale = clampFontScale(input.fontScale ?? 1);
  const titleSize = Math.round((density === "large" && !shared ? 32 : density === "compact" ? 26 : 30) * scale);
  const nameSize = Math.round((density === "large" ? 18 : density === "compact" ? 15 : 16) * scale);
  // Descriptions stay readable: never below 12px, also on "small".
  const descSize = Math.max(DESC_MIN_PX, Math.round((density === "large" ? 13 : DESC_MIN_PX) * scale));
  const priceSize = Math.round((density === "large" ? 17 : density === "compact" ? 14 : 16) * scale);
  const rowGap =
    categoryLayout === "descriptive-list"
      ? 16
      : density === "large"
        ? 18
        : density === "compact"
          ? 7
          : 11;

  const showProductImages = !preferList;
  const heightSettings: ProductHeightSettings = {
    columns,
    nameSize,
    descSize,
    showImage: showProductImages,
    layout: preferList ? "list" : "grid",
    narrow: input.narrow,
  };

  const headerH = Math.round(56 * scale) + (useCategoryHero ? 130 : 0);
  let contentHeight: number;
  const cards = layout === "grid" || layout === "hero-cards";
  let card: CardMetrics = cardMetrics(columns, input.narrow);
  /** List descriptions cut to this many lines (null = full text). */
  let listDescLines: number | null = null;
  if (cards && input.products && input.products.length > 0) {
    const products = input.products;
    const gridHeight = (metrics: CardMetrics) =>
      headerH + cardGridHeight(products, metrics, { nameSize, descSize, rowGap }, input.narrow ? 1 : metrics.columns);
    contentHeight = gridHeight(card);
    // A size picked in "Advanced": the largest cards that fit that space (the smallest if none does;
    // the category is then split, see expandCategoriesForDescriptionFit).
    if (input.budgetPx && !input.narrow && contentHeight > input.budgetPx) {
      const levels = cardLevels(products.length);
      card = levels.find((level) => gridHeight(level) <= input.budgetPx!) ?? levels[levels.length - 1]!;
      columns = card.columns;
      contentHeight = gridHeight(card);
    }
  } else if (input.products && input.products.length > 0) {
    const listHeight = (products: PdfMenuProductView[], cols: 1 | 2 | 3) => {
      const settings = { ...heightSettings, columns: cols };
      if (cols <= 1) {
        return headerH + products.reduce((sum, product) => sum + estimateProductHeight(product, settings) + rowGap, 0);
      }
      const [left, right] = splitBalanced(products, (product) => estimateProductHeight(product, settings));
      const colH = (list: PdfMenuProductView[]) =>
        list.reduce((sum, product) => sum + estimateProductHeight(product, settings) + rowGap, 0);
      return headerH + Math.max(colH(left), colH(right));
    };
    contentHeight = listHeight(input.products, columns);
    // A size picked in "Advanced" on a list: descriptions get shorter (4 → 3 → 2 → 1 line, then
    // names and prices only), each tried in the current columns and then in two, until the category
    // fits that space. Was: the size changed nothing in a list, so "quarter page" still printed the
    // full texts over two pages.
    if (input.budgetPx && contentHeight > input.budgetPx) {
      const clamped = (lines: number, cols: 1 | 2 | 3) =>
        input.products!.map((p) => ({
          ...p,
          description: clampCardDescription(p.description ?? "", { columns: cols, imageHeight: 0, charsPerLine: charsPerLineForColumns(cols, input.narrow), descLines: lines }),
        }));
      const colOptions: (1 | 2 | 3)[] = columns === 1 && !input.narrow && input.products.length >= 2 ? [1, 2] : [columns];
      let chosen: { lines: number; cols: 1 | 2 | 3 } = { lines: 0, cols: colOptions[colOptions.length - 1]! };
      search: for (const lines of [4, 3, 2, 1, 0]) {
        for (const cols of colOptions) {
          if (listHeight(clamped(lines, cols), cols) <= input.budgetPx) {
            chosen = { lines, cols };
            break search;
          }
        }
      }
      listDescLines = chosen.lines;
      columns = chosen.cols;
      contentHeight = listHeight(clamped(chosen.lines, chosen.cols), chosen.cols);
    }
  } else {
    const descExtra = estimateLines("x".repeat(Math.round(avgDesc)), charsPerLineForColumns(columns, input.narrow)) *
      (descSize * 1.7);
    const itemH =
      layout === "grid" || layout === "hero-cards"
        ? (density === "large" ? 220 : density === "medium" ? 168 : 128) + descExtra
        : (density === "large" ? 52 : density === "compact" ? 34 : 42) + descExtra;
    const rows = Math.ceil(Math.max(count, 1) / columns);
    contentHeight = headerH + rows * itemH + rowGap * Math.max(0, rows - 1);
  }

  let fraction: number;
  if (layout === "list" || layout === "hero-list") {
    if (count <= 3) fraction = 0.25;
    else if (count <= 8) fraction = 0.5;
    else if (count <= 10) fraction = 0.75;
    else fraction = 1;
  } else if (template === "image-focus") {
    if (count <= 2) fraction = 0.5;
    else if (count <= 4) fraction = 0.75;
    else fraction = 1;
  } else if (count <= 3) {
    fraction = 0.5;
  } else if (count <= 6) {
    fraction = 0.75;
  } else {
    fraction = 1;
  }

  const heightFraction = contentHeight / PAGE_BODY_HEIGHT_PX;
  fraction = Math.max(fraction, heightFraction);

  const capacity = snapCapacity(fraction);

  return {
    layout,
    categoryLayout,
    columns,
    estimatedHeight: Math.round(contentHeight),
    contentHeight: Math.round(contentHeight),
    preferredPageFraction: capacity / 100,
    capacity,
    imageCoverage,
    productCount: count,
    density,
    titleSize,
    nameSize,
    descSize,
    priceSize,
    rowGap,
    showProductImages,
    useCategoryHero,
    preferList,
    avgDescLen: avgDesc,
    maxDescLen: maxDesc,
    card,
    listDescLines,
    listCharsPerLine: charsPerLineForColumns(columns, input.narrow),
  };
}

export function estimateCategoryHeight(input: CategoryPresentationInput, templateId?: PageTemplateId): number {
  return getCategoryPresentation({ ...input, templateId: templateId ?? input.templateId }).contentHeight;
}

export function productRowWeight(
  product: Pick<PdfMenuProductView, "name" | "description" | "image">,
  columns: 1 | 2 | 3 = 2
): number {
  return estimateProductHeight(product, {
    columns,
    nameSize: 16,
    descSize: DESC_MIN_PX,
    layout: "list",
  });
}

/** Greedy height balance — not a naive half split. */
export function splitBalanced<T>(items: T[], weight: (item: T) => number): [T[], T[]] {
  const left: T[] = [];
  const right: T[] = [];
  let leftH = 0;
  let rightH = 0;
  for (const item of items) {
    const w = Math.max(1, weight(item));
    if (leftH <= rightH) {
      left.push(item);
      leftH += w;
    } else {
      right.push(item);
      rightH += w;
    }
  }
  return [left, right];
}

export function splitProductsToPageChunks(
  products: PdfMenuProductView[],
  baseInput: Omit<CategoryPresentationInput, "productCount" | "products">,
  budgetPx: number = PAGE_CONTENT_BUDGET_PX
): PdfMenuProductView[][] {
  if (products.length === 0) return [[]];
  const chunks: PdfMenuProductView[][] = [];
  let current: PdfMenuProductView[] = [];

  const heightOf = (list: PdfMenuProductView[]) =>
    getCategoryPresentation({
      ...baseInput,
      productCount: list.length,
      imageCount: list.filter((p) => Boolean(p.image)).length,
      products: list,
    }).contentHeight;

  for (const product of products) {
    if (current.length === 0) {
      current = [product];
      continue;
    }
    if (heightOf([...current, product]) > budgetPx) {
      chunks.push(current);
      current = [product];
    } else {
      current.push(product);
    }
  }
  if (current.length) chunks.push(current);
  return chunks;
}

const SIZE_CAPACITY: Record<Exclude<PdfPageSize, "AUTO">, 25 | 50 | 75 | 100> = {
  QUARTER: 25,
  HALF: 50,
  THREE_QUARTERS: 75,
  FULL: 100,
};

/**
 * Sharing a page: the usable height of a page body (measured: 1123 − 2 × 52 margins − footer), and
 * what a category adds on a shared page besides its content (its box: 22 + 20 padding, border, and
 * half the 18px gap to the other box). Was not counted, so two categories could overflow a page.
 */
export const PAGE_FIT_PX = 960;
export const SHARED_BOX_PX = 56;

/** The content height (px) a size smaller than a page leaves a category; undefined for Auto / Full. */
export function sizeBudgetPx(size: PdfPageSize | undefined): number | undefined {
  if (!size || size === "AUTO" || size === "FULL") return undefined;
  return (PAGE_FIT_PX * SIZE_CAPACITY[size]) / 100 - SHARED_BOX_PX;
}

/** The share of a page (%) a part with this content height needs when it shares the page. */
export function fitPercent(contentHeight: number): number {
  return Math.min(100, Math.ceil(((contentHeight + SHARED_BOX_PX) / PAGE_FIT_PX) * 100));
}

export interface ExpandOptions {
  /** Wizard text size (see CategoryPresentationInput.fontScale). */
  fontScale?: number;
  /** "Continued" parts joined back into the part before them. */
  mergedPartIds?: readonly string[];
  /** Size chosen per part id ("<category>__p2"); a part without one uses its category's size. */
  partSizes?: Readonly<Record<string, PdfPageSize>>;
}

/**
 * Splits a category that does not fit its space into parts ("<id>", "<id>__p2", …).
 * A size picked in "Advanced" (¼ ½ ¾) is kept: a category that fits takes that space; a longer one
 * fills full pages and its last part takes that space, so another category can share that page
 * (never the part before it). Was: a split category always became full pages, whatever was picked.
 * Parts in `mergedPartIds` are drawn together with the part before them.
 */
export function expandCategoriesForDescriptionFit(
  cats: PdfMenuCategoryWithProducts[],
  templateId?: PageTemplateId,
  options: ExpandOptions = {}
): PdfMenuCategoryWithProducts[] {
  const merged = new Set(options.mergedPartIds ?? []);
  const out: PdfMenuCategoryWithProducts[] = [];
  for (const cat of cats) {
    const visible = cat.products.filter((p) => p.visible);
    if (visible.length === 0) {
      out.push(cat);
      continue;
    }
    const base = {
      templateId: templateId ?? "elegant",
      hasCategoryImage: Boolean(cat.category.image),
      imageCount: visible.filter((p) => Boolean(p.image)).length,
      avgNameLen: visible.reduce((s, p) => s + p.name.length, 0) / Math.max(1, visible.length),
      avgDescLen: visible.reduce((s, p) => s + (p.description?.length ?? 0), 0) / Math.max(1, visible.length),
      fontScale: options.fontScale,
    };
    const categorySize = cat.setting.pageSize;
    const chunks = splitProductsToPageChunks(visible, base);
    // A size smaller than a page, on a category longer than that: full pages first, and the last
    // part takes the chosen size, so the next category can fill the rest of that page.
    // A category that fits one page is never split for a size: it shrinks to fit that space, or
    // takes the next size up if even names and prices do not fit (step 3 says so).
    const sizeBudget = sizeBudgetPx(categorySize);
    if (sizeBudget && chunks.length > 1) {
      const budget = sizeBudget;
      const heightOf = (list: PdfMenuProductView[]) =>
        getCategoryPresentation({ ...base, productCount: list.length, imageCount: list.filter((p) => Boolean(p.image)).length, products: list, budgetPx: budget }).contentHeight;
      const last = chunks.pop()!;
      let cut = last.length - 1;
      while (cut > 0 && heightOf(last.slice(cut - 1)) <= budget) cut--;
      if (cut > 0) chunks.push(last.slice(0, cut));
      chunks.push(last.slice(cut));
    }
    const split = chunks.length > 1;

    // Join merged parts into the part before them; ids keep the original part number.
    const parts: { index: number; products: PdfMenuProductView[]; joined: boolean }[] = [];
    chunks.forEach((products, index) => {
      const id = continuationCategoryId(cat.setting.categoryId, index);
      const previous = parts[parts.length - 1];
      if (index > 0 && previous && merged.has(id)) {
        previous.products = [...previous.products, ...products];
        previous.joined = true;
      } else {
        parts.push({ index, products, joined: false });
      }
    });

    parts.forEach(({ index, products }, position) => {
      const partId = continuationCategoryId(cat.setting.categoryId, index);
      const lastPart = position === parts.length - 1;
      // The chosen size goes to the whole category when it fits, else to its last part; the parts
      // before it are full pages. A size saved for one part (older drafts) still wins.
      // (The first part's id is the category's own id, whose size is `categorySize` itself.)
      const ownSize = index > 0 ? options.partSizes?.[partId] : undefined;
      const size: PdfPageSize = ownSize ?? (split && !lastPart ? "AUTO" : categorySize);
      const budgetPx = sizeBudgetPx(size);
      const presentation = getCategoryPresentation({
        ...base,
        productCount: products.length,
        imageCount: products.filter((p) => Boolean(p.image)).length,
        products,
        budgetPx,
      });
      // ¼ ½ ¾: that share when the part fits it (shrunk as needed), else the next size up that does.
      const sizedShare = (): number => {
        const chosen = SIZE_CAPACITY[size as Exclude<PdfPageSize, "AUTO">];
        if (!budgetPx || presentation.contentHeight <= budgetPx) return chosen;
        return Math.max(chosen, snapCapacity(fitPercent(presentation.contentHeight) / 100));
      };
      const computedSize = size !== "AUTO" ? sizedShare() : split ? 100 : presentation.capacity;
      const fitPct = computedSize >= 100 ? 100 : size !== "AUTO" ? computedSize : fitPercent(presentation.contentHeight);
      // A smaller part may share a page; a full-size one starts its own, as before.
      const ownPage = index > 0 && computedSize >= 100;
      out.push({
        ...cat,
        products,
        computedSize,
        fitPct,
        continuation: Boolean(cat.continuation) || index > 0,
        setting: {
          ...cat.setting,
          pageSize: size,
          categoryId: partId,
          startOnNewPage: ownPage || cat.setting.startOnNewPage,
        },
        category: {
          ...cat.category,
          // Clean name; the parts after the first carry `continuation` (suffix added when drawing).
          name: baseCategoryName(cat.category.name),
        },
      });
    });
  }
  return out;
}

export function pageUtilization(sizes: number[]): number {
  return Math.min(100, sizes.reduce((sum, size) => sum + size, 0));
}

export function suggestedSizeName(capacity: 25 | 50 | 75 | 100) {
  return SIZE_NAME[capacity];
}

export function twoCategoryOrientation(counts: number[]): "stacked" | "side" {
  if (counts.length < 2) return "stacked";
  const [a, b] = counts;
  const total = (a ?? 0) + (b ?? 0);
  const max = Math.max(a ?? 0, b ?? 0);
  if (max >= 8 || total >= 12) return "stacked";
  if ((a ?? 0) <= 6 && (b ?? 0) <= 6) return "side";
  return "stacked";
}
