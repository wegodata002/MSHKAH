"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";
import { useOptimizedImage } from "@/lib/images/remote";
import { BLUR_PREVIEW_SIZES } from "@/components/catalog/product-image";

/**
 * A picture filling its frame (the parent is `relative`): cropped to the frame (as before), or with
 * `full` (Admin → "Show the whole picture") the whole picture inside it, no cropping, and a blurred
 * copy of the same picture filling the margins. For the places that draw a product or bundle
 * picture themselves (product window, assistant, bundle card); `ProductImage` does the same.
 * Firebase pictures come through the image optimizer at the size shown; the blurred margins are a
 * tiny copy (≈1 KB), not a second download of the picture.
 */
export function PictureFill({
  src,
  alt,
  sizes,
  full,
  priority,
  className,
}: {
  src: string;
  alt: string;
  sizes: string;
  full?: boolean;
  priority?: boolean;
  className?: string;
}) {
  const { unoptimized, failed, onError } = useOptimizedImage(src);
  if (failed) return null;
  return (
    <>
      {full && (
        <Image
          src={src}
          alt=""
          aria-hidden
          fill
          unoptimized={unoptimized}
          sizes={unoptimized ? sizes : BLUR_PREVIEW_SIZES}
          className="scale-110 object-cover opacity-60 blur-xl"
          data-full-image-backdrop
        />
      )}
      <Image
        key={`${src}|${unoptimized ? "original" : "optimized"}`}
        src={src}
        alt={alt}
        fill
        unoptimized={unoptimized}
        priority={priority}
        sizes={sizes}
        onError={onError}
        className={cn("object-cover object-center", className, full && "object-contain")}
        data-full-image={full ? "" : undefined}
      />
    </>
  );
}
