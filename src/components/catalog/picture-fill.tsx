import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * A picture filling its frame (the parent is `relative`): cropped to the frame (as before), or with
 * `full` (Admin → "Show the whole picture") the whole picture inside it, no cropping, and a blurred
 * copy of the same picture filling the margins. For the places that draw a product or bundle
 * picture themselves (product window, assistant, bundle card); `ProductImage` does the same.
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
  const unoptimized = src.includes("firebasestorage");
  return (
    <>
      {full && (
        <Image src={src} alt="" aria-hidden fill unoptimized={unoptimized} sizes={sizes} className="scale-110 object-cover opacity-60 blur-xl" data-full-image-backdrop />
      )}
      <Image
        src={src}
        alt={alt}
        fill
        unoptimized={unoptimized}
        priority={priority}
        sizes={sizes}
        className={cn("object-cover object-center", className, full && "object-contain")}
        data-full-image={full ? "" : undefined}
      />
    </>
  );
}
