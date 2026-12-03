"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { hasRealProductImage, normalizeImageUrl } from "@/lib/menu/placeholders";
import { useOptimizedImage } from "@/lib/images/remote";

interface ProductImageProps {
  image?: string | null;
  categoryId?: string;
  alt: string;
  compact?: boolean;
  thumbnail?: boolean;
  sizes?: string;
  priority?: boolean;
  className?: string;
  /**
   * Admin → "Show the whole picture": the whole picture inside the frame (no cropping, e.g. a
   * poster), with a blurred copy of it filling the margins. Off = cropped to the frame, as before.
   */
  full?: boolean;
}

/** The blurred preview is requested this small (≈1 KB): it shows at once, then the picture over it. */
export const BLUR_PREVIEW_SIZES = "32px";

function ProductImagePlaceholder({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "absolute inset-0 flex items-center justify-center bg-gradient-to-br from-beige/60 via-cream to-beige/40",
        className
      )}
      aria-hidden
    >
      <ImageIcon className="h-8 w-8 text-coffee/20" strokeWidth={1.5} />
    </div>
  );
}

/** While a picture loads: the warm café gradient with a soft shimmer (was a grey block). */
function ProductImageLoading({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "absolute inset-0 overflow-hidden bg-gradient-to-br from-beige/70 via-cream to-beige/50",
        "before:absolute before:inset-0 before:-translate-x-full before:animate-[shimmer_1.8s_infinite] before:bg-gradient-to-r before:from-transparent before:via-warm-white/50 before:to-transparent",
        className
      )}
      aria-hidden
      data-image-loading
    />
  );
}

export function ProductImage({
  image,
  alt,
  compact,
  thumbnail,
  sizes,
  priority,
  className,
  full,
}: ProductImageProps) {
  const src = hasRealProductImage(image) ? normalizeImageUrl(image)! : "";
  const [loaded, setLoaded] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const { unoptimized, failed, onError } = useOptimizedImage(src);

  useEffect(() => {
    setLoaded(false);
    setPreviewFailed(false);
  }, [src]);

  if (!src || failed) {
    return <ProductImagePlaceholder className={className} />;
  }

  const resolvedSizes =
    sizes ??
    (thumbnail
      ? "56px"
      : compact
        ? "220px"
        : "(max-width: 639px) 100vw, min(50vw, 640px)");

  // A tiny blurred copy: the preview while loading, and in "whole picture" the margins around it.
  // Only from the optimizer (a small request); never a second download of the original. A
  // thumbnail is about as small as the preview, so it gets one only for the margins.
  const showPreview = !unoptimized && !previewFailed && (full || !thumbnail);

  return (
    <>
      {!loaded && <ProductImageLoading className={className} />}
      {showPreview && (full || !loaded) && (
        <Image
          src={src}
          alt=""
          aria-hidden
          fill
          sizes={BLUR_PREVIEW_SIZES}
          priority={priority}
          loading={priority ? undefined : "lazy"}
          onError={() => setPreviewFailed(true)}
          className={cn(
            "object-cover blur-xl",
            full ? "scale-110" : "scale-105",
            full && loaded ? "opacity-60" : "opacity-100"
          )}
          {...(full ? { "data-full-image-backdrop": "" } : { "data-image-blur": "" })}
        />
      )}
      <Image
        key={`${src}|${unoptimized ? "original" : "optimized"}`}
        src={src}
        alt={alt}
        fill
        unoptimized={unoptimized}
        priority={priority}
        loading={priority ? undefined : "lazy"}
        sizes={resolvedSizes}
        onLoad={() => setLoaded(true)}
        onError={onError}
        className={cn(
          "object-cover object-center transition-opacity duration-300",
          loaded ? "opacity-100" : "opacity-0",
          className,
          // After the caller's classes, so the whole picture shows even where they crop.
          full && "object-contain"
        )}
        data-full-image={full ? "" : undefined}
      />
    </>
  );
}
