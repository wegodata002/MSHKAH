"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useLocale } from "@/components/providers/locale-provider";
import { localizedDocumentTitle } from "@/lib/site-title";

/**
 * Keeps the tab title in the chosen language (the server's default title carries all three). Runs on
 * every page change and language change; once more on the next frame, after Next.js has applied a
 * page's own metadata title.
 */
export function LocalizedDocumentTitle() {
  const pathname = usePathname() ?? "/";
  const { t, locale } = useLocale();

  useEffect(() => {
    const title = localizedDocumentTitle(pathname, (key) => t(key));
    if (!title) return;
    document.title = title;
    const frame = window.requestAnimationFrame(() => {
      document.title = title;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pathname, locale, t]);

  return null;
}
