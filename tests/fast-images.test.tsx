import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import {
  CATALOG_IMAGE_CACHE_CONTROL,
  UPLOAD_KEEP_BYTES,
  fileExtension,
  fitWithin,
  planImageUpload,
  prepareImageForUpload,
  renamedForType,
  type ImageCodec,
} from "@/lib/images/prepare-upload";
import { isFirebaseStorageUrl, keepOriginalImage, useOptimizedImage } from "@/lib/images/remote";
import { ProductImage } from "@/components/catalog/product-image";
import { PictureFill } from "@/components/catalog/picture-fill";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const FIREBASE =
  "https://firebasestorage.googleapis.com/v0/b/x.appspot.com/o/products%2Fp1%2F1.jpg?alt=media&token=t";

function makeFile(name: string, type: string, size: number): File {
  const file = new File([new Uint8Array(1)], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

function fakeCodec(
  dims: { width: number; height: number },
  out: { type?: string; size?: number } | null = {}
): ImageCodec & { encoded: Array<{ width: number; height: number; type: string; quality: number }>; closed: number } {
  const codec = {
    encoded: [] as Array<{ width: number; height: number; type: string; quality: number }>,
    closed: 0,
    async decode() {
      return { ...dims, source: {} as CanvasImageSource, close: () => (codec.closed += 1) };
    },
    async encode(_s: CanvasImageSource, width: number, height: number, type: string, quality: number) {
      codec.encoded.push({ width, height, type, quality });
      if (!out) return null;
      const blob = new Blob([new Uint8Array(1)], { type: out.type ?? type });
      Object.defineProperty(blob, "size", { value: out.size ?? 100_000 });
      return blob;
    },
  };
  return codec as never;
}

describe("upload: smaller catalog pictures", () => {
  it("fits the long side into 1600 px, keeping the proportions", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(1200, 800)).toEqual({ width: 1200, height: 800 });
  });

  it("plans: big → resize; small and light → as is; heavy within the size → re-encode", () => {
    expect(planImageUpload({ type: "image/jpeg", size: 1_500_000 }, { width: 4032, height: 3024 })).toEqual({
      width: 1600,
      height: 1200,
      type: "image/jpeg",
    });
    expect(planImageUpload({ type: "image/jpeg", size: UPLOAD_KEEP_BYTES }, { width: 1200, height: 900 })).toBeNull();
    expect(planImageUpload({ type: "image/jpeg", size: 900_000 }, { width: 1200, height: 900 })).toEqual({
      width: 1200,
      height: 900,
      type: "image/jpeg",
    });
    // PNG (maybe a transparent logo) → WebP, which keeps transparency.
    expect(planImageUpload({ type: "image/png", size: 2_000_000 }, { width: 2000, height: 2000 })?.type).toBe("image/webp");
    expect(planImageUpload({ type: "image/gif", size: 2_000_000 }, { width: 2000, height: 2000 })).toBeNull();
    expect(planImageUpload({ type: "image/svg+xml", size: 2_000_000 }, { width: 2000, height: 2000 })).toBeNull();
  });

  it("names and extensions follow the new type", () => {
    expect(renamedForType("IMG_0001.PNG", "image/webp")).toBe("IMG_0001.webp");
    expect(renamedForType("photo.jpeg", "image/jpeg")).toBe("photo.jpg");
    expect(renamedForType("noext", "image/jpeg")).toBe("noext.jpg");
    expect(fileExtension({ name: "a.WEBP" })).toBe("webp");
    expect(fileExtension({ name: "noext" })).toBe("jpg");
  });

  it("a 4032×3024 phone photo of 1.5 MB is uploaded as a 1600×1200 JPEG at 0.85", async () => {
    const codec = fakeCodec({ width: 4032, height: 3024 }, { size: 180_000 });
    const original = makeFile("photo.jpg", "image/jpeg", 1_500_000);
    const out = await prepareImageForUpload(original, codec);
    expect(codec.encoded).toEqual([{ width: 1600, height: 1200, type: "image/jpeg", quality: 0.85 }]);
    expect(out).not.toBe(original);
    expect(out.name).toBe("photo.jpg");
    expect(out.type).toBe("image/jpeg");
    expect(codec.closed).toBe(1);
  });

  it("a big PNG becomes WebP", async () => {
    const out = await prepareImageForUpload(
      makeFile("logo.png", "image/png", 3_000_000),
      fakeCodec({ width: 3000, height: 3000 }, { size: 200_000 })
    );
    expect(out.name).toBe("logo.webp");
    expect(out.type).toBe("image/webp");
  });

  it("keeps the original: small picture, browser cannot write WebP, nothing gained, decode error, not an image", async () => {
    const small = makeFile("s.jpg", "image/jpeg", 120_000);
    const smallCodec = fakeCodec({ width: 800, height: 600 });
    expect(await prepareImageForUpload(small, smallCodec)).toBe(small);
    expect(smallCodec.encoded).toHaveLength(0);

    const png = makeFile("p.png", "image/png", 3_000_000);
    expect(await prepareImageForUpload(png, fakeCodec({ width: 3000, height: 3000 }, { type: "image/png" }))).toBe(png);

    const heavy = makeFile("h.jpg", "image/jpeg", 500_000);
    expect(await prepareImageForUpload(heavy, fakeCodec({ width: 1200, height: 900 }, { size: 600_000 }))).toBe(heavy);

    const broken = makeFile("b.jpg", "image/jpeg", 2_000_000);
    const failing: ImageCodec = {
      decode: () => Promise.reject(new Error("bad")),
      encode: () => Promise.resolve(null),
    };
    expect(await prepareImageForUpload(broken, failing)).toBe(broken);

    const nullEncode = makeFile("n.jpg", "image/jpeg", 2_000_000);
    expect(await prepareImageForUpload(nullEncode, fakeCodec({ width: 3000, height: 2000 }, null))).toBe(nullEncode);

    const gif = makeFile("g.gif", "image/gif", 2_000_000);
    const gifCodec = fakeCodec({ width: 3000, height: 3000 });
    expect(await prepareImageForUpload(gif, gifCodec)).toBe(gif);
    expect(gifCodec.encoded).toHaveLength(0);
  });
});

const uploadBytesResumable = vi.fn();
vi.mock("firebase/storage", () => ({
  ref: (_storage: unknown, path: string) => ({ fullPath: path }),
  uploadBytesResumable: (...args: unknown[]) => uploadBytesResumable(...args),
  getDownloadURL: async (r: { fullPath: string }) => `https://firebasestorage.googleapis.com/${r.fullPath}`,
  deleteObject: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ getFirebaseStorage: () => ({}) }));

describe("upload: catalog pictures get the long public cache, documents do not", () => {
  beforeEach(() => {
    uploadBytesResumable.mockReset();
    uploadBytesResumable.mockImplementation((r: { fullPath: string }) => {
      const task = {
        snapshot: { ref: r, bytesTransferred: 1, totalBytes: 1 },
        on: (_e: string, _p: unknown, _err: unknown, done: () => void) => done(),
      };
      return task;
    });
  });

  it("product, category, banner, modifier and settings pictures", async () => {
    const svc = await import("@/services/storageService");
    const file = makeFile("a.gif", "image/gif", 10); // not resized: the path keeps .gif
    await svc.uploadProductImage(file, "p1");
    await svc.uploadCategoryImage(file, "c1");
    await svc.uploadBannerImage(file, "b1");
    await svc.uploadModifierOptionImage(file, "g1", "o1");
    await svc.uploadSettingsImage(file, "logo");
    expect(uploadBytesResumable).toHaveBeenCalledTimes(5);
    for (const [r, , meta] of uploadBytesResumable.mock.calls) {
      expect((r as { fullPath: string }).fullPath).toMatch(/\.gif$/);
      expect(meta).toEqual({ contentType: "image/gif", cacheControl: CATALOG_IMAGE_CACHE_CONTROL });
    }
    expect(CATALOG_IMAGE_CACHE_CONTROL).toBe("public, max-age=31536000, immutable");
  });

  it("an invoice (direct upload) keeps the default cache", async () => {
    const svc = await import("@/services/storageService");
    await svc.uploadImageWithProgress(makeFile("inv.pdf", "application/pdf", 10), "invoice-files/x.pdf");
    expect(uploadBytesResumable.mock.calls[0][2]).toEqual({ contentType: "application/pdf" });
  });
});

describe("display: Firebase pictures through the image optimizer", () => {
  it("which pictures", () => {
    expect(isFirebaseStorageUrl(FIREBASE)).toBe(true);
    expect(isFirebaseStorageUrl("https://x.firebasestorage.app/o/a.jpg")).toBe(true);
    expect(keepOriginalImage(FIREBASE)).toBe(false);
    expect(keepOriginalImage("/meskahphoto.png")).toBe(false);
    expect(keepOriginalImage("https://example.com/a.jpg")).toBe(true);
  });

  it("optimizer error → the original once; a second error → failed", () => {
    const { result } = renderHook(() => useOptimizedImage(FIREBASE));
    expect(result.current).toMatchObject({ unoptimized: false, failed: false });
    act(() => result.current.onError());
    expect(result.current).toMatchObject({ unoptimized: true, failed: false });
    act(() => result.current.onError());
    expect(result.current.failed).toBe(true);
  });

  it("the card: optimized URL, a tiny blurred preview and the café gradient until it loads", async () => {
    const { container } = render(<ProductImage image={FIREBASE} alt="Latte" />);
    const main = container.querySelector('img[alt="Latte"]') as HTMLImageElement;
    expect(main.getAttribute("src")).toMatch(/\/_next\/image\?url=https%3A%2F%2Ffirebasestorage/);
    expect(main.getAttribute("srcset")).toContain("/_next/image?url=");
    const blur = container.querySelector("[data-image-blur]") as HTMLImageElement;
    expect(blur.getAttribute("sizes")).toBe("32px");
    expect(blur.getAttribute("src")).toMatch(/\/_next\/image\?url=https%3A%2F%2Ffirebasestorage/);
    expect(container.querySelector("[data-image-loading]")).not.toBeNull();

    fireEvent.load(main);
    await waitFor(() => expect(container.querySelector("[data-image-blur]")).toBeNull());
    expect(container.querySelector("[data-image-loading]")).toBeNull();
    expect(main.className).toContain("opacity-100");
  });

  it("the optimizer fails → the original picture, then the placeholder", () => {
    const { container } = render(<ProductImage image={FIREBASE} alt="Latte" />);
    fireEvent.error(container.querySelector('img[alt="Latte"]')!);
    const original = container.querySelector('img[alt="Latte"]') as HTMLImageElement;
    expect(original.getAttribute("src")).toBe(FIREBASE);
    expect(container.querySelector("[data-image-blur]")).toBeNull();
    fireEvent.error(original);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("whole picture: one real download, the margins are the tiny copy", async () => {
    const { container } = render(<ProductImage image={FIREBASE} alt="Poster" full />);
    const backdrop = container.querySelector("[data-full-image-backdrop]") as HTMLImageElement;
    expect(backdrop.getAttribute("sizes")).toBe("32px");
    expect(backdrop.className).toContain("blur-xl");
    const main = container.querySelector("[data-full-image]") as HTMLImageElement;
    expect(main.getAttribute("sizes")).not.toBe("32px");
    expect(main.className).toContain("object-contain");
    fireEvent.load(main);
    // The margins stay after load (not removed like the preview of a cropped card).
    await waitFor(() =>
      expect(container.querySelector("[data-full-image-backdrop]")!.className).toContain("opacity-60")
    );
  });

  it("a thumbnail gets no preview (it is as small as one)", () => {
    const { container } = render(<ProductImage image={FIREBASE} alt="t" thumbnail />);
    expect(container.querySelector("[data-image-blur]")).toBeNull();
    expect(container.querySelector('img[alt="t"]')!.getAttribute("sizes")).toBe("56px");
  });

  it("PictureFill: optimized, and in whole-picture mode the margins are the tiny copy", () => {
    const { container } = render(<PictureFill src={FIREBASE} alt="b" sizes="360px" full />);
    expect(container.querySelector('img[alt="b"]')!.getAttribute("src")).toMatch(/\/_next\/image\?url=https%3A%2F%2Ffirebasestorage/);
    expect(container.querySelector("[data-full-image-backdrop]")!.getAttribute("sizes")).toBe("32px");
  });

  it("banners, the store picture and category icons no longer skip the optimizer for Firebase", () => {
    const banner = read("src/features/catalog/banner-hero.tsx");
    expect(banner).toContain("useOptimizedImage(image)");
    expect(banner).toContain(`sizes={unoptimized ? sizes : "64px"}`);
    expect(read("src/features/catalog/hero-banner.tsx")).toContain("unoptimized={keepOriginalImage(imageSrc)}");
    expect(read("src/features/catalog/category-product-section.tsx")).toContain("unoptimized={keepOriginalImage(thumb)}");
    for (const path of [
      "src/components/catalog/product-image.tsx",
      "src/components/catalog/picture-fill.tsx",
      "src/features/catalog/banner-hero.tsx",
      "src/features/catalog/hero-banner.tsx",
      "src/features/catalog/category-product-section.tsx",
    ]) {
      expect(read(path)).not.toMatch(/includes\("firebasestorage"\)/);
    }
  });

  it("next.config: WebP only, a 31-day cache, the default sizes kept (the PDF menu relies on them)", async () => {
    const config = (await import("../next.config.mjs")).default as {
      images: { formats: string[]; minimumCacheTTL: number; deviceSizes?: unknown; imageSizes?: unknown };
    };
    expect(config.images.formats).toEqual(["image/webp"]);
    expect(config.images.minimumCacheTTL).toBe(31 * 24 * 60 * 60);
    expect(config.images.deviceSizes).toBeUndefined();
    expect(config.images.imageSizes).toBeUndefined();
  });
});
