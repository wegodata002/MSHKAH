// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { Bundle } from "@/lib/bundles/bundle";
import { bundleHintFor, findBundleHint, unitsToTake, type HintCartLine, type HintProduct } from "@/lib/bundles/cart-hint";
import { bundleSalesReport, presetRange, reportRange, type ReportOrder } from "@/lib/bundles/report";
import { cartReducer } from "@/features/cart/cart-context";
import type { CartItem, Product } from "@/types";

/**
 * feat/bundle-extras: the cart's bundle hint ("Add X and get the bundle for ₪…"), moving the cart's
 * products into the bundle, and the bundle sales report (Admin only, read only).
 */

const bundle = (over: Partial<Bundle> = {}): Bundle => ({
  id: "morning",
  name: { he: "בוקר", ar: "صباح", en: "Morning" },
  description: { he: "", ar: "", en: "" },
  price: 30,
  startsAt: "2026-01-01T00:00:00.000Z",
  endsAt: "2027-01-01T00:00:00.000Z",
  slots: [
    { id: "s1", kind: "choice", productIds: ["latte", "cappuccino"], choose: 1 },
    { id: "s2", kind: "fixed", productId: "croissant", quantity: 1 },
  ],
  freeDelivery: false,
  freeDeliveryMin: 0,
  couponsAllowed: false,
  ...over,
});

const catalog = (list: Array<Partial<HintProduct> & { id: string }>) =>
  new Map(list.map((p) => [p.id, { categoryId: "x", priceNow: 10, orderable: true, ...p } as HintProduct]));

const MENU = catalog([
  { id: "latte", categoryId: "coffee", priceNow: 18 },
  { id: "cappuccino", categoryId: "coffee", priceNow: 20 },
  { id: "croissant", categoryId: "pastry", priceNow: 16 },
  { id: "muffin", categoryId: "pastry", priceNow: 14 },
  { id: "water", categoryId: "drinks", priceNow: 6 },
]);

const line = (lineId: string, productId: string, quantity = 1, over: Partial<HintCartLine> = {}): HintCartLine => ({ lineId, productId, quantity, selections: [], ...over });

describe("cart hint: which bundle, what is missing, the saving", () => {
  it("a latte in the cart: add a croissant, bundle ₪30, save ₪4 (18 + 16 − 30), exact", () => {
    const hint = bundleHintFor(bundle(), [line("l1", "latte")], MENU)!;
    expect(hint.missingUnits).toBe(1);
    expect(hint.missing.map((m) => [m.slot.id, m.count, m.optionIds])).toEqual([["s2", 1, ["croissant"]]]);
    expect(hint).toMatchObject({ price: 30, separately: 34, save: 4, exactSave: true });
    expect(hint.matched).toEqual([{ slotId: "s1", lineId: "l1", productId: "latte", selections: [] }]);
  });

  it("a croissant in the cart: the coffee is to choose (latte or cappuccino) → the cheapest counts, 'at least'", () => {
    const hint = bundleHintFor(bundle(), [line("l1", "croissant")], MENU)!;
    expect(hint).toMatchObject({ separately: 34, save: 4, exactSave: false });
    expect(hint.missing[0]!.optionIds).toEqual(["latte", "cappuccino"]);
  });

  it("everything already in the cart separately: missing 0 (switch to the bundle)", () => {
    const hint = bundleHintFor(bundle(), [line("l1", "cappuccino"), line("l2", "croissant")], MENU)!;
    expect(hint).toMatchObject({ missingUnits: 0, separately: 36, save: 6, exactSave: true });
  });

  it("no hint: nothing fits, no saving, more than 2 missing, the missing part can't be ordered, a product off the menu", () => {
    expect(bundleHintFor(bundle(), [line("l1", "water")], MENU)).toBeNull();
    expect(bundleHintFor(bundle({ price: 40 }), [line("l1", "latte")], MENU)).toBeNull();
    const big = bundle({ slots: [{ id: "a", kind: "fixed", productId: "latte", quantity: 1 }, { id: "b", kind: "fixed", productId: "croissant", quantity: 3 }] });
    expect(bundleHintFor(big, [line("l1", "latte")], MENU)).toBeNull();
    const noCroissant = new Map(MENU);
    noCroissant.set("croissant", { ...MENU.get("croissant")!, orderable: false });
    expect(bundleHintFor(bundle(), [line("l1", "latte")], noCroissant)).toBeNull();
    const latteOff = new Map(MENU);
    latteOff.set("latte", { ...MENU.get("latte")!, orderable: false });
    expect(bundleHintFor(bundle(), [line("l1", "latte")], latteOff)).toBeNull();
  });

  it("a category part takes a product of that category; a fixed part takes its product first", () => {
    const b = bundle({ price: 25, slots: [{ id: "p", kind: "category", categoryId: "pastry", choose: 2 }, { id: "c", kind: "fixed", productId: "croissant", quantity: 1 }] });
    // 2 croissants: the fixed part takes one, the category part the other; one pastry missing (muffin ₪14 cheapest).
    const hint = bundleHintFor(b, [line("l1", "croissant", 2)], MENU)!;
    expect(hint.matched.map((m) => m.slotId).sort()).toEqual(["c", "p"]);
    expect(hint.missing.map((m) => [m.slot.id, m.count, m.optionIds[0]])).toEqual([["p", 1, "muffin"]]);
    expect(hint).toMatchObject({ separately: 46, save: 21, exactSave: false });
  });

  it("several bundles: the biggest saving wins; a bundle closed with ✕ is skipped", () => {
    const a = bundle({ id: "a", price: 30 });
    const b = bundle({ id: "b", price: 28 });
    expect(findBundleHint([a, b], [line("l1", "latte")], MENU)?.bundle.id).toBe("b");
    expect(findBundleHint([a, b], [line("l1", "latte")], MENU, new Set(["b"]))?.bundle.id).toBe("a");
    expect(findBundleHint([a, b], [line("l1", "latte")], MENU, new Set(["a", "b"]))).toBeNull();
  });

  it("the cart line's add-ons and note go with the product into the bundle", () => {
    const sel = [{ groupId: "milk", optionId: "oat", quantity: 1, name: "Oat", priceDelta: 2 }] as unknown as HintCartLine["selections"];
    const hint = bundleHintFor(bundle(), [line("l1", "latte", 1, { selections: sel, notes: "hot" })], MENU)!;
    expect(hint.matched[0]).toMatchObject({ lineId: "l1", selections: sel, notes: "hot" });
  });
});

const product = (id: string): Product => ({ id, name_he: id, name_ar: id, name_en: id, categoryId: "coffee", price: 18 }) as unknown as Product;
const item = (lineId: string, id: string, quantity: number): CartItem => ({ lineId, product: product(id), quantity, selections: [], unitPrice: 18 });
const empty = { items: [] as CartItem[], bundles: [], isOpen: true, couponCode: "", couponDiscount: 0 };
const bundleLine = (quantity = 1) => ({
  bundleId: "morning",
  quantity,
  picks: [
    { slotId: "s1", product: product("latte"), selections: [] },
    { slotId: "s2", product: product("croissant"), selections: [] },
  ],
});

describe("moving the cart's products into the bundle (one step, no double charge)", () => {
  it("unitsToTake: one unit per pick from the cart, × bundles, never more than the line has", () => {
    const lines = [{ lineId: "l1", quantity: 3 }, { lineId: "l2", quantity: 1 }];
    expect([...unitsToTake(["l1", ""], 1, lines)]).toEqual([["l1", 1]]);
    expect([...unitsToTake(["l1", "l2"], 2, lines)]).toEqual([["l1", 2], ["l2", 1]]);
    expect([...unitsToTake(["gone"], 1, lines)]).toEqual([]);
  });

  it("a latte ×1 → the line leaves, the bundle comes in", () => {
    const next = cartReducer({ ...empty, items: [item("l1", "latte", 1), item("l2", "water", 1)] }, { type: "SWAP_TO_BUNDLE", line: bundleLine(), sources: ["l1", ""] });
    expect(next.items.map((i) => [i.lineId, i.quantity])).toEqual([["l2", 1]]);
    expect(next.bundles).toHaveLength(1);
    expect(next.bundles[0]).toMatchObject({ bundleId: "morning", quantity: 1 });
  });

  it("a latte ×3 → 2 left; 2 bundles from a line of 3 → 1 left", () => {
    const one = cartReducer({ ...empty, items: [item("l1", "latte", 3)] }, { type: "SWAP_TO_BUNDLE", line: bundleLine(), sources: ["l1"] });
    expect(one.items[0]!.quantity).toBe(2);
    const two = cartReducer({ ...empty, items: [item("l1", "latte", 3)] }, { type: "SWAP_TO_BUNDLE", line: bundleLine(2), sources: ["l1"] });
    expect(two.items[0]!.quantity).toBe(1);
    expect(two.bundles[0]!.quantity).toBe(2);
  });

  it("the customer chose another product in the window instead: nothing leaves the cart", () => {
    const next = cartReducer({ ...empty, items: [item("l1", "latte", 1)] }, { type: "SWAP_TO_BUNDLE", line: bundleLine(), sources: ["", ""] });
    expect(next.items).toHaveLength(1);
    expect(next.bundles).toHaveLength(1);
  });
});

type Item = NonNullable<ReportOrder["items"]>[number];
const bItem = (lineId: string, bundleId: string, quantity: number, over: Partial<Item> = {}): Item => ({
  quantity,
  price: 15,
  basePrice: 15,
  bundle: { lineId, bundleId, name: `${bundleId}-saved`, price: 30, regularPrice: 36 },
  ...over,
});

describe("bundle sales report", () => {
  it("counts each bundle once per order (its products share a line), × its quantity; add-ons and savings", () => {
    const orders: ReportOrder[] = [
      { status: "delivered", paymentStatus: "pending", items: [bItem("b1", "morning", 2, { price: 17 }), bItem("b1", "morning", 2), { quantity: 1, price: 6, basePrice: 6 }] },
      { status: "new", paymentStatus: "paid", items: [bItem("b1", "morning", 1), bItem("b1", "morning", 1), bItem("b2", "evening", 1)] },
    ];
    const r = bundleSalesReport(orders);
    expect(r.rows.map((x) => [x.bundleId, x.sold, x.orders, x.revenue, x.addons, x.saved])).toEqual([
      ["morning", 3, 2, 90, 4, 18],
      ["evening", 1, 1, 30, 0, 6],
    ]);
    // Total orders = orders with a bundle (the second has two bundles: still one order).
    expect(r.totals).toEqual({ sold: 4, orders: 2, revenue: 120, addons: 4, saved: 24 });
    expect(r.ordersCounted).toBe(2);
  });

  it("not counted: cancelled, test, failed / refunded payment, unpaid and not delivered", () => {
    const one = [bItem("b1", "morning", 1)];
    const r = bundleSalesReport([
      { status: "cancelled", paymentStatus: "paid", items: one },
      { status: "delivered", paymentStatus: "paid", isTestOrder: true, items: one },
      { status: "delivered", paymentStatus: "refunded", items: one },
      { status: "delivered", paymentStatus: "failed", items: one },
      { status: "preparing", paymentStatus: "pending", items: one },
    ]);
    expect(r.rows).toEqual([]);
    expect(r.ordersCounted).toBe(0);
  });

  it("a deleted bundle keeps the name saved on the order; broken lines are skipped", () => {
    const r = bundleSalesReport([
      { status: "delivered", items: [bItem("b1", "gone", 1), { quantity: 1, bundle: { lineId: "", bundleId: "x" } }, { quantity: 0, bundle: { lineId: "b9", bundleId: "y" } }, null as unknown as Item] },
    ]);
    expect(r.rows.map((x) => [x.bundleId, x.savedName])).toEqual([["gone", "gone-saved"]]);
  });

  it("date range: Israel days, both included, up to 92 days", () => {
    // Winter (UTC+2): 2026-12-01 00:00 Israel = 2026-11-30 22:00Z; the 2nd ends 2026-12-02 22:00Z.
    const r = reportRange("2026-12-01", "2026-12-02")!;
    expect(r.start.toISOString()).toBe("2026-11-30T22:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-12-02T22:00:00.000Z");
    expect(r.days).toBe(2);
    // Summer (UTC+3).
    expect(reportRange("2026-07-10", "2026-07-10")!.start.toISOString()).toBe("2026-07-09T21:00:00.000Z");
    expect(reportRange("2026-12-02", "2026-12-01")).toBeNull();
    expect(reportRange("2026-02-31", "2026-03-01")).toBeNull();
    expect(reportRange("2026-1-01", "2026-01-02")).toBeNull();
    expect(reportRange("2026-01-01", "2026-04-02")).not.toBeNull(); // 92 days
    expect(reportRange("2026-01-01", "2026-04-03")).toBeNull(); // 93
  });

  it("presets: today, 7 days, 30 days, this month", () => {
    expect(presetRange("today", "2026-12-02")).toEqual({ from: "2026-12-02", to: "2026-12-02" });
    expect(presetRange("7d", "2026-12-02")).toEqual({ from: "2026-11-26", to: "2026-12-02" });
    expect(presetRange("30d", "2026-03-01")).toEqual({ from: "2026-01-31", to: "2026-03-01" });
    expect(presetRange("month", "2026-12-02")).toEqual({ from: "2026-12-01", to: "2026-12-02" });
  });
});

/* ── The route: Admin only, read only, one range filter on createdAt, only the counted fields. ── */

const queries: Array<{ collection: string; where: Array<[string, string, unknown]>; select: string[] }> = [];
const writes: string[] = [];
let authOk = true;
vi.mock("@/lib/auth/verify-admin", () => ({
  requireAdminOnly: async () => (authOk ? { uid: "admin1" } : new Response("forbidden", { status: 403 })),
}));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => ({
    collection(name: string) {
      const q = { collection: name, where: [] as Array<[string, string, unknown]>, select: [] as string[] };
      const api = {
        where(field: string, op: string, value: unknown) {
          q.where.push([field, op, value]);
          return api;
        },
        select(...fields: string[]) {
          q.select = fields;
          return api;
        },
        async get() {
          queries.push(q);
          const docs = name === "orders" ? [{ data: () => ({ status: "delivered", items: [bItem("b1", "morning", 2)] }) }] : [];
          return { docs };
        },
        doc() {
          return { set: async () => writes.push(name), update: async () => writes.push(name), delete: async () => writes.push(name) };
        },
        add: async () => writes.push(name),
      };
      return api;
    },
  }),
}));

describe("POST /api/admin/bundles { action: 'report' }", () => {
  const call = async (body: unknown) => {
    const { POST } = await import("@/app/api/admin/bundles/route");
    const req = new Request("http://x/api/admin/bundles", { method: "POST", body: JSON.stringify(body) });
    return POST(req as never);
  };

  it("answers the report from the orders in the range; nothing written", async () => {
    queries.length = 0;
    const res = await call({ action: "report", from: "2026-12-01", to: "2026-12-02" });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; report: { rows: Array<{ bundleId: string; sold: number }> } };
    expect(json.ok).toBe(true);
    expect(json.report.rows).toEqual([expect.objectContaining({ bundleId: "morning", sold: 2 })]);
    const q = queries.find((x) => x.collection === "orders")!;
    expect(q.where.map(([f, op]) => [f, op])).toEqual([["createdAt", ">="], ["createdAt", "<"]]);
    expect(q.select.sort()).toEqual(["isTestOrder", "items", "paymentStatus", "status"]);
    expect(writes).toEqual([]);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("a bad range: 400, no read", async () => {
    queries.length = 0;
    const res = await call({ action: "report", from: "2026-01-01", to: "2026-06-01" });
    expect(res.status).toBe(400);
    expect(queries).toEqual([]);
  });

  it("not an Admin: refused before anything is read", async () => {
    authOk = false;
    queries.length = 0;
    const res = await call({ action: "report", from: "2026-12-01", to: "2026-12-02" });
    authOk = true;
    expect(res.status).toBe(403);
    expect(queries).toEqual([]);
  });
});

describe("texts in three languages", () => {
  it("every new key in he / ar / en, not empty", async () => {
    const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
    const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
    const ui = Object.keys(UI_TRANSLATIONS_SEED.he).filter((k) => k.startsWith("bundles.hint.") || k.startsWith("bundles.part.") || ["bundles.details", "bundles.whatsInside", "bundles.orderHint"].includes(k));
    const admin = Object.keys(ADMIN_TRANSLATIONS.he).filter((k) => k.startsWith("admin.bundles.report."));
    expect(ui.length).toBe(15);
    expect(admin.length).toBe(23);
    for (const locale of ["he", "ar", "en"] as const) {
      for (const k of ui) expect(UI_TRANSLATIONS_SEED[locale][k], `${locale} ${k}`).toBeTruthy();
      for (const k of admin) expect(ADMIN_TRANSLATIONS[locale][k], `${locale} ${k}`).toBeTruthy();
    }
    // The placeholders the code fills are in every language.
    for (const locale of ["he", "ar", "en"] as const) {
      expect(UI_TRANSLATIONS_SEED[locale]["bundles.hint.add"]).toMatch(/\{items\}.*|.*\{items\}/);
      expect(UI_TRANSLATIONS_SEED[locale]["bundles.hint.add"]).toContain("{name}");
      expect(UI_TRANSLATIONS_SEED[locale]["bundles.hint.add"]).toContain("{price}");
      expect(ADMIN_TRANSLATIONS[locale]["admin.bundles.report.ordersCounted"]).toContain("{m}");
    }
  });
});

describe("in-store display: dark mode", () => {
  it("no colour flipped twice and no fixed white sheet (the tokens already flip in .dark)", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const dir = resolve("src/features/menu-display");
    const twice = /dark:(?:hover:)?(?:text|bg|border|ring|from|to|via)-(?:warm-white|cream|dark-brown|coffee|beige)\b/;
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".tsx"))) {
      const src = readFileSync(resolve(dir, f), "utf8");
      expect(src, f).not.toMatch(twice);
      expect(src, f).not.toMatch(/#FFFFFF/i);
    }
  });
});
