import type { Locale } from "@/lib/i18n/types";

/**
 * Business details in three languages (Settings → Business). The existing single fields (store
 * name, address) ARE the Hebrew text — saved data stays exactly as it is; Arabic and English sit next
 * to them. New texts (description, a note under the opening hours) have one field per language.
 * Shown in the page language; a missing language falls back to Hebrew.
 */

/** Arabic / English next to an existing Hebrew field. */
export type LocalizedExtra = { ar?: string; en?: string };
/** A text with one field per language. */
export type LocalizedText = { he?: string; ar?: string; en?: string };

const clean = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** `base` is the Hebrew (the field as saved until now); `extra` holds Arabic / English. */
export function localizedField(base: string | null | undefined, extra: LocalizedExtra | null | undefined, locale: Locale): string {
  if (locale !== "he") {
    const own = clean(extra?.[locale]);
    if (own) return own;
  }
  return clean(base);
}

/** One field per language; a missing language falls back to Hebrew. */
export function localizedText(text: LocalizedText | null | undefined, locale: Locale): string {
  return clean(text?.[locale]) || clean(text?.he);
}

/** Only string values, trimmed; anything else from the database is dropped. */
export function normalizeLocalizedExtra(value: unknown): LocalizedExtra {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return { ar: clean(v.ar), en: clean(v.en) };
}

export function normalizeLocalizedText(value: unknown): LocalizedText {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return { he: clean(v.he), ar: clean(v.ar), en: clean(v.en) };
}

/** The settings' business details in one language (footer, account, hero, assistant, printed menu). */
export function localizedBusiness(
  settings:
    | {
        storeName?: string | null;
        storeNameI18n?: LocalizedExtra | null;
        address?: string | null;
        addressI18n?: LocalizedExtra | null;
        about?: LocalizedText | null;
        hoursNote?: LocalizedText | null;
      }
    | null
    | undefined,
  locale: Locale
): { storeName: string; address: string; about: string; hoursNote: string } {
  return {
    storeName: localizedField(settings?.storeName, settings?.storeNameI18n, locale),
    address: localizedField(settings?.address, settings?.addressI18n, locale),
    about: localizedText(settings?.about, locale),
    hoursNote: localizedText(settings?.hoursNote, locale),
  };
}

/** The opening hours text with the optional note on its own line (assistant answers). */
export function withHoursNote(hoursText: string, note: string): string {
  return note ? (hoursText ? `${hoursText}\n${note}` : note) : hoursText;
}
