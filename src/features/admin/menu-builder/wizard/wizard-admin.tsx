"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale } from "@/components/providers/locale-provider";
import { resolveMenuLanguage } from "@/lib/pdf-menu/menu-language";
import { useAllCategories, useAllProducts } from "@/hooks/useProducts";
import { useSettings } from "@/hooks/useSettings";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { BRAND } from "@/lib/brand";
import { DEFAULT_FULFILLMENT } from "@/lib/fulfillment/settings";
import { cn } from "@/lib/utils";
import {
  DEFAULT_PDF_DRAFT,
  type ArrangeMode,
  type PdfMenuDraft,
  type PdfPageSize,
  type WizardStep,
} from "@/types/pdf-menu";
import { loadPdfDraft, savePdfDraft } from "@/lib/pdf-menu/draft-storage";
import {
  buildWizardPages,
  hiddenPartSet,
  selectedCategoriesWithProducts,
  syncPageOrder,
} from "@/lib/pdf-menu/build-wizard-pages";
import { createPageId } from "@/lib/pdf-menu/pagination-engine";
import { joinedPartsByTarget } from "@/lib/pdf-menu/layout-edits";
import { sourceCategoryId } from "@/lib/pdf-menu/presentation";
import { makeQrDataUrl } from "@/lib/pdf-menu/qr";
import { getPublicOrderUrl } from "@/lib/site-url";
import type { AppSettings } from "@/services/settingsService";
import { exportMenuPdf } from "../pdf-exporter";
import { A4Stage } from "../a4-stage";
import { MenuPageRenderer } from "../menu-page-renderer";
import { StepCategories } from "./step-categories";
import { StepProducts } from "./step-products";
import { StepLayout } from "./step-layout";
import { StepDesign } from "./step-design";
import { StepPreview } from "./step-preview";
import { fillText, wizardCategoryNames } from "./wizard-text";

const STEPS: WizardStep[] = [1, 2, 3, 4, 5];

const FALLBACK_SETTINGS: AppSettings = {
  storeName: BRAND.name,
  storeNameI18n: {},
  addressI18n: {},
  hoursNote: {},
  about: {},
  logoUrl: BRAND.logo,
  storeImageUrl: BRAND.store,
  adminLoginImageUrl: "",
  showProductThumbnails: true,
  printFailureEmail: false,
  phone: "",
  address: "",
  hours: "",
  openingHours: null,
  fulfillment: DEFAULT_FULFILLMENT,
  currency: "ILS",
  theme: { primary: "#3D2B24", accent: "#007A80", background: "#F8F3ED" },
  seo: { title: BRAND.name, description: BRAND.taglineAlt },
  social: { instagram: "", facebook: "", whatsapp: "" },
  mapsUrl: "",
  faviconUrl: BRAND.logo,
};

export function PdfMenuWizard() {
  const { locale, t, dir } = useLocale();
  const { categories, loading: categoriesLoading } = useAllCategories();
  const { products, loading: productsLoading } = useAllProducts();
  const dataReady = !categoriesLoading && !productsLoading;
  const { settings } = useSettings();
  const appSettings = settings ?? FALLBACK_SETTINGS;

  const [draft, setDraft] = useState<PdfMenuDraft>(DEFAULT_PDF_DRAFT);
  const [ready, setReady] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [exportError, setExportError] = useState("");
  const [exportSuccess, setExportSuccess] = useState(false);
  const [exportWarning, setExportWarning] = useState("");
  /** Page shown in the side live preview (index into all pages, cover included). */
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  /** A category whose page the live preview should turn to once the pages are laid out again. */
  const [previewFocus, setPreviewFocus] = useState<string | null>(null);

  useEffect(() => {
    setDraft(loadPdfDraft());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    savePdfDraft(draft);
    setSavedFlash(true);
    const t = window.setTimeout(() => setSavedFlash(false), 1600);
    return () => window.clearTimeout(t);
  }, [draft, ready]);

  const orderUrl = getPublicOrderUrl();

  useEffect(() => {
    if (!draft.showQr) {
      setQrDataUrl("");
      return;
    }
    let cancelled = false;
    makeQrDataUrl(orderUrl).then((url) => {
      if (!cancelled) setQrDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [draft.showQr, orderUrl]);

  // Was: a new template in auto mode emptied the page order, which dropped the per-page templates
  // picked in step 4. The order is now kept in step with the parts by the effect below.
  const patch = useCallback((partial: Partial<PdfMenuDraft>) => {
    setDraft((prev) => ({ ...prev, ...partial }));
  }, []);

  const liveCategories = useMemo(
    () => categories.filter((c) => c.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const productCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of products) {
      if (!p.available || !p.active) continue;
      counts[p.categoryId] = (counts[p.categoryId] ?? 0) + 1;
    }
    return counts;
  }, [products]);

  // The printed menu's language: picked in the design step, else the interface language.
  const menuLanguage = resolveMenuLanguage(draft, locale);
  const menuDraft = useMemo(() => ({ ...draft, menuLanguage }), [draft, menuLanguage]);

  const packedCats = useMemo(
    () => selectedCategoriesWithProducts(draft, liveCategories, products, menuLanguage),
    [draft, liveCategories, products, menuLanguage]
  );

  const built = useMemo(
    () => buildWizardPages(menuDraft, packedCats, appSettings, qrDataUrl, orderUrl),
    [menuDraft, packedCats, appSettings, qrDataUrl, orderUrl]
  );

  // Keep the saved page order in step with the parts (a new size, text size, template, language,
  // a part removed or joined…), so going back and forth never loses the arrangement. Waits for the
  // menu to load: with no products yet, every page would look gone.
  useEffect(() => {
    if (!ready || !dataReady || packedCats.length === 0) return;
    const synced = syncPageOrder(draft, packedCats);
    if (synced !== draft.pageOrder) setDraft((prev) => (prev === draft ? { ...prev, pageOrder: synced } : prev));
  }, [ready, dataReady, draft, packedCats]);

  // Turn the live preview to the page of the category just changed in step 3.
  useEffect(() => {
    if (!previewFocus) return;
    const index = built.pages.findIndex((page) => page.categories.some((c) => sourceCategoryId(c.setting.categoryId) === previewFocus));
    if (index >= 0) setPreviewIndex(index);
    setPreviewFocus(null);
  }, [previewFocus, built.pages]);

  const partIds = useMemo(() => packedCats.map((c) => c.setting.categoryId), [packedCats]);
  /** The share of a page each category with a ¼ ½ ¾ size really takes (more when it cannot fit). */
  const sizeTaken = useMemo(() => {
    const taken: Record<string, number> = {};
    for (const part of packedCats) taken[sourceCategoryId(part.setting.categoryId)] = part.computedSize;
    return taken;
  }, [packedCats]);
  const joinedInto = useMemo(() => joinedPartsByTarget(partIds, draft.mergedPartIds), [partIds, draft.mergedPartIds]);

  const categoryNames = useMemo(() => {
    // In the interface language, like steps 1–2 (the printed menu has its own language).
    const interfaceNames: Record<string, string> = {};
    for (const c of liveCategories) interfaceNames[c.id] = getLocalizedName(c, locale);
    const ids = [...packedCats.map((c) => c.setting.categoryId), ...draft.pageOrder.flatMap((slot) => slot.categoryIds), ...draft.hiddenPartIds];
    return wizardCategoryNames(interfaceNames, ids, locale);
  }, [liveCategories, locale, packedCats, draft.pageOrder, draft.hiddenPartIds]);

  const selectedProductCount = useMemo(() => {
    const excluded = new Set(draft.excludedProductIds);
    return products.filter(
      (p) =>
        draft.selectedCategoryIds.includes(p.categoryId) &&
        p.available &&
        p.active &&
        !excluded.has(p.id)
    ).length;
  }, [products, draft.selectedCategoryIds, draft.excludedProductIds]);

  const canContinue =
    draft.currentStep === 1
      ? draft.selectedCategoryIds.length > 0
      : draft.currentStep === 2
        ? selectedProductCount > 0
        : draft.currentStep === 3
          ? packedCats.length > 0
          : draft.currentStep === 5
            ? built.pages.length > 0
            : true;

  const goTo = (step: WizardStep) => {
    let next = { ...draft, currentStep: step };
    if (step >= 3) {
      next = { ...next, pageOrder: syncPageOrder(next, packedCats) };
    }
    setDraft(next);
  };

  const nextStep = () => {
    if (!canContinue || draft.currentStep >= 5) return;
    goTo((draft.currentStep + 1) as WizardStep);
  };

  const prevStep = () => {
    if (draft.currentStep <= 1) return;
    patch({ currentStep: (draft.currentStep - 1) as WizardStep });
  };

  const setLayoutMode = (mode: ArrangeMode) => {
    const next = { ...draft, layoutMode: mode };
    setDraft({ ...next, pageOrder: syncPageOrder({ ...next, layoutMode: mode }, packedCats) });
  };

  const movePage = (index: number, dir: -1 | 1) => {
    // Step over pages that only hold parts taken off the menu (they are not shown).
    const hidden = hiddenPartSet(draft);
    let to = index + dir;
    while (to >= 0 && to < draft.pageOrder.length && draft.pageOrder[to]!.categoryIds.every((id) => hidden.has(id))) to += dir;
    if (to < 0 || to >= draft.pageOrder.length) return;
    const next = [...draft.pageOrder];
    const [item] = next.splice(index, 1);
    if (!item) return;
    next.splice(to, 0, item);
    patch({ layoutMode: "manual", pageOrder: next });
  };

  const moveCategory = (fromPage: number, categoryId: string, toPage: number) => {
    if (fromPage === toPage) return;
    const next = draft.pageOrder.map((slot) => ({ ...slot, categoryIds: [...slot.categoryIds] }));
    // toPage = one past the last page: a new page at the end.
    if (toPage === next.length) next.push({ id: createPageId(), categoryIds: [] });
    const source = next[fromPage];
    const dest = next[toPage];
    if (!source || !dest) return;
    source.categoryIds = source.categoryIds.filter((id) => id !== categoryId);
    dest.categoryIds = [...dest.categoryIds, categoryId];
    patch({
      layoutMode: "manual",
      pageOrder: next.filter((slot) => slot.categoryIds.length > 0),
    });
  };

  /**
   * Apply a step-3 change and lay the pages out for it right away. `focus`: the category it was
   * about — the live preview turns to its page, so the change is seen (was: the preview stayed on
   * whatever page it showed, often another category, and looked unchanged).
   */
  const commitLayout = (next: PdfMenuDraft, focus?: string) => {
    setDraft({ ...next, pageOrder: syncPageOrder(next, selectedCategoriesWithProducts(next, liveCategories, products, menuLanguage)) });
    if (focus) setPreviewFocus(sourceCategoryId(focus));
  };

  const hidePart = (partId: string) => {
    commitLayout({ ...draft, hiddenPartIds: [...new Set([...draft.hiddenPartIds, partId])] });
  };

  const restorePart = (partId: string) => {
    commitLayout({ ...draft, hiddenPartIds: draft.hiddenPartIds.filter((id) => id !== partId) }, partId);
  };

  const mergePart = (partId: string) => {
    commitLayout({
      ...draft,
      mergedPartIds: [...new Set([...draft.mergedPartIds, partId])],
      hiddenPartIds: draft.hiddenPartIds.filter((id) => id !== partId),
    }, partId);
  };

  const splitParts = (partIds: string[]) => {
    const drop = new Set(partIds);
    commitLayout({ ...draft, mergedPartIds: draft.mergedPartIds.filter((id) => !drop.has(id)) }, partIds[0]);
  };

  /** Everything step 3 decides goes back to automatic; products, design and language stay. */
  const resetLayout = () => {
    commitLayout({ ...draft, layoutMode: "auto", pageOrder: [], hiddenPartIds: [], mergedPartIds: [], categorySizes: {} });
  };

  const setCategorySize = (categoryId: string, size: PdfPageSize) => {
    // One size per category, kept by all its parts (older drafts may hold a size per part: dropped).
    const sizes: Record<string, PdfPageSize> = {};
    for (const [id, value] of Object.entries(draft.categorySizes)) {
      if (sourceCategoryId(id) !== categoryId) sizes[id] = value;
    }
    if (size !== "AUTO") sizes[categoryId] = size;
    commitLayout({ ...draft, categorySizes: sizes }, categoryId);
  };

  const handleExport = async () => {
    if (exporting) return;
    setExportError("");
    setExportSuccess(false);
    setExportWarning("");
    setExporting(true);
    try {
      let pages = built.pages;
      let template = built.menuTemplate;
      if (draft.showQr) {
        const qr = qrDataUrl || (await makeQrDataUrl(orderUrl));
        if (!qrDataUrl && qr) {
          const rebuilt = buildWizardPages(menuDraft, packedCats, appSettings, qr, orderUrl);
          pages = rebuilt.pages;
          template = rebuilt.menuTemplate;
        }
      }
      const result = await exportMenuPdf(pages, template);
      setExportSuccess(true);
      if (result.overflowPages > 0) {
        setExportWarning(t("admin.pdfMenu.export.overflow"));
      } else if (result.reflowedPages > 0) {
        setExportWarning(t("admin.pdfMenu.export.reflowed"));
      } else if (result.failedImages > 0) {
        setExportWarning(fillText(t("admin.pdfMenu.export.failedImages"), { count: result.failedImages }));
      }
      window.setTimeout(() => setExportSuccess(false), 3500);
    } catch (error) {
      setExportError(t("admin.pdfMenu.export.error"));
    } finally {
      setExporting(false);
    }
  };

  if (!ready) {
    return <div className="p-8 text-sm text-coffee/50">{t("admin.pdfMenu.loading")}</div>;
  }

  const showSidePreview = draft.currentStep >= 3 && built.pages.length > 0;
  const pageCount = built.pages.length;
  // Starts on the first page with products (after the cover); stays in range when pages change.
  const firstContent = draft.showCover && pageCount > 1 ? 1 : 0;
  const shownIndex = Math.min(Math.max(previewIndex ?? firstContent, 0), Math.max(pageCount - 1, 0));
  const previewPage = built.pages[shownIndex];

  return (
    <div className="-mx-4 -my-6 theme-light-island flex min-h-[calc(100vh-8rem)] flex-col bg-[#FFF8F3] md:-mx-6 md:-my-8" dir={dir}>
      <header className="border-b border-beige-dark/15 bg-white/80 px-4 py-4 backdrop-blur-sm sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#A8472A]">{t("admin.pdfMenu.kicker")}</p>
            <h1 className="text-xl font-bold text-dark-brown">{t("admin.pdfMenu.title")}</h1>
          </div>
          <span className={cn("text-xs font-medium text-coffee/45 transition-opacity", savedFlash ? "opacity-100" : "opacity-0")}>
            {t("admin.pdfMenu.autosaved")}
          </span>
        </div>
        <ol className="mt-4 flex items-center gap-1 overflow-x-auto">
          {STEPS.map((step, i) => {
            const active = draft.currentStep === step;
            const done = draft.currentStep > step;
            return (
              <li key={step} className="flex min-w-0 flex-1 items-center gap-1">
                <button
                  type="button"
                  onClick={() => (done || active ? goTo(step) : undefined)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-full px-2 py-1.5 text-xs font-semibold sm:px-3",
                    active ? "bg-[#E8A87C] text-espresso" : done ? "bg-[#FFF0E8] text-[#9B4B5A]" : "bg-beige/40 text-coffee/40"
                  )}
                >
                  <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px]", active ? "bg-espresso/10" : "bg-white/70")}>
                    {done ? <Check className="h-3.5 w-3.5" /> : step}
                  </span>
                  <span className="truncate">{t(`admin.pdfMenu.step.${step}`)}</span>
                </button>
                {i < STEPS.length - 1 && <span className="hidden h-px w-3 shrink-0 bg-beige-dark/30 sm:block" />}
              </li>
            );
          })}
        </ol>
      </header>

      <div className={cn("mx-auto flex w-full flex-1 flex-col gap-6 px-4 py-6 sm:px-6", showSidePreview && draft.currentStep !== 5 ? "max-w-6xl lg:grid lg:grid-cols-[minmax(0,1fr)_280px]" : "max-w-5xl")}>
        <div className={cn("min-w-0 lg:pb-8", showSidePreview && draft.currentStep !== 5 ? "" : "pb-24")}>
          {draft.currentStep === 1 && (
            <StepCategories
              categories={liveCategories}
              productCounts={productCounts}
              selectedIds={draft.selectedCategoryIds}
              locale={locale}
              onChange={(ids) => {
                const next = { ...draft, selectedCategoryIds: ids };
                setDraft({
                  ...next,
                  pageOrder:
                    next.layoutMode === "auto"
                      ? syncPageOrder(next, selectedCategoriesWithProducts(next, liveCategories, products, menuLanguage))
                      : next.pageOrder
                          .map((slot) => ({ ...slot, categoryIds: slot.categoryIds.filter((id) => ids.includes(id)) }))
                          .filter((slot) => slot.categoryIds.length > 0),
                });
              }}
            />
          )}
          {draft.currentStep === 2 && (
            <StepProducts
              categories={liveCategories}
              products={products}
              selectedCategoryIds={draft.selectedCategoryIds}
              excludedProductIds={draft.excludedProductIds}
              locale={locale}
              onChangeExcluded={(ids) => {
                const next = { ...draft, excludedProductIds: ids };
                setDraft({
                  ...next,
                  pageOrder:
                    next.layoutMode === "auto"
                      ? syncPageOrder(next, selectedCategoriesWithProducts(next, liveCategories, products, menuLanguage))
                      : next.pageOrder,
                });
              }}
            />
          )}
          {draft.currentStep === 3 && (
            <StepLayout
              layoutMode={draft.layoutMode}
              onLayoutMode={setLayoutMode}
              pageOrder={draft.pageOrder}
              categoryNames={categoryNames}
              categoryCount={new Set(partIds.map(sourceCategoryId)).size}
              partIds={partIds}
              hiddenPartIds={draft.hiddenPartIds}
              joinedInto={joinedInto}
              categorySizes={draft.categorySizes}
              sizeTaken={sizeTaken}
              onCategorySize={setCategorySize}
              onMovePage={movePage}
              onMoveCategory={moveCategory}
              onHidePart={hidePart}
              onRestorePart={restorePart}
              onMergePart={mergePart}
              onSplitPart={splitParts}
              onReset={resetLayout}
            />
          )}
          {draft.currentStep === 4 && (
            <StepDesign
              draft={draft}
              menuLanguage={menuLanguage}
              logoUrl={draft.logoOverrideUrl || appSettings.logoUrl}
              hasOrderUrl={Boolean(orderUrl)}
              categoryNames={categoryNames}
              onChange={patch}
              onMenuLanguage={(language) => {
                // Descriptions differ in length per language, so the pages are laid out again.
                const next = { ...draft, menuLanguage: language };
                setDraft({ ...next, pageOrder: syncPageOrder(next, selectedCategoriesWithProducts(next, liveCategories, products, language)) });
              }}
            />
          )}
          {draft.currentStep === 5 && (
            <StepPreview
              pages={built.pages}
              menuTemplate={built.menuTemplate}
              onJump={goTo}
              onExport={handleExport}
              exporting={exporting}
            />
          )}
          {exportError && <p className="mt-3 text-sm text-red-600">{exportError}</p>}
          {exportSuccess && <p className="mt-3 text-sm text-emerald-700">{t("admin.pdfMenu.export.success")}</p>}
          {exportWarning && <p className="mt-3 text-sm text-amber-700">{exportWarning}</p>}
        </div>

        {showSidePreview && previewPage && draft.currentStep !== 5 && (
          // Beside the steps on a wide screen; below them on a tablet or phone (was: hidden there).
          <aside className="mx-auto w-full max-w-[320px] pb-24 lg:mx-0 lg:max-w-none lg:pb-0" data-live-preview>
            <div className="sticky top-4 overflow-hidden rounded-2xl border border-beige-dark/15 bg-warm-white p-3 shadow-sm">
              <p className="mb-2 text-center text-xs font-semibold text-coffee/50">{t("admin.pdfMenu.livePreview")}</p>
              <A4Stage>
                <MenuPageRenderer page={previewPage} menuTemplate={built.menuTemplate} mode="preview" />
              </A4Stage>
              <div className="mt-3 flex items-center justify-between gap-2" data-live-preview-pager>
                <button
                  type="button"
                  onClick={() => setPreviewIndex(Math.max(0, shownIndex - 1))}
                  disabled={shownIndex <= 0}
                  aria-label={t("admin.pdfMenu.preview.prev")}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-beige-dark/20 bg-[#FFF8F3] text-coffee disabled:opacity-30"
                  data-live-preview-prev
                >
                  <ChevronLeft className="h-5 w-5 rtl:-scale-x-100" />
                </button>
                <span className="min-w-0 flex-1 text-center text-xs font-semibold text-coffee/70" aria-live="polite" data-live-preview-count>
                  {fillText(t("admin.pdfMenu.pageOf"), { n: shownIndex + 1, total: pageCount })}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewIndex(Math.min(pageCount - 1, shownIndex + 1))}
                  disabled={shownIndex >= pageCount - 1}
                  aria-label={t("admin.pdfMenu.preview.next")}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-beige-dark/20 bg-[#FFF8F3] text-coffee disabled:opacity-30"
                  data-live-preview-next
                >
                  <ChevronRight className="h-5 w-5 rtl:-scale-x-100" />
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      <div className="sticky bottom-0 z-20 border-t border-beige-dark/15 bg-white/95 px-4 py-3 backdrop-blur-sm sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <button
            type="button"
            onClick={prevStep}
            disabled={draft.currentStep === 1}
            className="h-11 rounded-2xl px-4 text-sm font-semibold text-coffee disabled:opacity-30"
          >
            {t("admin.pdfMenu.back")}
          </button>
          {draft.currentStep < 5 ? (
            <button
              type="button"
              onClick={nextStep}
              disabled={!canContinue}
              className="h-11 min-w-[140px] rounded-2xl bg-[#E8A87C] px-6 text-sm font-bold text-espresso shadow-sm hover:bg-[#de9a6c] disabled:opacity-40"
            >
              {t("admin.pdfMenu.continue")}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting || built.pages.length === 0}
              className="h-11 min-w-[140px] rounded-2xl bg-[#E8A87C] px-6 text-sm font-bold text-espresso shadow-sm hover:bg-[#de9a6c] disabled:opacity-40"
            >
              {exporting ? t("admin.pdfMenu.exporting") : t("admin.pdfMenu.export")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
