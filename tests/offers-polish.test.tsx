import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Category, Product } from "@/types";

/**
 * Offers polish: (1) 🚚 tags for products / categories with free delivery, (2) the assistant's
 * "Offers" = exactly the Offers page (no banner lines, no popular products in their place), in the
 * page language, (3) "Show the whole picture" on a product / bundle (off by default).
 */

vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED.he[key] ?? ADMIN_TRANSLATIONS.he[key] ?? fallback ?? key;
  return { useT: () => t, useLocale: () => ({ locale: "he", dir: "rtl" }) };
});
const CATEGORY_DOCS: Array<Partial<Category> & { id: string }> = [
  { id: "campaigns", freeDelivery: true, freeDeliveryMin: 0, parentId: null },
  { id: "coffee", parentId: null },
];
vi.mock("@/services/categoryService", () => ({
  subscribeToCategories: (onData: (c: unknown[]) => void) => {
    onData(CATEGORY_DOCS);
    return () => {};
  },
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: ({ fill: _fill, unoptimized: _u, priority: _p, ...rest }: Record<string, unknown>) => <img {...(rest as object)} />,
}));

const { buildAssistantContext } = await import("@/lib/assistant/build-context");
const { processQuickAction } = await import("@/lib/assistant/engine");
const { DEFAULT_ASSISTANT_CONFIG } = await import("@/lib/assistant/types");
const { DEFAULT_FULFILLMENT } = await import("@/lib/fulfillment/settings");
const { DEFAULT_OPENING_HOURS } = await import("@/lib/settings/opening-hours");
const { readBundle } = await import("@/lib/bundles/bundle");
const { parseBundleInput } = await import("@/lib/bundles/admin");
const { ProductImage } = await import("@/components/catalog/product-image");
const { PictureFill } = await import("@/components/catalog/picture-fill");
const { ProductFreeDeliveryTag } = await import("@/features/sales/sale-price-view");
const { AssistantBundleCard } = await import("@/features/assistant/assistant-parts");
const { productSchema, categorySchema } = await import("@/lib/validation/schemas");
const { mapProduct, mapCategory } = await import("@/lib/mappers");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");

afterEach(cleanup);
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const NOW = new Date("2026-11-28T10:00:00Z");
const SALE = [{ saleId: "S1", kind: "percent", value: 20, startsAt: "2026-01-01T00:00:00Z", endsAt: "2027-01-01T00:00:00Z" }];

function cat(id: string, sortOrder: number, over: Partial<Category> = {}): Category {
  return { id, name_he: `${id}-he`, name_ar: `${id}-ar`, name_en: `${id}-en`, icon: "", image: "", color: "#000", sortOrder, active: true, parentId: null, ...over };
}
function prod(id: string, categoryId: string, sortOrder: number, over: Partial<Product> = {}): Product {
  return {
    id,
    name_he: id,
    name_ar: id,
    name_en: id,
    description_he: "",
    description_ar: "",
    description_en: "",
    categoryId,
    price: 30,
    cost: 0,
    profit: 0,
    businessType: "food",
    image: "",
    isPopular: false,
    isNew: false,
    available: true,
    active: true,
    sortOrder,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

function bundleDoc(over: Record<string, unknown> = {}) {
  return {
    name: { he: "חבילת בוקר", ar: "باقة الصباح", en: "Morning" },
    description: { he: "", ar: "", en: "" },
    price: 40,
    startsAt: "2026-11-01T00:00:00.000Z",
    endsAt: "2026-12-31T00:00:00.000Z",
    slots: [{ id: "c", kind: "fixed", productId: "latte", quantity: 2 }],
    freeDelivery: true,
    freeDeliveryMin: 0,
    couponsAllowed: false,
    ...over,
  };
}

describe("assistant: 'Offers' = the Offers page", () => {
  const categories = [cat("coffee", 1, { showOnOffers: true }), cat("desserts", 2)];
  const products = [
    prod("latte", "coffee", 1, { price: 25, sales: SALE } as Partial<Product>),
    prod("espresso", "coffee", 2, { isPopular: true }),
    prod("cake", "desserts", 1),
    prod("brownie", "desserts", 2, { isNew: true }),
  ];
  const ctx = (locale: "he" | "ar" | "en", over: { featured?: string[]; bundles?: ReturnType<typeof readBundle>[] } = {}) =>
    buildAssistantContext({
      locale,
      products,
      categories,
      config: { ...DEFAULT_ASSISTANT_CONFIG, enabled: true, featuredProductIds: over.featured ?? ["espresso", "cake"] },
      // Banners with Hebrew-only titles used to be listed here, also in Arabic.
      banners: [{ title: "קפה איכותי", subtitle: "" }, { title: "שייקים ביתיים", subtitle: "" }],
      now: NOW,
      bundles: (over.bundles ?? [readBundle("B1", bundleDoc())]).filter((b): b is NonNullable<typeof b> => !!b),
      store: { phone: "", address: "", hoursText: "", whatsapp: "", mapsUrl: "", fulfillment: DEFAULT_FULFILLMENT, openingHours: DEFAULT_OPENING_HOURS },
    });
  const offers = (locale: "he" | "ar" | "en", over?: Parameters<typeof ctx>[1]) => processQuickAction("offers", ctx(locale, over), { message: "", locale, quickActionId: "offers" });

  it("bundles → on sale → marked categories → recommended; each product once; no banner lines", () => {
    const r = offers("he");
    expect(r.message).toBe("הנה המבצעים שלנו:");
    expect(r.message).not.toContain("קפה איכותי");
    expect(r.products).toEqual([]);
    expect(r.offers!.bundles.map((b) => [b.id, b.name, b.price, b.saveAtLeast, b.freeDeliveryMin])).toEqual([["B1", "חבילת בוקר", 40, 0, 0]]);
    expect(r.offers!.sections.map((s) => [s.kind, s.title, s.products.map((p) => p.id)])).toEqual([
      ["onSale", "במבצע עכשיו", ["latte"]],
      ["category", "coffee-he", ["espresso"]],
      ["recommended", "מומלצים", ["cake"]],
    ]);
  });

  it("in the page language (Arabic titles, Arabic bundle name)", () => {
    const r = offers("ar");
    expect(r.message).toBe("إليك عروضنا:");
    expect(r.offers!.bundles[0]!.name).toBe("باقة الصباح");
    expect(r.offers!.sections.map((s) => s.title)).toEqual(["في العرض الآن", "coffee-ar", "موصى به"]);
    expect(JSON.stringify(r)).not.toMatch(/[֐-׿]/); // no Hebrew left
  });

  it("ended bundles, and bundles that can't be put together now, are left out", () => {
    const ended = readBundle("B2", bundleDoc({ endsAt: "2026-11-20T00:00:00.000Z" }));
    const empty = readBundle("B3", bundleDoc({ slots: [{ id: "c", kind: "fixed", productId: "gone", quantity: 1 }] }));
    const r = offers("en", { bundles: [ended, empty] });
    expect(r.offers!.bundles).toEqual([]);
  });

  it("nothing on offer: 'No offers right now' + a link to the menu (no popular products)", () => {
    const quiet = buildAssistantContext({
      locale: "he",
      products: [prod("espresso", "desserts", 1, { isPopular: true })],
      categories: [cat("desserts", 1)],
      config: { ...DEFAULT_ASSISTANT_CONFIG, enabled: true, featuredProductIds: [] },
      banners: [{ title: "קפה איכותי", subtitle: "" }],
      now: NOW,
      store: { phone: "", address: "", hoursText: "", whatsapp: "", mapsUrl: "", fulfillment: DEFAULT_FULFILLMENT, openingHours: DEFAULT_OPENING_HOURS },
    });
    const r = processQuickAction("offers", quiet, { message: "", locale: "he", quickActionId: "offers" });
    expect(r).toMatchObject({ message: "אין מבצעים כרגע. כל המוצרים מחכים לכם בתפריט.", products: [], menuLink: true });
    expect(r.offers).toBeUndefined();
  });

  it("the chat shows the parts, bundle cards linking to /offers, and the menu button", () => {
    render(<AssistantBundleCard bundle={{ id: "B1", name: "חבילת בוקר", price: 40, saveAtLeast: 10, freeDeliveryMin: 0 }} />);
    const link = screen.getByRole("link");
    // feat/bundle-extras: the card opens that bundle's chooser on the Offers page.
    expect(link.getAttribute("href")).toBe("/offers?bundle=B1");
    expect(link.textContent).toContain(UI_TRANSLATIONS_SEED.he["assistant.chooseBundle"]);
    expect(link.textContent).toContain("🚚");
    const drawer = read("src/features/assistant/assistant-drawer.tsx");
    expect(drawer).toContain("data-assistant-offers");
    expect(drawer).toContain('router.push("/catalog")');
    expect(read("src/lib/assistant/server-data.ts")).toContain("listActiveBundles(db)");
    expect(read("src/features/assistant/assistant-context.tsx")).toContain("clientContext(locale, products, categories, config, settings, bundles)");
  });
});

describe("🚚 tag for a product / category with free delivery", () => {
  it("a product of a free-delivery category gets the tag; others don't", () => {
    const { container, rerender } = render(<ProductFreeDeliveryTag product={prod("offer01", "campaigns", 1, { price: 100 })} />);
    expect(container.querySelector("[data-free-delivery-tag]")?.textContent).toContain(UI_TRANSLATIONS_SEED.he["offers.freeDelivery"]);
    rerender(<ProductFreeDeliveryTag product={prod("latte", "coffee", 1)} />);
    expect(container.querySelector("[data-free-delivery-tag]")).toBeNull();
    rerender(<ProductFreeDeliveryTag product={prod("cake", "coffee", 1, { freeDelivery: true, freeDeliveryMin: 80 })} />);
    expect(container.querySelector("[data-free-delivery-tag]")?.textContent).toContain("80");
  });

  it("on the card, in the product window and in the cart", () => {
    expect(read("src/features/catalog/product-card.tsx")).toContain("<ProductFreeDeliveryTag product={product} />");
    expect(read("src/features/catalog/product-detail-drawer.tsx")).toContain("<ProductFreeDeliveryTag product={liveProduct ?? product} />");
    expect(read("src/features/cart/cart-panel.tsx")).toContain("data-cart-free-delivery");
    expect(read("src/features/cart/cart-context.tsx")).toContain("productFreeDeliveryMins");
  });
});

describe("show the whole picture", () => {
  it("off: cropped as before; on: the whole picture (contain) over a blurred copy", () => {
    const { container, rerender } = render(<ProductImage image="https://firebasestorage.googleapis.com/x.jpg" alt="p" />);
    expect(container.querySelector("[data-full-image-backdrop]")).toBeNull();
    expect(container.querySelector("img")!.className).toContain("object-cover");
    rerender(<ProductImage image="https://firebasestorage.googleapis.com/x.jpg" alt="p" full className="object-cover object-center" />);
    expect(container.querySelector("[data-full-image-backdrop]")!.className).toContain("blur-xl");
    const main = container.querySelector("[data-full-image]")!;
    expect(main.className).toContain("object-contain");
    expect(main.className).not.toContain("object-cover");
  });

  it("the same in the places that draw the picture themselves", () => {
    const { container, rerender } = render(<PictureFill src="https://firebasestorage.googleapis.com/y.jpg" alt="" sizes="64px" />);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    rerender(<PictureFill src="https://firebasestorage.googleapis.com/y.jpg" alt="" sizes="64px" full />);
    expect(container.querySelectorAll("img")).toHaveLength(2);
    expect(container.querySelector("[data-full-image]")!.className).toContain("object-contain");
  });

  it("wired everywhere a product / bundle picture shows", () => {
    expect(read("src/features/catalog/product-card.tsx")).toContain("full={product.showFullImage}");
    expect(read("src/features/catalog/product-detail-drawer.tsx")).toContain("full={(liveProduct ?? product).showFullImage}");
    expect(read("src/features/cart/cart-panel.tsx")).toContain("full={item.product.showFullImage}");
    expect(read("src/features/menu-display/menu-display-view.tsx")).toContain("full={product.showFullImage}");
    expect(read("src/features/menu-display/menu-product-details-modal.tsx")).toContain("full={product.showFullImage}");
    expect(read("src/features/bundles/bundles-section.tsx")).toContain("full={bundle.showFullImage}");
    expect(read("src/features/assistant/assistant-parts.tsx").match(/full=\{/g)?.length).toBe(4);
  });

  it("off by default: product (schema and old documents) and bundle", () => {
    expect(productSchema.parse({ nameHe: "א", nameAr: "ب", nameEn: "c", descriptionHe: "ת", descriptionAr: "و", descriptionEn: "d", categoryId: "x", price: 10 })).toMatchObject({ showFullImage: false, freeDelivery: false, freeDeliveryMin: 0 });
    const doc = { id: "p", nameHe: "א", nameAr: "ب", nameEn: "c", categoryId: "x", price: 10, cost: 0, profit: 0, businessType: "food", imageUrl: "", available: true, popular: false, newProduct: false, active: true, sortOrder: 1 };
    expect(mapProduct(doc as never)).toMatchObject({ showFullImage: false, freeDelivery: false, freeDeliveryMin: 0 });
    expect(mapProduct({ ...doc, showFullImage: true, freeDelivery: true, freeDeliveryMin: 80 } as never)).toMatchObject({ showFullImage: true, freeDelivery: true, freeDeliveryMin: 80 });
    expect(categorySchema.parse({ nameHe: "א", nameAr: "ب", nameEn: "c", icon: "coffee", sortOrder: 1 })).toMatchObject({ freeDelivery: false, freeDeliveryMin: 0 });
    expect(mapCategory({ id: "c", nameHe: "א", nameAr: "ب", nameEn: "c", icon: "coffee", imageUrl: "", sortOrder: 1, active: true })).toMatchObject({ freeDelivery: false });
    expect(readBundle("B1", bundleDoc())!.showFullImage).toBeUndefined();
    expect(readBundle("B1", bundleDoc({ showFullImage: true }))!.showFullImage).toBe(true);
    const parsed = parseBundleInput({ ...bundleDoc(), showFullImage: true });
    expect(parsed.ok && parsed.input.showFullImage).toBe(true);
  });
});

describe("admin", () => {
  it("free delivery and the whole picture in the product editor; free delivery in the category editor; whole picture on a bundle", () => {
    const productForm = read("src/features/admin/product-form/product-form-dialog.tsx");
    expect(productForm).toContain('form.register("showFullImage")');
    expect(productForm).toContain('hint={t("admin.products.freeDeliveryHint")}');
    const categories = read("src/features/admin/categories-admin.tsx");
    expect(categories).toContain('hint={t("admin.categories.freeDeliveryHint")}');
    expect(categories).toContain("data-category-free-delivery-badge");
    expect(read("src/features/admin/bundles-admin.tsx")).toContain("data-bundle-full-image");
  });

  it("texts in he / ar / en", () => {
    for (const l of ["he", "ar", "en"] as const) {
      for (const k of ["admin.products.freeDeliveryHint", "admin.categories.freeDeliveryHint", "admin.productForm.showFullImage", "admin.productForm.showFullImageHint"]) {
        expect(ADMIN_TRANSLATIONS[l][k], `${l} ${k}`).toBeTruthy();
      }
      for (const k of ["assistant.chooseBundle", "assistant.toMenu"]) expect(UI_TRANSLATIONS_SEED[l][k], `${l} ${k}`).toBeTruthy();
    }
  });
});
