import { ADMIN_NAV_GROUPS } from "@/features/admin/admin-nav-config";
import { ADMIN_TRANSLATIONS } from "@/data/admin-translations";
import { UI_TRANSLATIONS_SEED } from "@/data/ui-translations-seed";
import { getCategoryDisplayName, getLocalizedName } from "@/lib/i18n/localized-content";
import { LOCALES, type Locale } from "@/lib/i18n/types";
import { displayPrice } from "@/lib/utils";
import { onlyDigits, type AdminSearchRole, type SearchItem } from "@/lib/admin-search/search";
import type { AdminSearchData } from "./use-admin-search-data";
import { isUnfinishedSitePayment } from "@/lib/orders/payment-state";
import type { Order } from "@/types";

/** A text in every language (pages are found by any of their names: "orders" finds "הזמנות"). */
function allLanguages(key: string): string[] {
  return LOCALES.map((locale) => ADMIN_TRANSLATIONS[locale][key] ?? UI_TRANSLATIONS_SEED[locale][key] ?? "").filter(Boolean);
}

/** Admin pages the role sees in the side menu (same rule: adminOnly → system Admin). */
export function pageItems(role: AdminSearchRole | null | undefined, t: (key: string) => string): SearchItem[] {
  return ADMIN_NAV_GROUPS.flatMap((group) => group.items)
    .filter((item) => !item.adminOnly || role === "Admin")
    .map((item) => ({
      id: item.segment || "dashboard",
      group: "pages" as const,
      title: t(item.labelKey),
      subtitle: t(ADMIN_NAV_GROUPS.find((g) => g.items.includes(item))!.labelKey),
      segment: item.segment,
      texts: allLanguages(item.labelKey),
    }));
}

/**
 * Every result the search can show, built from what was read (role filtering of the GROUPS is done
 * by searchAdmin; the data was only read for allowed groups anyway). Each result knows the admin
 * page + query that opens it directly.
 */
export function buildSearchItems(
  data: AdminSearchData,
  orders: readonly Order[],
  role: AdminSearchRole | null | undefined,
  locale: Locale,
  t: (key: string) => string
): SearchItem[] {
  const items: SearchItem[] = pageItems(role, t);

  for (const p of data.products) {
    const names = [p.name_he, p.name_ar, p.name_en].filter(Boolean);
    const title = getLocalizedName(p, locale) || names[0] || p.id;
    items.push({
      id: p.id,
      group: "products",
      title,
      subtitle: names.filter((n) => n !== title).join(" · ") || undefined,
      meta: displayPrice(p.price),
      segment: "products",
      query: { edit: p.id },
      texts: names,
    });
  }

  for (const c of data.categories) {
    const names = [c.name_he, c.name_ar, c.name_en].filter(Boolean);
    const title = getCategoryDisplayName(c, locale) || names[0] || c.id;
    items.push({
      id: c.id,
      group: "categories",
      title,
      subtitle: names.filter((n) => n !== title).join(" · ") || undefined,
      segment: "categories",
      query: { edit: c.id },
      texts: names,
    });
  }

  for (const o of orders) {
    // A site card order never paid is on no regular screen (Reports only): not found here either.
    if (isUnfinishedSitePayment(o)) continue;
    items.push({
      id: o.id,
      group: "orders",
      title: `#${o.orderNumber}${o.customerName ? ` · ${o.customerName}` : ""}`,
      subtitle: t(`admin.status.${o.status}`),
      meta: displayPrice(o.total),
      segment: "orders",
      query: { order: o.id },
      texts: [o.orderNumber],
    });
  }

  for (const c of data.customers) {
    items.push({
      id: c.id,
      group: "customers",
      title: c.name || c.phone || c.email || c.id,
      subtitle: [c.phone, c.email].filter(Boolean).join(" · ") || undefined,
      segment: "customers",
      query: { customer: c.id },
      texts: [c.name, c.email].filter(Boolean) as string[],
      digits: [onlyDigits(c.phone)].filter(Boolean),
    });
  }

  for (const m of data.members) {
    items.push({
      id: m.id,
      group: "members",
      title: m.name || m.email,
      subtitle: m.email,
      meta: m.memberNumber ? `#${m.memberNumber}` : undefined,
      segment: "club",
      query: { tab: "members", member: m.id },
      texts: [m.name, m.email].filter(Boolean),
    });
  }

  for (const i of data.ingredients) {
    items.push({
      id: i.id,
      group: "inventory",
      title: i.name,
      subtitle: i.category || undefined,
      segment: "costing",
      query: { hub: "inventory", tab: "products", item: i.id, q: i.name },
      texts: [i.name, i.category].filter(Boolean) as string[],
    });
  }

  return items;
}
