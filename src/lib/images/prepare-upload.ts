/**
 * Catalog pictures (products, categories, banners, bundles, modifier options, logo / store) are
 * made smaller in the browser before upload: at most 1600 px on the long side, re-encoded at 0.85.
 * Anything that cannot be decoded or encoded, or would not get smaller, is uploaded as it was.
 * Invoices and other documents do not go through here.
 */

export const UPLOAD_MAX_SIDE = 1600;
export const UPLOAD_QUALITY = 0.85;
/** A picture already within the size and under this weight is uploaded untouched (no re-encode). */
export const UPLOAD_KEEP_BYTES = 300 * 1024;

/** Paths are unique per upload (a timestamp), so a picture never changes behind its URL. */
export const CATALOG_IMAGE_CACHE_CONTROL = "public, max-age=31536000, immutable";

type OutputType = "image/jpeg" | "image/webp";

const OUTPUT_FOR: Record<string, OutputType> = {
  "image/jpeg": "image/jpeg",
  "image/jpg": "image/jpeg",
  // PNG / WebP may be transparent (a logo): WebP keeps the transparency.
  "image/png": "image/webp",
  "image/webp": "image/webp",
};

const EXTENSION: Record<OutputType, string> = { "image/jpeg": "jpg", "image/webp": "webp" };

export function fitWithin(
  width: number,
  height: number,
  max: number = UPLOAD_MAX_SIDE
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export type UploadPlan = { width: number; height: number; type: OutputType };

/** What to do with a picture of this type, weight and size; null = upload it as it is. */
export function planImageUpload(
  file: { type: string; size: number },
  dims: { width: number; height: number }
): UploadPlan | null {
  const type = OUTPUT_FOR[file.type.toLowerCase()];
  if (!type) return null;
  if (!(dims.width > 0 && dims.height > 0)) return null;
  const within = Math.max(dims.width, dims.height) <= UPLOAD_MAX_SIDE;
  if (within && file.size <= UPLOAD_KEEP_BYTES) return null;
  return { ...fitWithin(dims.width, dims.height), type };
}

export function renamedForType(name: string, type: OutputType): string {
  const base = name.replace(/\.[^./\\]+$/, "") || "image";
  return `${base}.${EXTENSION[type]}`;
}

export function fileExtension(file: { name: string }): string {
  const ext = file.name.includes(".") ? file.name.split(".").pop() : "";
  return ext?.trim().toLowerCase() || "jpg";
}

export interface ImageCodec {
  decode(file: Blob): Promise<{
    width: number;
    height: number;
    source: CanvasImageSource;
    close?: () => void;
  }>;
  encode(
    source: CanvasImageSource,
    width: number,
    height: number,
    type: OutputType,
    quality: number
  ): Promise<Blob | null>;
}

export const browserImageCodec: ImageCodec = {
  async decode(file) {
    // createImageBitmap applies the EXIF orientation, so phone photos stay upright.
    const bitmap = await createImageBitmap(file);
    return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() };
  },
  encode(source, width, height, type, quality) {
    return new Promise((resolve) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, width, height);
      canvas.toBlob(resolve, type, quality);
    });
  },
};

export async function prepareImageForUpload(
  file: File,
  codec: ImageCodec = browserImageCodec
): Promise<File> {
  if (!OUTPUT_FOR[file.type.toLowerCase()]) return file;
  let decoded: Awaited<ReturnType<ImageCodec["decode"]>> | null = null;
  try {
    decoded = await codec.decode(file);
    const plan = planImageUpload(file, decoded);
    if (!plan) return file;
    const blob = await codec.encode(decoded.source, plan.width, plan.height, plan.type, UPLOAD_QUALITY);
    // A browser that cannot write this type hands back a PNG: keep the original then.
    if (!blob || blob.type !== plan.type) return file;
    if (blob.size >= file.size && Math.max(decoded.width, decoded.height) <= UPLOAD_MAX_SIDE) return file;
    return new File([blob], renamedForType(file.name, plan.type), {
      type: plan.type,
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    decoded?.close?.();
  }
}
