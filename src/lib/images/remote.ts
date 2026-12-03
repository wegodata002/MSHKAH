"use client";

import { useCallback, useEffect, useState } from "react";

/** A Firebase Storage download URL — allowed in next.config `images.remotePatterns`. */
export function isFirebaseStorageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return url.includes("firebasestorage.googleapis.com") || url.includes("firebasestorage.app");
}

function isRemoteUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/** next/image `unoptimized` for a picture without a fallback: only remote pictures outside Firebase. */
export function keepOriginalImage(src: string): boolean {
  return isRemoteUrl(src) && !isFirebaseStorageUrl(src);
}

/**
 * Firebase pictures go through Next's image optimization (the right size, WebP) instead of the
 * full original. If the optimizer answers with an error, the same picture is shown once more as
 * the original (`unoptimized`); only a second error is a real failure (`failed`). Other remote
 * pictures are not in `remotePatterns`, so they stay as they are; local ones are optimized.
 */
export function useOptimizedImage(src: string) {
  const [state, setState] = useState({ src, original: false, failed: false });
  const current = state.src === src ? state : { src, original: false, failed: false };

  useEffect(() => {
    setState({ src, original: false, failed: false });
  }, [src]);

  const onError = useCallback(() => {
    setState((prev) => {
      const base = prev.src === src ? prev : { src, original: false, failed: false };
      if (!base.original && isFirebaseStorageUrl(src)) return { ...base, original: true };
      return { ...base, failed: true };
    });
  }, [src]);

  const unoptimized =
    isRemoteUrl(src) && (!isFirebaseStorageUrl(src) || current.original);
  return { unoptimized, failed: current.failed, onError };
}
