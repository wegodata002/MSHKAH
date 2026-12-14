import type { Category, Product } from "@/types";
import { localizedField } from "@/lib/settings/localized";
import type {
  MenuPage,
  PageCustomSettings,
  PageTemplateId,
  PdfMenuCategoryWithProducts,
  PdfMenuDraft,
  PdfMenuProductView,
  PdfMenuTemplate,
} from "@/types/pdf-menu";
import { DEFAULT_CATEGORY_SETTING, DEFAULT_COVER_SETTINGS, DEFAULT_FOOTER_SETTINGS, DEFAULT_QR_SETTINGS, MENU_FONT_SCALE } from "@/types/pdf-menu";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { isPublicMenuProduct } from "@/lib/menu/category-tree";
import type { Locale } from "@/lib/i18n/types";
import { packCategories, makeCoverPage } from "@/lib/pdf-menu/pagination-engine";
import { getPageTemplate } from "@/lib/pdf-menu/page-templates";
import { getColorTheme } from "@/lib/pdf-menu/color-themes";
import { menuDirection, menuTexts, resolveMenuLanguage } from "@/lib/pdf-menu/menu-language";
import {
  expandCategoriesForDescriptionFit,
  getCategoryPresentation,
  IMAGE_COVERAGE_THRESHOLD,
  isContinuationCategoryId,
  sourceCategoryId,
  twoCategoryOrientation,
} from "@/lib/pdf-menu/presentation";
import type { AppSettings } from "@/services/settingsService";

function pickPageTemplate(
  cats: PdfMenuCategoryWithProducts[],
  globalTemplate: PageTemplateId,
  override?: PageTemplateId
): PageTemplateId {
  if (override) return override;
  if (cats.length >= 2) return "two-categories";
  const products = cats.flatMap((c) => c.products);
  const imageRatio = products.length === 0 ? 0 : products.filter((p) => Boolean(p.image)).length / products.length;
  if (imageRatio < IMAGE_COVERAGE_THRESHOLD && globalTemplate === "image-focus") {
    return "elegant";
  }
  return globalTemplate;
}

/** The draft's text size as a factor (1 for a draft saved before text sizes existed). */
export function draftFontScale(draft: Pick<PdfMenuDraft, "fontScale">): number {
  return MENU_FONT_SCALE[draft.fontScale] ?? 1;
}

export function isProductExcluded(draft: PdfMenuDraft, productId: string): boolean {
  return draft.excludedProductIds.includes(productId);
}

function toView(product: Product, locale: Locale): PdfMenuProductView {
  return {
    id: product.id,
    name: getLocalizedName(product, locale),
    description: locale === "ar" ? product.description_ar : locale === "he" ? product.description_he : product.description_en,
    price: product.price,
    image: product.image,
    visible: true,
    sortOrder: product.sortOrder,
  };
}

/**
 * On the printed menu: available now and on the public menu (not hidden, not a test product: the same
 * check as the site's menu). The layout is unchanged.
 */
export function isOnPrintedMenu(product: Product): boolean {
  return product.available && isPublicMenuProduct(product);
}

export function selectedCategoriesWithProducts(
  draft: PdfMenuDraft,
  categories: Category[],
  products: Product[],
  locale: Locale
): PdfMenuCategoryWithProducts[] {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const result: PdfMenuCategoryWithProducts[] = [];

  draft.selectedCategoryIds.forEach((id, index) => {
    const cat = catMap.get(id);
    if (!cat) return;
    const catProducts = products
      .filter((p) => p.categoryId === id && isOnPrintedMenu(p))
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .filter((p) => !isProductExcluded(draft, p.id))
      .map((p) => toView(p, locale));
    if (catProducts.length === 0) return;

    const sizeOverride = draft.categorySizes[id];
    const presentation = getCategoryPresentation({
      productCount: catProducts.length,
      imageCount: catProducts.filter((p) => Boolean(p.image)).length,
      avgNameLen: catProducts.reduce((s, p) => s + p.name.length, 0) / Math.max(1, catProducts.length),
      avgDescLen: catProducts.reduce((s, p) => s + p.description.length, 0) / Math.max(1, catProducts.length),
      templateId: draft.templateId,
      hasCategoryImage: Boolean(cat.image),
      products: catProducts,
      fontScale: draftFontScale(draft),
    });
    const computedSize =
      sizeOverride && sizeOverride !== "AUTO"
        ? sizeOverride === "QUARTER"
          ? 25
          : sizeOverride === "HALF"
            ? 50
            : sizeOverride === "THREE_QUARTERS"
              ? 75
              : 100
        : presentation.capacity;

    result.push({
      setting: {
        ...DEFAULT_CATEGORY_SETTING,
        id: "",
        templateId: "wizard",
        categoryId: id,
        sortOrder: index,
        pageSize: sizeOverride ?? "AUTO",
      },
      category: { id, name: getLocalizedName(cat, locale), image: cat.image },
      products: catProducts,
      computedSize,
    });
  });

  return expandCategoriesForDescriptionFit(result, draft.templateId, {
    fontScale: draftFontScale(draft),
    mergedPartIds: draft.mergedPartIds ?? [],
    partSizes: draft.categorySizes,
  });
}

/** Parts the manager took off the pages in step 3. */
export function hiddenPartSet(draft: Pick<PdfMenuDraft, "hiddenPartIds">): Set<string> {
  return new Set(draft.hiddenPartIds ?? []);
}

/** The parts that go on pages (everything selected, minus what was taken off in step 3). */
export function visibleParts(draft: PdfMenuDraft, cats: PdfMenuCategoryWithProducts[]): PdfMenuCategoryWithProducts[] {
  const hidden = hiddenPartSet(draft);
  return cats.filter((c) => !hidden.has(c.setting.categoryId));
}

/**
 * A page id that stays the same while the pages do (so a page template picked in step 4 is kept),
 * and never repeats one already in use.
 */
function stablePageId(index: number, categoryIds: string[], taken: Set<string>): string {
  const base = `wpage_${index + 1}_${categoryIds[0] ?? "empty"}`;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  taken.add(id);
  return id;
}

export function autoPackCategoryIds(cats: PdfMenuCategoryWithProducts[]): string[][] {
  return packCategories(cats).map((group) => group.map((c) => c.setting.categoryId));
}

function themeSettings(draft: PdfMenuDraft, isCover: boolean): PageCustomSettings {
  const theme = getColorTheme(draft.colorThemeId, draft.customColors);
  const template = getPageTemplate(draft.templateId);
  return {
    ...template.defaultSettings,
    backgroundColor: isCover ? theme.coverBg : theme.colors.background,
    accentColor: theme.colors.accent,
    textColor: isCover ? theme.coverText : theme.colors.text,
    headingColor: isCover ? theme.coverText : theme.colors.primary,
    backgroundImageUrl: "",
  };
}

export function buildWizardMenuTemplate(
  draft: PdfMenuDraft,
  settings: AppSettings,
  qrDataUrl: string,
  orderUrl: string
): PdfMenuTemplate {
  // The wizard passes the menu language it resolved; a draft without one stays Arabic, as before.
  const language = resolveMenuLanguage(draft, "ar");
  const texts = menuTexts(language);
  const businessName = localizedField(settings.storeName, settings.storeNameI18n, language);
  return {
    id: "wizard",
    name: texts.templateName,
    active: true,
    language,
    direction: menuDirection(language),
    arrangeMode: draft.layoutMode,
    fontScale: draftFontScale(draft),
    imageFit: draft.imageFit === "contain" ? "contain" : "cover",
    coverSettings: {
      ...DEFAULT_COVER_SETTINGS,
      enabled: draft.showCover,
      logoUrl: draft.showLogo ? draft.logoOverrideUrl || settings.logoUrl : "",
      backgroundUrl: settings.storeImageUrl,
      businessName,
      subtitle: texts.coverSubtitle,
      phone: settings.phone,
      instagram: settings.social.instagram,
      whatsapp: settings.social.whatsapp,
      qrUrl: draft.showQr ? qrDataUrl : "",
      showQr: draft.showQr && Boolean(qrDataUrl || orderUrl),
    },
    footerSettings: {
      ...DEFAULT_FOOTER_SETTINGS,
      enabled: true,
      businessName,
      phone: settings.phone,
      instagram: settings.social.instagram,
      website: orderUrl,
      showPageNumber: true,
    },
    qrSettings: {
      ...DEFAULT_QR_SETTINGS,
      enabled: draft.showQr,
      url: orderUrl,
      position: "cover",
    },
    createdAt: "",
    updatedAt: "",
  };
}

export function buildWizardPages(
  draft: PdfMenuDraft,
  cats: PdfMenuCategoryWithProducts[],
  settings: AppSettings,
  qrDataUrl: string,
  orderUrl: string
): { pages: MenuPage[]; menuTemplate: PdfMenuTemplate } {
  // A part whose earlier parts were all taken off is the first one printed: no "— continued".
  const seenSources = new Set<string>();
  const shown = visibleParts(draft, cats).map((c) => {
    const source = sourceCategoryId(c.setting.categoryId);
    const first = !seenSources.has(source);
    seenSources.add(source);
    return first && c.continuation ? { ...c, continuation: false } : c;
  });
  const byId = new Map(shown.map((c) => [c.setting.categoryId, c]));
  const menuTemplate = buildWizardMenuTemplate(draft, settings, qrDataUrl, orderUrl);
  const globalTemplate = draft.templateId;

  // The same pages step 3 shows, with the same ids, so a page template picked in step 4 applies in
  // auto mode too (was: fresh random ids on every build, so those picks were never used).
  const slots = syncPageOrder(draft, cats)
    .map((slot) => ({
      id: slot.id,
      cats: slot.categoryIds.map((id) => byId.get(id)).filter((c): c is PdfMenuCategoryWithProducts => Boolean(c)),
    }))
    .filter((s) => s.cats.length > 0);

  const contentPages: MenuPage[] = slots.map((slot, index) => {
    const override = draft.pageTemplateOverrides[slot.id];
    const pageTemplateId = pickPageTemplate(slot.cats, globalTemplate, override);
    // Side by side only without descriptions: in half-width columns a description runs to many more
    // lines than the page layout counted (stacked, each keeps the full width it was measured at).
    const sideBySide =
      slot.cats.length === 2 &&
      twoCategoryOrientation(slot.cats.map((c) => c.products.length)) === "side" &&
      !slot.cats.some((c) => c.products.some((p) => (p.description ?? "").trim()));
    return {
      id: slot.id,
      pageNumber: 0,
      sortOrder: index,
      pageTemplateId,
      pageKind: "content",
      usedCapacity: slot.cats.reduce((s, c) => s + c.computedSize, 0),
      categories: slot.cats,
      locked: false,
      customSettings: {
        ...themeSettings(draft, false),
        columns: slot.cats.length >= 2 ? (sideBySide ? 2 : 1) : themeSettings(draft, false).columns,
      },
      recommendedTemplateId: pageTemplateId,
    };
  });

  const pages: MenuPage[] = [];
  if (draft.showCover) {
    const cover = { ...makeCoverPage(menuTemplate.coverSettings), id: "wpage_cover" };
    cover.customSettings = {
      ...themeSettings(draft, true),
      backgroundImageUrl: menuTemplate.coverSettings.backgroundUrl || "",
    };
    pages.push(cover);
  }
  pages.push(...contentPages);

  const numbered = pages.map((page, index) => ({
    ...page,
    sortOrder: index,
    pageNumber: index + 1,
  }));

  return { pages: numbered, menuTemplate };
}

export function draftFromPackedPages(cats: PdfMenuCategoryWithProducts[]): PdfMenuDraft["pageOrder"] {
  const taken = new Set<string>();
  return autoPackCategoryIds(cats).map((ids, index) => ({ id: stablePageId(index, ids, taken), categoryIds: ids }));
}

export function prunePageOrder(pageOrder: PdfMenuDraft["pageOrder"], selectedIds: string[]): PdfMenuDraft["pageOrder"] {
  const allowed = new Set(selectedIds);
  return pageOrder
    .map((slot) => ({
      ...slot,
      categoryIds: slot.categoryIds.filter((id) => allowed.has(id) || allowed.has(sourceCategoryId(id))),
    }))
    .filter((slot) => slot.categoryIds.length > 0);
}

/**
 * The pages for the current draft. Returns `draft.pageOrder` itself when nothing changed (so the
 * wizard can compare by reference).
 *  - auto: packed again from the parts on pages; page ids are kept by position.
 *  - manual: the manager's pages as they are. Parts that no longer exist leave; a part that is new
 *    (a category added, a part split off again) gets its own page: a "continued" part right after
 *    the page of the part before it, anything else at the end. A part taken off the pages keeps its
 *    place in the order, so "return" puts it back where it was.
 */
export function syncPageOrder(draft: PdfMenuDraft, cats: PdfMenuCategoryWithProducts[]): PdfMenuDraft["pageOrder"] {
  const hidden = hiddenPartSet(draft);
  if (draft.layoutMode === "auto" || draft.pageOrder.length === 0) {
    const packed = autoPackCategoryIds(visibleParts(draft, cats));
    if (
      packed.length === draft.pageOrder.length &&
      packed.every((group, i) => draft.pageOrder[i]?.categoryIds.join(",") === group.join(","))
    ) {
      return draft.pageOrder;
    }
    const taken = new Set<string>();
    return packed.map((categoryIds, index) => {
      const kept = draft.pageOrder[index]?.id;
      if (kept && !taken.has(kept)) {
        taken.add(kept);
        return { id: kept, categoryIds };
      }
      return { id: stablePageId(index, categoryIds, taken), categoryIds };
    });
  }
  const ids = cats.map((c) => c.setting.categoryId);
  const allowed = new Set(ids);
  const pruned = draft.pageOrder
    .map((slot) => ({ ...slot, categoryIds: slot.categoryIds.filter((id) => allowed.has(id)) }))
    .filter((slot) => slot.categoryIds.length > 0);
  const known = new Set(pruned.flatMap((p) => p.categoryIds));
  const missing = ids.filter((id) => !known.has(id) && !hidden.has(id));
  const unchanged =
    missing.length === 0 &&
    pruned.length === draft.pageOrder.length &&
    pruned.every((slot, i) => slot.categoryIds.length === draft.pageOrder[i]?.categoryIds.length);
  if (unchanged) return draft.pageOrder;

  const taken = new Set(pruned.map((p) => p.id));
  const out = [...pruned];
  for (const id of missing) {
    const slot = { id: stablePageId(out.length, [id], taken), categoryIds: [id] };
    if (isContinuationCategoryId(id)) {
      const before = ids[ids.indexOf(id) - 1];
      const at = before ? out.findIndex((p) => p.categoryIds.includes(before)) : -1;
      if (at >= 0) {
        out.splice(at + 1, 0, slot);
        continue;
      }
    }
    out.push(slot);
  }
  return out;
}
