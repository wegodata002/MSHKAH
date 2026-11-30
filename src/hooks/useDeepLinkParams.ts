"use client";

import { useEffect, useState } from "react";

/**
 * Reads the given query parameters once, when the page opens (links from the admin search:
 * ?edit=<id>, ?customer=<id>, ?q=…), and takes them out of the address so a refresh or "back" does
 * not open the same thing again. Other parameters stay. Null until read (first client render).
 */
export function useDeepLinkParams(keys: readonly string[]): Record<string, string> | null {
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const keyList = keys.join(",");

  useEffect(() => {
    const url = new URL(window.location.href);
    const found: Record<string, string> = {};
    for (const key of keyList.split(",")) {
      const value = url.searchParams.get(key);
      if (value !== null && value.trim() !== "") found[key] = value.trim();
      url.searchParams.delete(key);
    }
    if (Object.keys(found).length) {
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
    setValues(found);
  }, [keyList]);

  return values;
}
