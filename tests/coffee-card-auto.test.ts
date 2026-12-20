// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createFakeFirestore } from "./helpers/fake-firestore";
import {
  CoffeeUnavailableError,
  bundleUnitKey,
  coffeeGiftNames,
  cupsOnPaid,
  cupsToReverse,
  isCoffeeProduct,
  isUnitKey,
  itemUnitKey,
  pickGiftUnits,
  planCoffeeOrder,
  readOrderCoffee,
} from "@/lib/loyalty/coffee-order";
import {
  coffeeForCharge,
  coffeeOrderTxPart,
  countCoffeeForPaidOrder,
  readCoffeeOrderContext,
  reverseCoffeeForOrder,
} from "@/lib/loyalty/admin/coffee-orders";
import { addCoffeeCups } from "@/lib/loyalty/admin/coffee";
import { saveOrderWithParts } from "@/lib/firebase/order-tx-part";
import { buildServerOrder, createOrderRequestSchema, type CatalogProduct, type CreateOrderRequest } from "@/lib/orders/server-order";
import { handleCreateOrder, type CreateOrderDeps } from "@/lib/orders/create-order-handler";
import { handleWaiterOrder, type WaiterOrderDeps } from "@/lib/waiter/new-order";
import { priceOrderLines } from "@/lib/orders/price-lines";
import { chargeFromCatalogSum } from "@/lib/payments/hyp/amounts";
import { readBundle, type Bundle } from "@/lib/bundles/bundle";
import { DEFAULT_FULFILLMENT, normalizeFulfillmentSettings } from "@/lib/fulfillment/settings";
import { DEFAULT_OPENING_HOURS } from "@/lib/settings/opening-hours";
import { localToDate } from "@/lib/fulfillment/availability";
import { buildProductBuilderConfig } from "@/lib/product-builder/engine";
import { parseLoyaltySettings, readCoffeeCategoryId } from "@/lib/loyalty/settings";
import { checkoutFingerprint } from "@/features/checkout/checkout-fingerprint";
import { cartCoffee, chooseGift } from "@/lib/loyalty/coffee-cart";
import { UI_TRANSLATIONS_SEED as uiTranslationsSeed } from "@/data/ui-translations-seed";
import { ADMIN_TRANSLATIONS as adminTranslations } from "@/data/admin-translations";

/**
 * Coffee card from orders: hot drinks of a club member's order go on the card, the free cup comes in
 * the same order (the cheapest unless chosen; add-ons free), before the coupon / minimums / points;
 * the card changes in the order's transaction (held / pending → counted / reversed), once.
 */

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const NOON = localToDate({ year: 2026, month: 11, day: 25 }, 12 * 60);
const HOT = ["hot-drinks", "hot-coffee"];

const CATALOG: Record<string, CatalogProduct> = {
  latte: { price: 16, nameHe: "לאטה", nameEn: "Latte", available: true, categoryId: "hot-drinks" },
  espresso: { price: 10, nameHe: "אספרסו", nameEn: "Espresso", available: true, categoryId: "hot-drinks", subcategoryId: "hot-coffee" },
  tea: { price: 9, nameHe: "תה", nameEn: "Tea", available: true, categoryId: "other", subcategoryId: "hot-coffee" },
  crepe: { price: 38, nameHe: "קרפ", nameEn: "Crepe", available: true, categoryId: "food" },
  croissant: { price: 12, nameHe: "קרואסון", nameEn: "Croissant", available: true, categoryId: "pastry" },
};
const products = () => new Map(Object.entries(CATALOG));

const LATTE_CONFIG = buildProductBuilderConfig({
  productId: "latte",
  groups: [{ id: "milk", name_he: "חלב", name_ar: "حليب", name_en: "Milk", selectionType: "single", requirement: "optional", minSelections: 0, maxSelections: 1, displayType: "buttons", sortOrder: 1, active: true, archived: false, createdAt: "", updatedAt: "" }],
  options: [{ id: "oat", groupId: "milk", name_he: "שיבולת שועל", name_ar: "شوفان", name_en: "Oat", priceDelta: 3, cost: 0, sortOrder: 1, active: true, archived: false, createdAt: "", updatedAt: "" }],
  productGroups: [{ id: "l-m", productId: "latte", groupId: "milk", sortOrder: 1, active: true }],
  productOptions: [],
  rules: [],
  suggestions: [],
  inventory: [],
});
const MODIFIERS = new Map([["latte", LATTE_CONFIG]]);
const OAT = [{ groupId: "milk", optionId: "oat", quantity: 1 }];

/** "2 hot drinks + a pastry for ₪30" (separately 10 + 16 + 12 = 38). */
const DUO = readBundle("Duo00001", {
  name: { he: "זוג בוקר", ar: "", en: "Morning duo" },
  description: { he: "", ar: "", en: "" },
  price: 30,
  startsAt: "2026-11-24T05:00:00.000Z",
  endsAt: "2026-11-30T21:59:00.000Z",
  slots: [
    { id: "drinks", kind: "choice", productIds: ["espresso", "latte"], choose: 2 },
    { id: "pastry", kind: "category", categoryId: "pastry", choose: 1 },
  ],
  freeDelivery: false,
  freeDeliveryMin: 0,
  couponsAllowed: false,
})!;
const DUO_PICKS = [
  { slotId: "drinks", productId: "espresso" },
  { slotId: "drinks", productId: "latte" },
  { slotId: "pastry", productId: "croissant" },
];

function request(extra: Record<string, unknown>): CreateOrderRequest {
  const parsed = createOrderRequestSchema.safeParse({
    items: [],
    customer: { name: "דנה", phone: "0501234567" },
    locale: "he",
    payment: "online",
    fulfillment: { type: "pickup" },
    ...extra,
  });
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues));
  return parsed.data;
}

function build(req: CreateOrderRequest, opts: { cups?: number; coupon?: { type: "percent" | "fixed"; value: number; minOrder: number } | null; bundles?: Bundle[] } = {}) {
  return buildServerOrder(req, {
    products: products(),
    modifierConfigs: MODIFIERS,
    bundles: new Map((opts.bundles ?? []).map((b) => [b.id, b])),
    fulfillment: DEFAULT_FULFILLMENT,
    openingHours: DEFAULT_OPENING_HOURS,
    now: NOON,
    orderNumber: "MC-2026-COFFEE01",
    storeCoupon: opts.coupon === undefined ? null : opts.coupon,
    ...(opts.cups !== undefined ? { coffee: { cups: opts.cups, size: 5, categoryIds: HOT } } : {}),
  });
}

// ── The rule (pure) ─────────────────────────────────────────────────────
describe("the card rule", () => {
  it("each hot drink is a cup; on a full card the next one is free and N cups come off", () => {
    // 7 hot drinks on an empty card (N = 5): 6 paid, 1 free, the card ends at 1.
    expect(planCoffeeOrder({ cups: 0, size: 5, hotUnits: 7 })).toEqual({ hotUnits: 7, free: 1, paid: 6, net: 1, cupsBefore: 0, cupsAfter: 1, size: 5 });
    // 4 on the card + 2: the second is free, the card ends at 0.
    expect(planCoffeeOrder({ cups: 4, size: 5, hotUnits: 2 })).toMatchObject({ free: 1, paid: 1, net: -4, cupsAfter: 0 });
    // No cap: 3 + 15 → free on the 3rd, 9th and 15th.
    expect(planCoffeeOrder({ cups: 3, size: 5, hotUnits: 15 })).toMatchObject({ free: 3, paid: 12, cupsAfter: 0 });
    // Cups collected by hand stay (12 on the card): one free now, 7 left.
    expect(planCoffeeOrder({ cups: 12, size: 5, hotUnits: 1 })).toMatchObject({ free: 1, paid: 0, net: -5, cupsAfter: 7 });
    // 5 drinks on an empty card fill it: the free one is the next drink.
    expect(planCoffeeOrder({ cups: 0, size: 5, hotUnits: 5 })).toMatchObject({ free: 0, cupsAfter: 5 });
    expect(planCoffeeOrder({ cups: 3, size: 5, hotUnits: 0 })).toMatchObject({ free: 0, net: 0, cupsAfter: 3 });
  });

  it("the coffee category: the chosen one or a subcategory", () => {
    expect(isCoffeeProduct(CATALOG.latte, HOT)).toBe(true);
    expect(isCoffeeProduct(CATALOG.tea, HOT)).toBe(true); // subcategory
    expect(isCoffeeProduct(CATALOG.crepe, HOT)).toBe(false);
    expect(isCoffeeProduct(CATALOG.latte, [])).toBe(false);
  });

  it("free cups: the ones chosen first (never more than the units), then the cheapest", () => {
    const lines = [
      { key: "i:0", value: 19, quantity: 2 },
      { key: "i:1", value: 10, quantity: 1 },
      { key: "b:0:1", value: 12.6, quantity: 1 },
    ];
    expect(pickGiftUnits(lines, 1)).toEqual(["i:1"]);
    expect(pickGiftUnits(lines, 2)).toEqual(["i:1", "b:0:1"]);
    expect(pickGiftUnits(lines, 1, ["i:0"])).toEqual(["i:0"]);
    expect(pickGiftUnits(lines, 3, ["i:9", "i:0", "i:0", "i:0"])).toEqual(["i:0", "i:0", "i:1"]);
    expect(pickGiftUnits(lines, 0, ["i:0"])).toEqual([]);
  });

  it("unit keys", () => {
    expect(itemUnitKey(3)).toBe("i:3");
    expect(bundleUnitKey(0, 1)).toBe("b:0:1");
    expect(isUnitKey("i:3")).toBe(true);
    expect(isUnitKey("b:0:1")).toBe(true);
    expect(isUnitKey("b:0:drinks")).toBe(false);
    expect(isUnitKey("x")).toBe(false);
  });

  it("the ledger steps: paid adds pending cups only; reversal undoes held and counted", () => {
    expect(cupsOnPaid({ status: "pending", cups: 3 })).toBe(3);
    expect(cupsOnPaid({ status: "held", cups: -4 })).toBe(0);
    expect(cupsToReverse({ status: "held", cups: -4 })).toBe(4);
    expect(cupsToReverse({ status: "counted", cups: 2 })).toBe(-2);
    expect(cupsToReverse({ status: "pending", cups: 2 })).toBe(0);
    expect(cupsToReverse({ status: "reversed", cups: 2 })).toBe(0);
  });

  it("the order document's free cups", () => {
    expect(readOrderCoffee({})).toEqual({});
    const got = readOrderCoffee({ coffeeDiscount: 10, coffeeGift: { items: [{ productId: "espresso", productName: "אספרסו", value: 10 }, { productId: "espresso", productName: "אספרסו", value: 10 }] } });
    expect(got.coffeeDiscount).toBe(10);
    expect(got.coffeeGift?.cups).toBe(2);
    expect(coffeeGiftNames(got.coffeeGift)).toBe("אספרסו");
  });
});

// ── Pricing (server) ───────────────────────────────────────────────────
describe("the free cup in the order's price", () => {
  const items = [
    { productId: "latte", quantity: 1, modifiers: OAT },
    { productId: "espresso", quantity: 1 },
    { productId: "crepe", quantity: 1 },
  ];

  it("full card: the cheapest hot drink is free; not a member / feature off: nothing", () => {
    const built = build(request({ items }), { cups: 5 });
    if (!built.ok) throw new Error(JSON.stringify(built));
    expect(built.order).toMatchObject({ subtotal: 67, coffeeDiscount: 10, total: 57 });
    expect(built.order.coffeeGift).toEqual({ cups: 1, items: [{ productId: "espresso", productName: "אספרסו", value: 10 }] });
    expect(built.coffee?.plan).toMatchObject({ hotUnits: 2, free: 1, cupsAfter: 1 });
    expect(built.coffee?.priced.giftKeys).toEqual(["i:1"]);
    const plain = build(request({ items }));
    expect(plain.ok && plain.order).toMatchObject({ subtotal: 67, total: 67 });
    expect(plain.ok && plain.order.coffeeDiscount).toBeUndefined();
    // Not enough cups: counted, nothing free.
    const some = build(request({ items }), { cups: 1 });
    expect(some.ok && some.order.coffeeDiscount).toBeUndefined();
    expect(some.ok && some.coffee?.plan).toMatchObject({ free: 0, net: 2, cupsAfter: 3 });
  });

  it("the customer chooses the latte: its add-on is free too", () => {
    const built = build(request({ items, coffeeGift: ["i:0"] }), { cups: 5 });
    expect(built.ok && built.order).toMatchObject({ coffeeDiscount: 19, total: 48 });
  });

  it("a key that is not a hot drink falls back to the cheapest", () => {
    const built = build(request({ items, coffeeGift: ["i:2"] }), { cups: 5 });
    expect(built.ok && built.order).toMatchObject({ coffeeDiscount: 10 });
  });

  it("before the coupon: the coupon is on what is left, its minimum on the products after the free cup", () => {
    const pct = { type: "percent" as const, value: 10, minOrder: 0 };
    const built = build(request({ items, couponCode: "SAVE10" }), { cups: 5, coupon: pct });
    expect(built.ok && built.order).toMatchObject({ subtotal: 67, coffeeDiscount: 10, discount: 5.7, total: 51.3 });
    const min = build(request({ items, couponCode: "SAVE10" }), { cups: 5, coupon: { ...pct, minOrder: 60 } });
    expect(min).toEqual({ ok: false, error: { code: "COUPON_INVALID", reason: "min_order", minOrder: 60 } });
  });

  it("only free cups: ₪0, paid on the spot (never a card charge of ₪0)", () => {
    const built = build(request({ items: [{ productId: "espresso", quantity: 1 }] }), { cups: 5 });
    expect(built.ok && built.order).toMatchObject({ total: 0, coffeeDiscount: 10, paymentCollection: "counter", paymentMethod: "cash" });
    // Without a free cup the old minimum (0.01) and the card stay.
    const paid = build(request({ items: [{ productId: "espresso", quantity: 1 }] }), { cups: 0 });
    expect(paid.ok && paid.order).toMatchObject({ total: 10, paymentCollection: "online" });
  });

  it("hot drinks inside a bundle count, each pick its own unit", () => {
    const built = build(request({ bundles: [{ bundleId: "Duo00001", quantity: 1, picks: DUO_PICKS }] }), { cups: 5, bundles: [DUO] });
    if (!built.ok) throw new Error(JSON.stringify(built));
    expect(built.coffee?.priced.hotUnits).toBe(2);
    const espresso = built.order.items.find((i) => i.productId === "espresso")!;
    expect(built.coffee?.priced.giftKeys).toEqual(["b:0:0"]);
    expect(built.order.coffeeDiscount).toBe(espresso.price);
    expect(built.order.coffeeGift?.items).toEqual([{ productId: "espresso", productName: "אספרסו", value: espresso.price }]);
    // The latte in the same part chosen instead.
    const latte = build(request({ bundles: [{ bundleId: "Duo00001", quantity: 1, picks: DUO_PICKS }], coffeeGift: ["b:0:1"] }), { cups: 5, bundles: [DUO] });
    const latteItem = latte.ok ? latte.order.items.find((i) => i.productId === "latte")! : null;
    expect(latte.ok && latte.order.coffeeDiscount).toBe(latteItem?.price);
  });

  it("the card charge prices the same amount from the frozen free cups", () => {
    const pct = { type: "percent" as const, value: 10, minOrder: 0 };
    const built = build(request({ items, couponCode: "SAVE10", coffeeGift: ["i:0"] }), { cups: 5, coupon: pct });
    if (!built.ok) throw new Error("not built");
    const priced = priceOrderLines(
      { items: items.map((i) => ({ ...i, modifiers: i.modifiers ?? [] })), bundles: [] },
      { products: products(), modifierConfigs: MODIFIERS, bundles: new Map(), now: NOON, locale: "he", coffee: { categoryIds: HOT, free: 1, prefer: built.coffee!.priced.giftKeys } }
    );
    if (!priced.ok) throw new Error("not priced");
    const charge = chargeFromCatalogSum(priced.value.subtotal, { couponCode: "SAVE10", delivery: 0 }, undefined, { rate: 0.1 }, 0, priced.value.couponBase, priced.value.coffee!.discount);
    expect(charge).toEqual({ amount: built.order.total, discount: built.order.discount, subtotal: built.order.subtotal, pointsDiscount: 0, coffeeDiscount: 19 });
  });
});

// ── The order route (handler) ───────────────────────────────────────────
describe("POST /api/orders/create with the coffee card", () => {
  function deps(member: { id: string; status: string; coffeeCups: number } | null, patch: Partial<CreateOrderDeps> = {}) {
    const saved: Array<{ draft: unknown; coffee: unknown }> = [];
    const d: CreateOrderDeps = {
      now: () => NOON,
      loadProducts: async (ids) => new Map(ids.map((id) => [id, CATALOG[id]])),
      loadModifierConfigs: async () => MODIFIERS,
      loadContext: async () => ({ fulfillment: DEFAULT_FULFILLMENT, openingHours: DEFAULT_OPENING_HOURS }),
      rateLimit: async () => true,
      findClubMember: async () => member,
      loadCoffeeContext: async () => ({ size: 5, categoryIds: HOT }),
      saveOrder: async (draft, coffee) => {
        saved.push({ draft, coffee });
        return "order-1";
      },
      ...patch,
    };
    return { d, saved };
  }
  const body = (extra: Record<string, unknown> = {}) => ({
    items: [{ productId: "espresso", quantity: 1 }, { productId: "crepe", quantity: 1 }],
    customer: { name: "דנה", phone: "0501234567" },
    locale: "he",
    payment: "online",
    fulfillment: { type: "pickup" },
    ...extra,
  });

  it("a member with a full card: the free cup and the card part go to the save", async () => {
    const { d, saved } = deps({ id: "m1", status: "active", coffeeCups: 5 });
    const res = await handleCreateOrder(body(), "1.2.3.4", d);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, total: 38, payment: "online" });
    expect(saved[0]!.coffee).toMatchObject({ memberId: "m1", plan: { free: 1, net: -5 }, categoryIds: HOT });
  });

  it("₪0 order: the answer says pay on the spot", async () => {
    const { d } = deps({ id: "m1", status: "active", coffeeCups: 5 });
    const res = await handleCreateOrder(body({ items: [{ productId: "espresso", quantity: 1 }] }), "1.2.3.4", d);
    expect(res.body).toMatchObject({ ok: true, total: 0, payment: "counter" });
  });

  it("no member, a suspended member or the feature off: no coffee part", async () => {
    for (const [member, ctx] of [
      [null, { size: 5, categoryIds: HOT }],
      [{ id: "m1", status: "suspended", coffeeCups: 5 }, { size: 5, categoryIds: HOT }],
      [{ id: "m1", status: "active", coffeeCups: 5 }, null],
    ] as const) {
      const { d, saved } = deps(member ? { ...member } : null, { loadCoffeeContext: async () => (ctx ? { ...ctx, categoryIds: [...ctx.categoryIds] } : null) });
      const res = await handleCreateOrder(body(), "1.2.3.4", d);
      expect(res.body).toMatchObject({ ok: true, total: 48 });
      expect(saved[0]!.coffee).toBeUndefined();
    }
  });

  it("cups used meanwhile by another order: 409 COFFEE_CHANGED, nothing saved", async () => {
    const { d } = deps({ id: "m1", status: "active", coffeeCups: 5 }, {
      saveOrder: async () => {
        throw new CoffeeUnavailableError("changed");
      },
    });
    expect(await handleCreateOrder(body(), "1.2.3.4", d)).toEqual({ status: 409, body: { ok: false, code: "COFFEE_CHANGED" } });
  });
});

// ── The ledger (server, strict in-memory Firestore) ─────────────────────
describe("the card in the order's transaction", () => {
  const fake = createFakeFirestore();
  const db = fake.db as never;
  const cupsOf = () => fake.get("loyaltyMembers", "m1")!.coffeeCups;
  const entry = (orderId: string) => fake.get("loyaltyCoffeeLedger", `coffee:${orderId}`)!;

  beforeEach(() => {
    fake.reset();
    fake.put("loyaltyMembers", "m1", { id: "m1", status: "active", coffeeCups: 5, coffeeRewardsRedeemed: 2 });
  });

  async function place(cups: number, hotUnits: number) {
    const built = build(request({ items: [{ productId: "espresso", quantity: hotUnits }, { productId: "crepe", quantity: 1 }] }), { cups });
    if (!built.ok || !built.coffee) throw new Error("not built");
    const part = coffeeOrderTxPart(db, { memberId: "m1", orderNumber: built.order.orderNumber, plan: built.coffee.plan, priced: built.coffee.priced, categoryIds: built.coffee.categoryIds, channel: "web", now: NOON });
    return saveOrderWithParts(db, built.order as never, [part]);
  }

  it("free cup: the cups come off with the order (held); paid → counted once; the charge reads the entry", async () => {
    const orderId = await place(5, 1);
    expect(cupsOf()).toBe(0);
    expect(entry(orderId)).toMatchObject({ status: "held", cups: -5, free: 1, giftKeys: ["i:0"], giftValueMinor: 1000, channel: "web" });
    expect(await coffeeForCharge(db, orderId)).toEqual({ free: 1, prefer: ["i:0"], categoryIds: HOT });
    expect(await countCoffeeForPaidOrder(db, orderId, NOON)).toEqual({ cups: 0 });
    expect(fake.get("loyaltyMembers", "m1")).toMatchObject({ coffeeCups: 0, coffeeRewardsRedeemed: 3, coffeeLastOrderAt: NOON.toISOString() });
    expect(await countCoffeeForPaidOrder(db, orderId, NOON)).toBeNull();
    expect(fake.get("loyaltyMembers", "m1")!.coffeeRewardsRedeemed).toBe(3);
    // Cancelled after it was paid: the cups and the free cup come back.
    expect(await reverseCoffeeForOrder(db, orderId, "cancelled", NOON)).toBe(5);
    expect(fake.get("loyaltyMembers", "m1")).toMatchObject({ coffeeCups: 5, coffeeRewardsRedeemed: 2 });
    expect(await reverseCoffeeForOrder(db, orderId, "cancelled", NOON)).toBe(0);
    expect(await coffeeForCharge(db, orderId)).toBeNull();
  });

  it("no free cup: nothing changes until it is paid (pending → counted)", async () => {
    fake.put("loyaltyMembers", "m1", { id: "m1", status: "active", coffeeCups: 1 });
    const orderId = await place(1, 3);
    expect(cupsOf()).toBe(1);
    expect(entry(orderId)).toMatchObject({ status: "pending", cups: 3 });
    expect(await coffeeForCharge(db, orderId)).toBeNull();
    await countCoffeeForPaidOrder(db, orderId, NOON);
    expect(cupsOf()).toBe(4);
    expect(entry(orderId)).toMatchObject({ status: "counted", cupsAfter: 4 });
  });

  it("the cups were used meanwhile: the order is refused and nothing is saved", async () => {
    const built = build(request({ items: [{ productId: "espresso", quantity: 1 }] }), { cups: 5 });
    if (!built.ok || !built.coffee) throw new Error("not built");
    fake.put("loyaltyMembers", "m1", { id: "m1", status: "active", coffeeCups: 2 });
    const part = coffeeOrderTxPart(db, { memberId: "m1", orderNumber: "x", plan: built.coffee.plan, priced: built.coffee.priced, categoryIds: HOT, channel: "web", now: NOON });
    await expect(saveOrderWithParts(db, built.order as never, [part])).rejects.toBeInstanceOf(CoffeeUnavailableError);
    expect(fake.col("orders").size).toBe(0);
    expect(fake.col("loyaltyCoffeeLedger").size).toBe(0);
    expect(cupsOf()).toBe(2);
  });

  it("a pending order cancelled: nothing to undo; a counted one never goes below 0", async () => {
    fake.put("loyaltyMembers", "m1", { id: "m1", status: "active", coffeeCups: 0 });
    const a = await place(0, 3);
    expect(await reverseCoffeeForOrder(db, a, "cancelled", NOON)).toBe(0);
    expect(cupsOf()).toBe(0);
    const b = await place(0, 3);
    await countCoffeeForPaidOrder(db, b, NOON);
    expect(cupsOf()).toBe(3);
    fake.put("loyaltyMembers", "m1", { id: "m1", status: "active", coffeeCups: 1 }); // a cup redeemed at the counter meanwhile
    expect(await reverseCoffeeForOrder(db, b, "cancelled", NOON)).toBe(-1);
    expect(cupsOf()).toBe(0);
    expect(entry(b)).toMatchObject({ status: "reversed", reversedReason: "cancelled", reversedCups: -1 });
  });

  it("card payment failed, then paid after all: every hot drink is a paid cup, no free cup", async () => {
    const orderId = await place(5, 1);
    expect(await reverseCoffeeForOrder(db, orderId, "payment_failed", NOON)).toBe(5);
    expect(cupsOf()).toBe(5);
    expect(await coffeeForCharge(db, orderId)).toBeNull();
    expect(await countCoffeeForPaidOrder(db, orderId, NOON)).toEqual({ cups: 1 });
    expect(cupsOf()).toBe(6);
    expect(entry(orderId)).toMatchObject({ status: "counted", free: 0, cups: 1, giftKeys: [] });
    expect(fake.get("loyaltyMembers", "m1")!.coffeeRewardsRedeemed).toBe(2);
  });

  it("settings: on only with the coffee card and 'from orders'; the category and its subcategories", async () => {
    fake.put("categories", "hot-coffee", { parentId: "hot-drinks" });
    fake.put("categories", "food", { parentId: null });
    const s = { coffeeCardEnabled: true, coffeeAutoEnabled: true, coffeeCupsForGift: 5, coffeeCategoryId: "hot-drinks" };
    expect(await readCoffeeOrderContext(db, s)).toEqual({ size: 5, categoryIds: ["hot-drinks", "hot-coffee"] });
    expect(await readCoffeeOrderContext(db, { ...s, coffeeAutoEnabled: false })).toBeNull();
    expect(await readCoffeeOrderContext(db, { ...s, coffeeCardEnabled: false })).toBeNull();
  });
});

// ── Counter: no double counting ─────────────────────────────────────────
describe("cups by hand at the counter", () => {
  const fake = createFakeFirestore();
  const db = fake.db as never;
  const NOA = { uid: "u-noa", name: "נועה", role: "Employee" };
  let seq = 0;
  const rid = () => `req-${String(++seq).padStart(8, "0")}`;

  beforeEach(() => {
    fake.reset();
    fake.put("loyaltySettings", "app", { coffeeCardEnabled: true });
  });

  it("more than 5 at once asks first; up to 30 with a confirm", async () => {
    fake.put("loyaltyMembers", "m1", { id: "m1", status: "active", coffeeCups: 0 });
    expect(await addCoffeeCups(db, { memberId: "m1", count: 7, requestId: rid(), actor: NOA, now: NOON })).toEqual({ ok: false, reason: "many" });
    expect(await addCoffeeCups(db, { memberId: "m1", count: 7, requestId: rid(), confirm: true, actor: NOA, now: NOON })).toEqual({ ok: true });
    expect(fake.get("loyaltyMembers", "m1")!.coffeeCups).toBe(7);
    expect((await addCoffeeCups(db, { memberId: "m1", count: 31, requestId: rid(), confirm: true, actor: NOA, now: NOON })).ok).toBe(false);
  });

  it("an order counted in the last 30 minutes: 'already counted', asks first", async () => {
    fake.put("loyaltyMembers", "m1", { id: "m1", status: "active", coffeeCups: 2, coffeeLastOrderAt: new Date(NOON.getTime() - 10 * 60_000).toISOString() });
    expect(await addCoffeeCups(db, { memberId: "m1", count: 1, requestId: rid(), actor: NOA, now: NOON })).toEqual({ ok: false, reason: "recent_order", minutesAgo: 10 });
    expect(fake.get("loyaltyMembers", "m1")!.coffeeCups).toBe(2);
    expect((await addCoffeeCups(db, { memberId: "m1", count: 1, requestId: rid(), confirm: true, actor: NOA, now: NOON })).ok).toBe(true);
    // 40 minutes later: no question.
    fake.put("loyaltyMembers", "m2", { id: "m2", status: "active", coffeeCups: 0, coffeeLastOrderAt: new Date(NOON.getTime() - 40 * 60_000).toISOString() });
    expect(await addCoffeeCups(db, { memberId: "m2", count: 1, requestId: rid(), actor: NOA, now: NOON })).toEqual({ ok: true });
  });
});

// ── Staff screen (waiter / counter) ─────────────────────────────────────
describe("staff new order with a scanned member", () => {
  const DINE_IN = normalizeFulfillmentSettings({ ...DEFAULT_FULFILLMENT, dineIn: { enabled: true, tables: [{ id: "inside-4", area: "inside", number: 4 }] } });
  const TUESDAY_NOON = localToDate({ year: 2026, month: 11, day: 24 }, 12 * 60);
  function deps(member: { id: string; status: string; coffeeCups: number } | null) {
    const saved: Array<{ draft: Record<string, unknown>; coffee: unknown }> = [];
    const d: WaiterOrderDeps = {
      now: () => TUESDAY_NOON,
      rateLimit: async () => true,
      loadProducts: async (ids) => new Map(ids.map((id) => [id, CATALOG[id]])),
      loadContext: async () => ({ fulfillment: DINE_IN, openingHours: DEFAULT_OPENING_HOURS }),
      loadModifierConfigs: async () => MODIFIERS,
      saveOrder: async (draft, coffee) => {
        saved.push({ draft: draft as never, coffee });
        return "NewOrder00001";
      },
      afterSave: async () => {},
      findMember: async () => member,
      loadCoffeeContext: async () => ({ size: 5, categoryIds: HOT }),
    };
    return { d, saved };
  }
  const body = (extra: Record<string, unknown> = {}) => ({
    tableId: "inside-4",
    customerName: "דנה",
    locale: "he",
    items: [{ productId: "latte", quantity: 1 }, { productId: "espresso", quantity: 1 }],
    ...extra,
  });

  it("the member's order gets the free cup they chose and the member on the order", async () => {
    const { d, saved } = deps({ id: "m1", status: "active", coffeeCups: 5 });
    const res = await handleWaiterOrder(body({ memberId: "m1", coffeeGift: ["i:0"] }), "רנא", d);
    expect(res).toMatchObject({ status: 200, body: { ok: true, total: 10 } });
    expect(saved[0]!.draft).toMatchObject({ coffeeDiscount: 16, loyalty: { memberId: "m1" } });
    expect(saved[0]!.coffee).toMatchObject({ memberId: "m1", plan: { free: 1 } });
  });

  it("a member not found or not active: refused, nothing saved", async () => {
    for (const m of [null, { id: "m1", status: "suspended", coffeeCups: 5 }]) {
      const { d, saved } = deps(m);
      expect(await handleWaiterOrder(body({ memberId: "m1" }), "רנא", d)).toEqual({ status: 409, body: { ok: false, code: "MEMBER_NOT_FOUND" } });
      expect(saved).toHaveLength(0);
    }
  });

  it("no member: an order as before", async () => {
    const { d, saved } = deps(null);
    expect(await handleWaiterOrder(body(), "רנא", d)).toMatchObject({ status: 200, body: { total: 26 } });
    expect(saved[0]!.coffee).toBeUndefined();
  });
});

// ── Checkout (client) ───────────────────────────────────────────────────
describe("checkout", () => {
  it("the cart's free cup matches the server's", () => {
    const lines = [
      { key: "i:0", value: 19, quantity: 1, product: CATALOG.latte },
      { key: "i:1", value: 10, quantity: 1, product: CATALOG.espresso },
    ];
    const got = cartCoffee(lines as never, { cups: 5, size: 5 }, []);
    expect(got).toMatchObject({ giftKeys: ["i:1"], discount: 10, plan: { free: 1, cupsAfter: 1 } });
    expect(cartCoffee(lines as never, { cups: 5, size: 5 }, ["i:0"])).toMatchObject({ giftKeys: ["i:0"], discount: 19 });
    expect(chooseGift([], "i:0", 1)).toEqual(["i:0"]);
  });

  it("the fingerprint changes with the chosen cup only when there is one", () => {
    const base = { items: [], couponCode: "", orderType: "pickup", zoneId: "", address: "", pickupTime: "", payment: "online" };
    expect(checkoutFingerprint({ ...base, coffeeGift: [] })).toBe(checkoutFingerprint(base));
    expect(checkoutFingerprint({ ...base, coffeeGift: ["i:0"] })).not.toBe(checkoutFingerprint(base));
  });

  it("settings: off by default, the category checked", () => {
    expect(parseLoyaltySettings({})).toMatchObject({ coffeeAutoEnabled: false, coffeeCategoryId: "hot-drinks" });
    expect(parseLoyaltySettings({ coffeeAutoEnabled: true, coffeeCategoryId: "drinks-hot" })).toMatchObject({ coffeeAutoEnabled: true, coffeeCategoryId: "drinks-hot" });
    expect(readCoffeeCategoryId("bad id/../x")).toBe("hot-drinks");
  });

  it("wired: checkout sends the chosen cup, the staff screen the member; the paid hook and the cancel", () => {
    expect(read("src/app/checkout/page.tsx")).toMatch(/coffeeGift/);
    expect(read("src/app/checkout/page.tsx")).toMatch(/COFFEE_CHANGED/);
    expect(read("src/features/staff/waiter-new-order.tsx")).toMatch(/memberId/);
    expect(read("src/lib/loyalty/order-hook.ts")).toMatch(/countCoffeeForPaidOrder/);
    expect(read("src/lib/email/notifications/order-cancelled.ts")).toContain("await releaseCancelledOrderBenefits(");
    expect(read("src/lib/loyalty/admin/cancelled-order.ts")).toMatch(/reverseCoffeeForOrder\(.*"cancelled"/);
    expect(read("src/lib/payments/hyp/process.ts")).toMatch(/reverseCoffeeForOrder\(.*"payment_failed"/);
  });
});

// ── Texts ───────────────────────────────────────────────────────────────
describe("every new text in he / ar / en", () => {
  const ui = [
    "coffeeOrder.title", "coffeeOrder.freeOne", "coffeeOrder.freeMany", "coffeeOrder.chooseOne", "coffeeOrder.chooseMany",
    "coffeeOrder.addsOne", "coffeeOrder.addsMany", "coffeeOrder.after", "coffeeOrder.nextFree", "coffeeOrder.whenPaid",
    "coffeeOrder.line", "coffeeOrder.changed", "coffeeOrder.nothingToPay", "coffeeOrder.member", "coffeeOrder.scanCard",
    "coffeeOrder.removeMember", "coffeeOrder.memberGone", "coffeeOrder.me.hint", "coffeeOrder.me.giftReady",
  ];
  const admin = [
    "admin.club.coffee.auto", "admin.club.coffee.autoHint", "admin.club.coffee.category", "admin.club.coffee.categoryHint",
    "admin.club.coffee.categoryMissing", "coffeeOrder.scan.many", "coffeeOrder.scan.recentOrder", "coffeeOrder.scan.fromOrders",
    "coffeeOrder.scan.status.counted", "coffeeOrder.scan.status.pending", "coffeeOrder.scan.status.held", "coffeeOrder.scan.status.reversed",
  ];
  it.each(["he", "ar", "en"] as const)("%s", (locale) => {
    const u = (uiTranslationsSeed as Record<string, Record<string, string>>)[locale]!;
    const a = (adminTranslations as Record<string, Record<string, string>>)[locale]!;
    for (const key of ui) expect(u[key]?.trim(), `${locale} ${key}`).toBeTruthy();
    for (const key of admin) expect(a[key]?.trim(), `${locale} ${key}`).toBeTruthy();
  });
});
