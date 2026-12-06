"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useLocale } from "@/components/providers/locale-provider";
import { useProducts } from "@/hooks/useProducts";
import { useModifierGroups, useModifierOptions } from "@/hooks/useModifiers";
import { useActiveBundles } from "@/features/bundles/use-bundles";
import { bundleName, type Bundle } from "@/lib/bundles/bundle";
import { getLocalizedName } from "@/lib/i18n/localized-content";
import type { Locale } from "@/lib/i18n/types";
import type { OrderItem } from "@/types";
import type { SelectedModifier } from "@/types/modifiers";

/**
 * Names on the order screens follow the screen's language: an order keeps each name in the
 * language the customer ordered in, so here the current name is looked up by id. When the product /
 * add-on / bundle is gone (deleted, archived, ended), the name saved on the order is shown.
 * Display only: the order, the kitchen ticket and prints are not touched.
 */

type Named = { name_he: string; name_ar: string; name_en: string };

export type OrderNameSources = {
  products: Map<string, Named>;
  groups: Map<string, Named>;
  options: Map<string, Named>;
  bundles: Map<string, Pick<Bundle, "name">>;
};

export type OrderNames = {
  product: (item: Pick<OrderItem, "productId" | "productName">) => string;
  group: (modifier: Pick<SelectedModifier, "groupId" | "groupName">) => string;
  option: (modifier: Pick<SelectedModifier, "optionId" | "optionName">) => string;
  bundle: (bundle: { bundleId: string; name: string }) => string;
};

function pick(live: Named | undefined, locale: Locale, saved: string): string {
  return (live && getLocalizedName(live, locale)) || saved;
}

export function orderNamesFor(sources: OrderNameSources, locale: Locale): OrderNames {
  return {
    product: (item) => pick(sources.products.get(item.productId), locale, item.productName),
    group: (m) => (m.groupName ? pick(sources.groups.get(m.groupId), locale, m.groupName) : ""),
    option: (m) => pick(sources.options.get(m.optionId), locale, m.optionName),
    bundle: (b) => {
      const live = sources.bundles.get(b.bundleId);
      return (live && bundleName(live, locale)) || b.name;
    },
  };
}

/** Without the provider (other screens, tests): the names saved on the order. */
const SAVED: OrderNames = {
  product: (item) => item.productName,
  group: (m) => m.groupName ?? "",
  option: (m) => m.optionName,
  bundle: (b) => b.name,
};

const OrderNamesContext = createContext<OrderNames>(SAVED);

export function OrderNamesProvider({ children }: { children: ReactNode }) {
  const { locale } = useLocale();
  const { products } = useProducts(undefined, { admin: true });
  const { groups } = useModifierGroups();
  const { options } = useModifierOptions();
  const { bundles } = useActiveBundles();

  const value = useMemo(
    () =>
      orderNamesFor(
        {
          products: new Map(products.map((p) => [p.id, p])),
          groups: new Map(groups.map((g) => [g.id, g])),
          options: new Map(options.map((o) => [o.id, o])),
          bundles: new Map(bundles.map((b) => [b.id, b])),
        },
        locale
      ),
    [products, groups, options, bundles, locale]
  );

  return <OrderNamesContext.Provider value={value}>{children}</OrderNamesContext.Provider>;
}

export function useOrderNames(): OrderNames {
  return useContext(OrderNamesContext);
}
