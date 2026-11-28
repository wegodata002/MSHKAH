// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeFirestore } from "./helpers/fake-firestore";
import { buildServerOrder, createOrderRequestSchema, type CatalogProduct, type CreateOrderRequest } from "@/lib/orders/server-order";
import { DEFAULT_FULFILLMENT, type FulfillmentSettings } from "@/lib/fulfillment/settings";
import { DEFAULT_OPENING_HOURS } from "@/lib/settings/opening-hours";
import { localToDate } from "@/lib/fulfillment/availability";
import { readBundle, type Bundle } from "@/lib/bundles/bundle";
import { priceOrderLines } from "@/lib/orders/price-lines";
import { categoryFreeDeliveryMin, ownFreeDeliveryMin, productFreeDeliveryMin } from "@/lib/delivery/product-free-delivery";
import { attachCategoryFreeDelivery } from "@/lib/delivery/server-free-delivery";
import { cartFreeDeliveryFrom } from "@/lib/bundles/cart-bundle";

/**
 * Free delivery without a discount, set on a product or a category (e.g. the "حملات مشكاة" ₪100
 * products whose picture says "التوصيل مجاني"). One rule on the server for the order and the card
 * charge: the amount charged = the amount on the screen. The area's minimum order still applies.
 */

const WITH_DELIVERY: FulfillmentSettings = {
  ...DEFAULT_FULFILLMENT,
  delivery: { ...DEFAULT_FULFILLMENT.delivery, enabled: true, zones: [{ id: "ein-mahel", name: { he: "עין מאהל", ar: "عين ماهل", en: "Ein Mahel" }, fee: 15, minOrder: 50 }] },
};

const fake = createFakeFirestore();
const pages: Array<{ amount: string }> = [];
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => fake.db }));
vi.mock("@/lib/payments/hyp/config", () => ({ isHypConfigured: () => true, HypConfigError: class extends Error {} }));
vi.mock("@/lib/payments/hyp/client", () => ({
  createHypPaymentPage: async (input: { amount: string }) => {
    pages.push(input);
    return "https://pay.example/redirect";
  },
  verifyHypRedirect: async () => ({ ok: false }),
}));
vi.mock("@/lib/payments/hyp/pipeline", () => ({ runPaidPostPaymentTasks: async () => {}, runFailedPostPaymentTasks: async () => {} }));
vi.mock("@/lib/orders/admin-modifier-config", () => ({ loadModifierConfigs: async () => new Map() }));
vi.mock("@/lib/orders/server-context", () => ({ loadFulfillmentContext: async () => ({ fulfillment: WITH_DELIVERY, openingHours: DEFAULT_OPENING_HOURS }) }));

const { createHypPaymentAttempt } = await import("@/lib/payments/hyp/process");

const NOON = localToDate({ year: 2026, month: 11, day: 25 }, 12 * 60);

const CATALOG: Record<string, CatalogProduct> = {
  offer01: { price: 100, nameHe: "عرض 01", available: true, categoryId: "campaigns" },
  offer02: { price: 100, nameHe: "عرض 02", available: true, categoryId: "campaigns", subcategoryId: "campaigns-big" },
  latte: { price: 16, nameHe: "לאטה", available: true, categoryId: "coffee" },
  croissant: { price: 12, nameHe: "קרואסון", available: true, categoryId: "pastry", freeDelivery: true, freeDeliveryMin: 0 },
  cake: { price: 30, nameHe: "עוגה", available: true, categoryId: "desserts" },
};
const CATEGORIES: Record<string, Record<string, unknown>> = {
  campaigns: { nameHe: "حملات مشكاة", freeDelivery: true, freeDeliveryMin: 0, parentId: null },
  "campaigns-big": { nameHe: "גדולים", parentId: "campaigns" },
  coffee: { nameHe: "קפה", parentId: null },
  pastry: { nameHe: "מאפים", parentId: null },
  desserts: { nameHe: "קינוחים", parentId: null },
};

/** "Coffee + pastry for ₪25" (no free delivery of its own). */
const BREAKFAST: Bundle = readBundle("Breakfast1", {
  name: { he: "בוקר", ar: "", en: "" },
  description: { he: "", ar: "", en: "" },
  price: 25,
  startsAt: "2026-11-24T05:00:00.000Z",
  endsAt: "2026-11-30T21:59:00.000Z",
  slots: [
    { id: "coffee", kind: "fixed", productId: "latte", quantity: 1 },
    { id: "pastry", kind: "fixed", productId: "croissant", quantity: 1 },
  ],
  freeDelivery: false,
  freeDeliveryMin: 0,
  couponsAllowed: false,
})!;

function putCatalog(catalog = CATALOG, categories = CATEGORIES) {
  for (const [id, c] of Object.entries(catalog)) fake.put("products", id, c as Record<string, unknown>);
  for (const [id, c] of Object.entries(categories)) fake.put("categories", id, c);
  fake.put("bundles", "Breakfast1", { ...BREAKFAST } as unknown as Record<string, unknown>);
}

/** The products as the order route loads them (with the categories' free delivery attached). */
async function loaded(ids: string[]) {
  const map = new Map<string, CatalogProduct | undefined>(ids.map((id) => [id, fake.get("products", id) as CatalogProduct | undefined]));
  await attachCategoryFreeDelivery(fake.db as never, map);
  return map;
}

function request(extra: Partial<CreateOrderRequest>): CreateOrderRequest {
  const parsed = createOrderRequestSchema.safeParse({
    items: [],
    customer: { name: "דנה", phone: "0501234567" },
    locale: "he",
    payment: "online",
    fulfillment: { type: "delivery", zoneId: "ein-mahel", address: "הרחוב 1" },
    ...extra,
  });
  if (!parsed.success) throw new Error(parsed.error.message);
  return parsed.data;
}

async function build(req: CreateOrderRequest) {
  const ids = [...req.items.map((i) => i.productId), ...(req.bundles ?? []).flatMap((b) => b.picks.map((p) => p.productId))];
  return buildServerOrder(req, {
    products: await loaded(ids),
    modifierConfigs: new Map(),
    bundles: new Map([["Breakfast1", BREAKFAST]]),
    fulfillment: WITH_DELIVERY,
    openingHours: DEFAULT_OPENING_HOURS,
    now: NOON,
    orderNumber: "MC-2026-FREE0001",
    storeCoupon: null,
  });
}

class FakeTimestamp {
  constructor(private readonly at: Date) {}
  toDate() {
    return this.at;
  }
}

async function charge(orderId: string, order: Record<string, unknown>) {
  fake.put("orders", orderId, { ...order, createdAt: new FakeTimestamp(NOON) });
  await createHypPaymentAttempt(orderId);
  return pages.at(-1)!.amount;
}

describe("the rule (pure)", () => {
  const cats = new Map(Object.entries(CATEGORIES));
  const of = (id: string) => cats.get(id);

  it("a product's own free delivery: off unless set; the minimum (0 = any)", () => {
    expect(ownFreeDeliveryMin({})).toBeNull();
    expect(ownFreeDeliveryMin({ freeDelivery: false, freeDeliveryMin: 50 })).toBeNull();
    expect(ownFreeDeliveryMin({ freeDelivery: true })).toBe(0);
    expect(ownFreeDeliveryMin({ freeDelivery: true, freeDeliveryMin: 80 })).toBe(80);
    expect(ownFreeDeliveryMin({ freeDelivery: "yes", freeDeliveryMin: 80 })).toBeNull();
  });

  it("a marked root covers its subcategories; a subcategory alone only its products", () => {
    expect(categoryFreeDeliveryMin({ categoryId: "campaigns" }, of)).toBe(0);
    expect(categoryFreeDeliveryMin({ categoryId: "campaigns", subcategoryId: "campaigns-big" }, of)).toBe(0);
    // Older data: the subcategory saved as the category → its parent still counts.
    expect(categoryFreeDeliveryMin({ categoryId: "campaigns-big" }, of)).toBe(0);
    const onlySub = new Map(Object.entries({ ...CATEGORIES, campaigns: { parentId: null }, "campaigns-big": { parentId: "campaigns", freeDelivery: true, freeDeliveryMin: 60 } }));
    expect(categoryFreeDeliveryMin({ categoryId: "campaigns", subcategoryId: "campaigns-big" }, (id) => onlySub.get(id))).toBe(60);
    expect(categoryFreeDeliveryMin({ categoryId: "campaigns" }, (id) => onlySub.get(id))).toBeNull();
    expect(categoryFreeDeliveryMin({ categoryId: "coffee" }, of)).toBeNull();
  });

  it("product and category: the easier minimum counts", () => {
    expect(productFreeDeliveryMin({ freeDelivery: true, freeDeliveryMin: 120 }, 80)).toBe(80);
    expect(productFreeDeliveryMin({ freeDelivery: true, freeDeliveryMin: 40 }, 80)).toBe(40);
    expect(productFreeDeliveryMin({}, null)).toBeNull();
  });
});

describe("the server loader", () => {
  beforeEach(() => {
    fake.reset();
    putCatalog();
  });

  it("attaches the categories' free delivery, and never trusts that field on the product document", async () => {
    fake.put("products", "cake", { ...CATALOG.cake, categoryFreeDeliveryMin: 0 } as Record<string, unknown>);
    const map = await loaded(["offer01", "offer02", "latte", "cake"]);
    expect(map.get("offer01")!.categoryFreeDeliveryMin).toBe(0);
    expect(map.get("offer02")!.categoryFreeDeliveryMin).toBe(0);
    expect(map.get("latte")!.categoryFreeDeliveryMin).toBeNull();
    expect(map.get("cake")!.categoryFreeDeliveryMin).toBeNull(); // forged on the document: ignored
  });
});

describe("pricing (order and charge use the same function)", () => {
  beforeEach(() => {
    fake.reset();
    putCatalog();
  });

  it("a product of a free-delivery category: free from any amount; nothing marked: none", async () => {
    const ctx = { modifierConfigs: new Map(), now: NOON, locale: "he" as const };
    const free = priceOrderLines({ items: [{ productId: "offer01", quantity: 1 }] }, { ...ctx, products: await loaded(["offer01"]) });
    expect(free.ok && free.value.freeDeliveryFrom).toBe(0);
    const none = priceOrderLines({ items: [{ productId: "cake", quantity: 2 }] }, { ...ctx, products: await loaded(["cake"]) });
    expect(none.ok && none.value.freeDeliveryFrom).toBeNull();
  });

  it("the price doesn't change (no discount, no savings)", async () => {
    const r = priceOrderLines({ items: [{ productId: "offer01", quantity: 1 }] }, { modifierConfigs: new Map(), now: NOON, products: await loaded(["offer01"]) });
    expect(r.ok && r.value).toMatchObject({ subtotal: 100, savings: 0 });
  });
});

describe("order and card charge: the amount charged = the screen", () => {
  beforeEach(() => {
    fake.reset();
    pages.length = 0;
    putCatalog();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(NOON.getTime() + 5 * 60_000));
  });

  it("عرض 01 (₪100, category with free delivery): delivery 0, charged ₪100", async () => {
    const built = await build(request({ items: [{ productId: "offer01", quantity: 1 }] }));
    if (!built.ok) throw new Error(JSON.stringify(built.error));
    expect(built.order).toMatchObject({ subtotal: 100, delivery: 0, total: 100, freeDelivery: { regularFee: 15 } });
    expect(await charge("OrderF001", built.order as unknown as Record<string, unknown>)).toBe("100.00");
  });

  it("from a minimum: below it the fee is charged, from it delivery is free — on the screen and at the charge", async () => {
    putCatalog(CATALOG, { ...CATEGORIES, campaigns: { ...CATEGORIES.campaigns, freeDeliveryMin: 150 } });
    const below = await build(request({ items: [{ productId: "offer01", quantity: 1 }] }));
    if (!below.ok) throw new Error(JSON.stringify(below.error));
    expect(below.order).toMatchObject({ subtotal: 100, delivery: 15, total: 115 });
    expect(await charge("OrderF002", below.order as unknown as Record<string, unknown>)).toBe("115.00");
    const over = await build(request({ items: [{ productId: "offer01", quantity: 1 }, { productId: "cake", quantity: 2 }] }));
    if (!over.ok) throw new Error(JSON.stringify(over.error));
    expect(over.order).toMatchObject({ subtotal: 160, delivery: 0, total: 160 });
    expect(await charge("OrderF003", over.order as unknown as Record<string, unknown>)).toBe("160.00");
  });

  it("a product with free delivery inside a bundle counts too", async () => {
    const built = await build(
      request({ items: [{ productId: "cake", quantity: 1 }], bundles: [{ bundleId: "Breakfast1", quantity: 1, picks: [{ slotId: "coffee", productId: "latte" }, { slotId: "pastry", productId: "croissant" }] }] })
    );
    if (!built.ok) throw new Error(JSON.stringify(built.error));
    expect(built.order).toMatchObject({ subtotal: 55, delivery: 0, total: 55 });
    expect(await charge("OrderF004", built.order as unknown as Record<string, unknown>)).toBe("55.00");
  });

  it("switched off in the admin after the order: the charge follows the database (fee back)", async () => {
    const built = await build(request({ items: [{ productId: "offer01", quantity: 1 }] }));
    if (!built.ok) throw new Error("not built");
    fake.put("categories", "campaigns", { ...CATEGORIES.campaigns, freeDelivery: false });
    expect(await charge("OrderF005", built.order as unknown as Record<string, unknown>)).toBe("115.00");
  });

  it("the area's minimum order (₪50) still applies", async () => {
    const built = await build(request({ items: [{ productId: "croissant", quantity: 1 }] }));
    expect(built.ok).toBe(false);
    if (!built.ok) expect(built.error).toMatchObject({ code: "BELOW_MINIMUM", minOrder: 50 });
  });
});

describe("the cart works it out the same way", () => {
  it("products with free delivery (alone or in a bundle), with the sales and bundles", () => {
    expect(cartFreeDeliveryFrom([], [], [null, 80])).toBe(80);
    expect(cartFreeDeliveryFrom([{ sale: { freeDelivery: true, freeDeliveryMin: 120 } }], [], [80])).toBe(80);
    expect(cartFreeDeliveryFrom([], [], [null])).toBeNull();
    expect(cartFreeDeliveryFrom([], [])).toBeNull();
  });
});
