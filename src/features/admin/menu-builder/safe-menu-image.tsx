"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import {
  getMenuImageHealthVersion,
  markMenuImageFailed,
  menuImageCandidates,
  sanitizeMenuImageUrl,
  subscribeMenuImageHealth,
} from "@/lib/pdf-menu/menu-image";

type MenuImageMode = "preview" | "pdf" | "thumb" | "export";

interface SafeMenuImageProps {
  src?: string | null;
  alt?: string;
  mode?: MenuImageMode;
  productId?: string;
  productName?: string;
  style?: CSSProperties;
  className?: string;
}

/**
 * A menu image that never breaks the page: it tries a resized copy first, then the full image, and
 * hides itself only when both answer with an error. A slow image just keeps loading (was: hidden
 * and marked failed for the session after 4 s, which emptied "Image focus" of its posters).
 */
export function SafeMenuImage({
  src,
  alt = "",
  mode = "preview",
  productId,
  productName,
  style,
  className,
}: SafeMenuImageProps) {
  const key = `${src ?? ""}|${mode}`;
  const [state, setState] = useState({ key, attempt: 0 });
  const attempt = state.key === key ? state.attempt : 0;

  useEffect(() => {
    setState({ key, attempt: 0 });
  }, [key]);

  const candidates = menuImageCandidates(src, mode);
  const current = candidates[attempt];
  if (!current) return null;

  const fail = (reason: "empty" | "load-error") => {
    const next = attempt + 1;
    setState({ key, attempt: next });
    if (next >= candidates.length) {
      const original = sanitizeMenuImageUrl(src);
      if (original) markMenuImageFailed(original, { productId, productName, reason });
    }
  };

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={current}
      src={current}
      alt={alt}
      className={className}
      decoding="async"
      data-menu-image-attempt={attempt}
      onLoad={(event) => {
        if (event.currentTarget.naturalWidth === 0) fail("empty");
      }}
      onError={() => fail("load-error")}
      style={{ display: "block", objectFit: "cover", ...style }}
    />
  );
}

export function useMenuImageHealthVersion(): string {
  return useSyncExternalStore(subscribeMenuImageHealth, getMenuImageHealthVersion, () => "0");
}
