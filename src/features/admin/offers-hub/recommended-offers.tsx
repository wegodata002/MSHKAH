"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Save, Search, X } from "lucide-react";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SortableList } from "@/components/admin/sortable-list";
import { useAllProducts } from "@/hooks/useProducts";
import { subscribeToAssistantConfig, updateAssistantConfig } from "@/services/assistantService";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import { isPublicMenuProduct } from "@/lib/menu/category-tree";
import { displayPrice } from "@/lib/utils";
import { UnsavedChangesBar, useUnsavedChangesGuard } from "@/features/admin/components/unsaved-changes-bar";

/**
 * Admin → Offers → Recommended: the products of the Offers page's "Recommended" part, in the order
 * set here (drag ⠿; ✕ removes), chosen from the menu (search). Saved with "Save", and ONLY this list
 * (`featuredProductIds`) is written, so nothing else of the assistant's settings changes. Open to all
 * staff, as it was in the assistant's page.
 */
export function RecommendedOffers() {
  const t = useT();
  const { locale } = useLocale();
  const { products } = useAllProducts();
  const [saved, setSaved] = useState<string[] | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const dirty = useRef(false);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(
    () =>
      subscribeToAssistantConfig(
        (config) => {
          setSaved(config.featuredProductIds);
          // Changes not saved yet stay as they are.
          if (!dirty.current) setIds(config.featuredProductIds);
        },
        () => setSaved((current) => current ?? [])
      ),
    []
  );

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const name = (id: string) => {
    const p = byId.get(id);
    return p ? getLocalizedName(p, locale) : t("admin.assistant.offerMissing");
  };
  const changed = saved !== null && (saved.length !== ids.length || saved.some((id, i) => ids[i] !== id));
  const update = (next: string[]) => {
    dirty.current = true;
    setStatus(null);
    setIds(next);
  };

  const q = query.trim().toLowerCase();
  const choices = useMemo(
    () =>
      products
        .filter(isPublicMenuProduct)
        .filter((p) => !ids.includes(p.id))
        .filter((p) => !q || [p.name_he, p.name_ar, p.name_en].some((n) => n?.toLowerCase().includes(q)))
        .slice(0, 30),
    [products, ids, q]
  );

  const save = async () => {
    if (saving || !changed) return;
    setSaving(true);
    const result = await updateAssistantConfig({ featuredProductIds: ids });
    setSaving(false);
    if (!result.success) {
      setStatus({ tone: "error", text: t("admin.offersHub.saveError") });
      return;
    }
    dirty.current = false;
    setStatus({ tone: "ok", text: t("admin.offersHub.saved") });
  };

  // Leaving with an unsaved list (another tab, a link, tab close, browser Back) asks first.
  useUnsavedChangesGuard(changed);

  if (saved === null) return <Loader2 className="h-5 w-5 animate-spin text-turquoise" />;

  return (
    <div className="space-y-4" data-recommended-offers>
      <p className="text-sm text-coffee/65">{t("admin.offersHub.recommendedHint")}</p>

      {ids.length === 0 ? (
        <p className="rounded-xl bg-beige/30 px-4 py-3 text-sm text-coffee/70" data-recommended-empty>{t("admin.offersHub.recommendedEmpty")}</p>
      ) : (
        <SortableList
          className="space-y-1.5"
          items={ids.map((id) => ({ id }))}
          handleLabel={t("admin.catProducts.dragLabel")}
          onReorder={(items) => update(items.map((item) => item.id))}
          renderItem={({ id }, dragHandle) => {
            const product = byId.get(id);
            return (
              <div className="flex items-center gap-2 rounded-xl border border-beige-dark/15 bg-warm-white px-2 py-2 dark:bg-white/5" data-recommended-item={id}>
                <span className="w-5 text-center text-xs font-bold text-coffee/45">{ids.indexOf(id) + 1}</span>
                {dragHandle}
                <span className="min-w-0 flex-1 truncate text-sm">{name(id)}</span>
                {product && <span className="text-xs text-coffee/55" dir="ltr">{displayPrice(product.price)}</span>}
                {product && !product.available && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-900">{t("admin.status.unavailable")}</span>}
                <button
                  type="button"
                  onClick={() => update(ids.filter((x) => x !== id))}
                  aria-label={t("admin.assistant.remove")}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                  data-recommended-remove={id}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          }}
        />
      )}

      <div className="rounded-xl border border-beige-dark/20 p-3">
        <label className="relative block">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-coffee/40" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("admin.offersHub.recommendedSearch")} className="h-11 ps-9" data-recommended-search />
        </label>
        <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
          {choices.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => update([...ids, p.id])} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-start text-sm hover:bg-beige/30" data-recommended-add={p.id}>
                <span className="text-turquoise">+</span>
                <span className="min-w-0 flex-1 truncate">{getLocalizedName(p, locale)}</span>
                <span className="text-xs text-coffee/50" dir="ltr">{displayPrice(p.price)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void save()} disabled={saving || !changed} data-recommended-save>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {t("admin.action.save")}
        </Button>
        {changed && !status && <span className="text-xs text-amber-800">{t("admin.offersHub.unsaved")}</span>}
        {status && (
          <span role="status" className={status.tone === "ok" ? "text-sm text-emerald-700" : "text-sm text-red-600"} data-recommended-status={status.tone}>
            {status.text}
          </span>
        )}
      </div>

      <UnsavedChangesBar
        visible={changed}
        saving={saving}
        onSave={() => void save()}
        onDiscard={() => {
          dirty.current = false;
          setStatus(null);
          setIds(saved);
        }}
      />
    </div>
  );
}
