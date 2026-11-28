/** Admin → Offers: the tabs (?tab=… in the address, so links open the right one). */
export const OFFERS_HUB_TABS = ["site", "sales", "bundles", "categories", "recommended"] as const;
export type OffersHubTab = (typeof OFFERS_HUB_TABS)[number];

/** Tabs only a system admin can change (they change what the customer pays). */
export const ADMIN_ONLY_TABS: ReadonlySet<OffersHubTab> = new Set(["sales", "bundles"]);

/** The tab in the address (unknown / missing → "What's on the site"). Pure. */
export function tabFromSearch(search: string): OffersHubTab {
  const tab = new URLSearchParams(search).get("tab");
  return (OFFERS_HUB_TABS as readonly string[]).includes(tab ?? "") ? (tab as OffersHubTab) : "site";
}
