import type { Locale } from "@/lib/i18n/types";
import type { Category, Product } from "@/types";

type LocalizedFields = {
  name_he: string;
  name_ar: string;
  name_en: string;
};

type LocalizedDescriptions = LocalizedFields & {
  description_he: string;
  description_ar: string;
  description_en: string;
};

export function getLocalizedName(item: LocalizedFields, locale: Locale): string {
  switch (locale) {
    case "he":
      return item.name_he || item.name_en;
    case "ar":
      return item.name_ar || item.name_he || item.name_en;
    case "en":
      return item.name_en || item.name_he;
    default:
      return item.name_en;
  }
}

export function getLocalizedDescription(
  item: Pick<Product, "description_he" | "description_ar" | "description_en">,
  locale: Locale
): string {
  switch (locale) {
    case "he":
      return item.description_he || item.description_en;
    case "ar":
      return item.description_ar || item.description_he || item.description_en;
    case "en":
      return item.description_en || item.description_he;
    default:
      return item.description_en;
  }
}

/**
 * Admin lists: the name in the admin's language, then Hebrew, Arabic, English — never empty while any
 * language has a name (the customer site keeps its own order above).
 */
export function getAdminDisplayName(item: Partial<LocalizedFields>, locale: Locale): string {
  const full = { name_he: item.name_he ?? "", name_ar: item.name_ar ?? "", name_en: item.name_en ?? "" };
  return (getLocalizedName(full, locale) || full.name_he || full.name_ar || full.name_en).trim();
}

/** The product's other names (the languages not shown as the main name), for a small second line. */
export function getAdminOtherNames(item: Partial<LocalizedFields>, locale: Locale): string {
  const main = getAdminDisplayName(item, locale);
  const others = [item.name_he, item.name_ar, item.name_en].map((s) => (s ?? "").trim()).filter((s) => s && s !== main);
  return [...new Set(others)].join(" · ");
}

export function getProductDisplayName(product: Product, locale: Locale): string {
  return getLocalizedName(product, locale);
}

export function getCategoryDisplayName(category: Category, locale: Locale): string {
  return getLocalizedName(category, locale);
}

export function isRtlLocale(locale: Locale): boolean {
  return locale === "he" || locale === "ar";
}

export function textDir(locale: Locale): "rtl" | "ltr" {
  return isRtlLocale(locale) ? "rtl" : "ltr";
}

type LocalizedBannerFields = {
  title: string;
  subtitle: string;
  cta?: string;
  title_he?: string;
  title_ar?: string;
  title_en?: string;
  subtitle_he?: string;
  subtitle_ar?: string;
  subtitle_en?: string;
  button_he?: string;
  button_ar?: string;
  button_en?: string;
};

export function getLocalizedBannerField(
  banner: LocalizedBannerFields,
  field: "title" | "subtitle" | "button",
  locale: Locale
): string {
  const localizedKey = `${field}_${locale}` as keyof LocalizedBannerFields;
  const localized = banner[localizedKey];
  if (typeof localized === "string" && localized.trim()) return localized;

  if (field === "button") return banner.cta ?? banner.button_ar ?? banner.button_he ?? banner.button_en ?? "";
  if (field === "title") return banner.title_ar ?? banner.title ?? banner.title_he ?? banner.title_en ?? "";
  return banner.subtitle_ar ?? banner.subtitle ?? banner.subtitle_he ?? banner.subtitle_en ?? "";
}

/** Legacy compat — maps old name_ar (was Hebrew) to name_he when needed */
export function normalizeProductFields(p: Product): LocalizedDescriptions {
  return {
    name_he: p.name_he,
    name_ar: p.name_ar,
    name_en: p.name_en,
    description_he: p.description_he,
    description_ar: p.description_ar,
    description_en: p.description_en,
  };
}
