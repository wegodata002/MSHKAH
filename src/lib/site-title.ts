/**
 * The site's name and title in three languages. The server can't know the visitor's language (it is
 * kept in the browser), so the default title — search results, link previews, before the page
 * loads — carries all three; once the page runs, the tab title follows the chosen language.
 */
export const SITE_NAME = { he: "משקאת", ar: "مشكاة", en: "MISHKAT CAFE" } as const;

/** Server default: "משקאת | MISHKAT CAFE | مشكاة". */
export const DEFAULT_SITE_TITLE = `${SITE_NAME.he} | ${SITE_NAME.en} | ${SITE_NAME.ar}`;

/** Server default description, in the three languages. */
export const DEFAULT_SITE_DESCRIPTION =
  "בית קפה: קפה, קרפים וקינוחים · مقهى: قهوة، كريب وحلويات · Café: coffee, crêpes and desserts";

/** Pages whose tab title is "<page> | <site>" (keys already used by the pages themselves). */
const PAGE_TITLE_KEYS: Record<string, string> = {
  "/faq": "info.faq.title",
  "/accessibility": "info.accessibility.title",
  "/terms": "info.terms.title",
  "/privacy": "info.privacy.title",
};

/** Screens that set their own title (staff) or are not the customer site (the old menu screen). */
const OWN_TITLE_PREFIXES = ["/staff", "/menu-display"];

/**
 * The tab title for a path in the current language, or null when the page keeps its own.
 * `t` is the page's translate function ("site.title" = "משקאת | MISHKAT CAFE" …).
 */
export function localizedDocumentTitle(pathname: string, t: (key: string) => string): string | null {
  if (OWN_TITLE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) return null;
  const site = t("site.title");
  const pageKey = PAGE_TITLE_KEYS[pathname];
  return pageKey ? `${t(pageKey)} | ${site}` : site;
}
