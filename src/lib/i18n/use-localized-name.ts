"use client";

import { useCallback } from "react";
import { useLocale } from "@/components/providers/locale-provider";
import { getLocalizedName } from "@/lib/i18n/localized-content";

type Named = { name_he?: string; name_ar?: string; name_en?: string };

/**
 * A product / add-on / category name in the screen's language, Hebrew when there is no
 * translation (as on the customer site). For showing names only — edit forms keep all three.
 */
export function useLocalizedName() {
  const { locale } = useLocale();
  return useCallback(
    (item: Named | null | undefined): string =>
      item
        ? getLocalizedName(
            { name_he: item.name_he ?? "", name_ar: item.name_ar ?? "", name_en: item.name_en ?? "" },
            locale
          )
        : "",
    [locale]
  );
}
