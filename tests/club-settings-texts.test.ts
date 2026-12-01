// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createFakeFirestore } from "./helpers/fake-firestore";
import { hashEmail } from "@/lib/loyalty/tokens";
import { couponTerms, giftLabel, personalCouponDiscount, readWelcomeGift, welcomeGiftError } from "@/lib/loyalty/gift";
import { coffeeCardView, readCoffeeCupsForGift } from "@/lib/loyalty/coffee";
import { renderClubVerificationCodeEmail, renderClubWelcomeEmail, welcomeGiftLine } from "@/lib/email/loyalty-templates";
import { buildServerOrder, type CatalogProduct, type CreateOrderRequest } from "@/lib/orders/server-order";
import { DEFAULT_FULFILLMENT } from "@/lib/fulfillment/settings";
import { DEFAULT_OPENING_HOURS } from "@/lib/settings/opening-hours";
import { localToDate } from "@/lib/fulfillment/availability";

/** An email amount between the LTR-isolate marks (fix/email-price-direction). */
const iso = (s: string) => `\u2066${s}\u2069`;

/**
 * Club settings and texts: joining is free everywhere; the welcome gift (% or ₪, days, minimum) from
 * the settings, for new members only; coupons for club members in "My benefits"; the coffee card
 * count from the settings (cups already collected kept); texts that follow the settings.
 */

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
vi.mock("@/lib/orders/server-context", () => ({ loadFulfillmentContext: async () => ({ fulfillment: DEFAULT_FULFILLMENT, openingHours: DEFAULT_OPENING_HOURS }) }));

const { ensureWelcomeCoupon, checkCouponForMember } = await import("@/lib/loyalty/admin/coupons");
const coffee = await import("@/lib/loyalty/admin/coffee");
const { listMemberCoupons } = await import("@/lib/coupons/admin/store");
const { createHypPaymentAttempt } = await import("@/lib/payments/hyp/process");

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const NOW = new Date("2026-11-24T10:00:00.000Z");
const NOA = { uid: "u-noa", name: "נועה", role: "Employee" };
const BOSS = { uid: "u-boss", name: "דנה", role: "Manager" };
let seq = 0;
const rid = () => `req-${String(++seq).padStart(8, "0")}`;

function member(id: string, patch: Record<string, unknown> = {}) {
  fake.put("loyaltyMembers", id, {
    id,
    memberNumber: `M-1234-${id.toUpperCase()}`,
    email: `${id}@gmail.com`,
    emailHash: hashEmail(`${id}@gmail.com`),
    status: "active",
    balancePoints: 0,
    joinFeePaidMinor: 0,
    consentTerms: true,
    consentMarketing: false,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...patch,
  });
}

beforeEach(() => {
  fake.reset();
  pages.length = 0;
});

describe("joining is free (site and counter)", () => {
  it("the join-payment flow is gone; /club/activate goes to /club", () => {
    expect(existsSync(resolve(process.cwd(), "src/lib/loyalty/admin/payments.ts"))).toBe(false);
    expect(existsSync(resolve(process.cwd(), "src/app/api/club/enroll/pay/route.ts"))).toBe(false);
    expect(existsSync(resolve(process.cwd(), "src/app/api/club/enroll/complete/route.ts"))).toBe(false);
    expect(read("src/app/club/activate/page.tsx")).toMatch(/redirect\("\/club"\)/);
  });

  it("counter sign-up asks no amount; a join fee can't be set or read", () => {
    const cash = read("src/app/api/admin/club/cash-enroll/route.ts");
    expect(cash).not.toMatch(/joinFee|paidAmount|INSUFFICIENT_PAYMENT/);
    expect(read("src/app/api/admin/club/settings/route.ts")).toMatch(/delete p\.joinFeeMinor/);
    expect(read("src/lib/loyalty/types.ts")).not.toMatch(/joinFeeMinor: number/);
    expect(read("src/app/api/club/me/route.ts")).not.toMatch(/joinFeeMinor/);
  });
});

describe("welcome gift (pure)", () => {
  it("defaults as today: 10%, 30 days, no minimum; bad values fall back", () => {
    expect(readWelcomeGift(undefined)).toEqual({ type: "percent", value: 10, days: 30, minOrder: 0 });
    expect(readWelcomeGift({ welcomeGiftType: "fixed", welcomeGiftValue: 15, welcomeGiftDays: 7, welcomeGiftMinOrder: 50 })).toEqual({ type: "fixed", value: 15, days: 7, minOrder: 50 });
    expect(readWelcomeGift({ welcomeGiftValue: 70 })).toMatchObject({ type: "percent", value: 10 });
  });

  it("limits: % 1–50 (whole), ₪ 1–200, days 1–365, minimum 0–1000", () => {
    expect(welcomeGiftError({ type: "percent", value: 50, days: 365, minOrder: 1000 })).toBeNull();
    expect(welcomeGiftError({ type: "percent", value: 51, days: 30, minOrder: 0 })).toBe("value");
    expect(welcomeGiftError({ type: "percent", value: 12.5, days: 30, minOrder: 0 })).toBe("value");
    expect(welcomeGiftError({ type: "fixed", value: 200, days: 30, minOrder: 0 })).toBeNull();
    expect(welcomeGiftError({ type: "fixed", value: 201, days: 30, minOrder: 0 })).toBe("value");
    expect(welcomeGiftError({ type: "fixed", value: 0.5, days: 30, minOrder: 0 })).toBe("value");
    expect(welcomeGiftError({ type: "percent", value: 10, days: 0, minOrder: 0 })).toBe("days");
    expect(welcomeGiftError({ type: "percent", value: 10, days: 366, minOrder: 0 })).toBe("days");
    expect(welcomeGiftError({ type: "percent", value: 10, days: 30, minOrder: 1001 })).toBe("minOrder");
  });

  it("a code's terms: old codes (percent only) read as % without a minimum", () => {
    expect(couponTerms({ percent: 10 })).toEqual({ type: "percent", value: 10, minOrder: 0 });
    expect(couponTerms({ percent: 0, type: "fixed", value: 15, minOrder: 50 })).toEqual({ type: "fixed", value: 15, minOrder: 50 });
    expect(giftLabel({ type: "percent", value: 10 }, (n) => `₪${n}`)).toBe("10%");
    expect(giftLabel({ type: "fixed", value: 15 }, (n) => `₪${n}`)).toBe("₪15");
  });

  it("₪ gift larger than the order is refused, like store coupons; the minimum is on all the products", () => {
    const fixed = { type: "fixed" as const, value: 15, minOrder: 50 };
    expect(personalCouponDiscount(fixed, { subtotal: 60, base: 60 })).toEqual({ ok: true, discount: 15 });
    expect(personalCouponDiscount(fixed, { subtotal: 40, base: 40 })).toEqual({ ok: false, reason: "min_order", minOrder: 50 });
    expect(personalCouponDiscount({ ...fixed, minOrder: 0 }, { subtotal: 12, base: 12 })).toEqual({ ok: false, reason: "too_large" });
    expect(personalCouponDiscount({ type: "percent", value: 10, minOrder: 0 }, { subtotal: 57, base: 24 })).toEqual({ ok: true, discount: 2.4 });
  });
});

describe("welcome gift from the settings: new members only", () => {
  it("a new code takes the gift as set now; codes already sent keep theirs", async () => {
    member("m1");
    member("m2");
    fake.put("loyaltySettings", "app", { welcomeCouponEnabled: true });
    const first = (await ensureWelcomeCoupon(fake.db as never, "m1", { now: NOW, requireNoPurchase: false }))!;
    expect(first).toMatchObject({ kind: "welcome", percent: 10, type: "percent", value: 10, firstPurchaseOnly: true, expiresAt: "2026-12-24T10:00:00.000Z" });
    // The manager changes the gift to ₪15 from ₪50, 7 days.
    fake.put("loyaltySettings", "app", { welcomeCouponEnabled: true, welcomeGiftType: "fixed", welcomeGiftValue: 15, welcomeGiftDays: 7, welcomeGiftMinOrder: 50 });
    const second = (await ensureWelcomeCoupon(fake.db as never, "m2", { now: NOW, requireNoPurchase: false }))!;
    expect(second).toMatchObject({ percent: 0, type: "fixed", value: 15, minOrder: 50, expiresAt: "2026-12-01T10:00:00.000Z" });
    // m1's code is unchanged.
    expect(couponTerms(fake.get("loyaltyCoupons", first.code)!)).toEqual({ type: "percent", value: 10, minOrder: 0 });
    const check = await checkCouponForMember(fake.db as never, { code: second.code, member: { id: "m2", status: "active" }, now: NOW });
    expect(check).toMatchObject({ ok: true, terms: { type: "fixed", value: 15, minOrder: 50 } });
  });

  it("the emails say the gift as set (and its minimum), in each language", () => {
    const gift = { type: "fixed" as const, value: 15, minOrder: 50 };
    expect(welcomeGiftLine(gift, "he")).toBe(`אחרי האימות תקבלו קוד הנחה ${iso("₪15")} לקנייה הראשונה. בהזמנה מעל ${iso("₪50")}.`);
    expect(welcomeGiftLine({ type: "percent", value: 10, minOrder: 0 }, "en")).toBe("After verifying, you'll get a 10% discount code for your first purchase.");
    expect(welcomeGiftLine(gift, "ar")).toContain(`${iso("₪15")}`);
    expect(renderClubVerificationCodeEmail({ code: "123456", minutesValid: 10, locale: "he", welcomeGift: gift }).html).toContain(`${iso("₪15")}`);
    const welcome = renderClubWelcomeEmail({ memberNumber: "M-1", earn: { spendIls: 100, points: 1 }, accountUrl: "https://x/club/me", showMarketingConsent: false, coupon: { code: "MK-AAAA-BBBB", terms: gift, expiresAt: "2026-12-01T10:00:00.000Z" } });
    expect(welcome.html).toContain(`המתנה שלך: ${iso("₪15")} הנחה`);
    expect(welcome.html).toContain(`בהזמנה מעל ${iso("₪50")}`);
  });
});

describe("a ₪ welcome code on an order: the server and the card charge", () => {
  const NOON = localToDate({ year: 2026, month: 11, day: 25 }, 12 * 60);
  const LATTE: CatalogProduct = { price: 18, nameHe: "לאטה", available: true };
  const order = (quantity: number) =>
    buildServerOrder(
      { items: [{ productId: "latte", quantity }], customer: { name: "דנה", phone: "0501234567" }, locale: "he", payment: "online", fulfillment: { type: "pickup" }, couponCode: "MK-AAAA-BBBB" } as CreateOrderRequest,
      { products: new Map([["latte", LATTE]]), modifierConfigs: new Map(), fulfillment: DEFAULT_FULFILLMENT, openingHours: DEFAULT_OPENING_HOURS, now: NOON, orderNumber: "MC-2026-GIFT0001", personalCoupon: { type: "fixed", value: 15, minOrder: 50 } }
    );

  it("₪15 off from ₪50 of products; below the minimum it is refused", () => {
    expect(order(3)).toMatchObject({ ok: true, order: { subtotal: 54, discount: 15, total: 39, couponCode: "MK-AAAA-BBBB" } });
    expect(order(2)).toEqual({ ok: false, error: { code: "COUPON_INVALID", reason: "min_order", minOrder: 50 } });
  });

  it("the card is charged what the screen showed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(NOON.getTime() + 60_000));
    const built = order(3);
    if (!built.ok) throw new Error("not built");
    fake.put("products", "latte", LATTE as Record<string, unknown>);
    fake.put("loyaltyCoupons", "MK-AAAA-BBBB", { id: "MK-AAAA-BBBB", code: "MK-AAAA-BBBB", memberId: "m1", kind: "welcome", percent: 0, type: "fixed", value: 15, minOrder: 50, status: "redeemed", orderId: "OrderG001", firstPurchaseOnly: true, expiresAt: "2026-12-24T10:00:00.000Z", createdAt: NOW.toISOString(), createdBy: "system" });
    fake.put("orders", "OrderG001", built.order as unknown as Record<string, unknown>);
    await createHypPaymentAttempt("OrderG001");
    expect(pages[0]!.amount).toBe("39.00");
    expect((await fake.db.collection("orders").doc("OrderG001").get()).data()).toMatchObject({ total: 39, discount: 15 });
    vi.useRealTimers();
  });
});

describe("coffee card count from the settings", () => {
  it("N cups → the free cup; cups already collected are kept; enough already → ready", () => {
    expect(readCoffeeCupsForGift(8)).toBe(8);
    expect(readCoffeeCupsForGift(1)).toBe(5);
    expect(readCoffeeCupsForGift(21)).toBe(5);
    expect(coffeeCardView(4, 8)).toEqual({ filled: 4, giftReady: false, toGift: 4, size: 8 });
    expect(coffeeCardView(4, 3)).toEqual({ filled: 3, giftReady: true, toGift: 0, size: 3 });
  });

  it("the free cup takes the number set now off; undo gives back what it took, even after a change", async () => {
    member("m1", { coffeeCups: 9 });
    fake.put("loyaltySettings", "app", { coffeeCardEnabled: true, coffeeCupsForGift: 8 });
    const id = rid();
    expect(await coffee.redeemCoffeeGift(fake.db as never, { memberId: "m1", requestId: id, actor: NOA, now: NOW })).toEqual({ ok: true });
    expect(fake.get("loyaltyMembers", "m1")!.coffeeCups).toBe(1);
    fake.put("loyaltySettings", "app", { coffeeCardEnabled: true, coffeeCupsForGift: 5 });
    expect(await coffee.undoCoffeeEntry(fake.db as never, { memberId: "m1", entryId: id, actor: BOSS, now: new Date(NOW.getTime() + 60_000) })).toEqual({ ok: true });
    expect(fake.get("loyaltyMembers", "m1")!.coffeeCups).toBe(9);
  });
});

describe("coupons for club members (\"My benefits\")", () => {
  it("lists only active coupons for club members", async () => {
    fake.put("storeCoupons", "VIP5", { code: "VIP5", name: { he: "VIP", ar: "", en: "" }, type: "fixed", value: 5, expiresOn: null, audience: "members", minOrder: 40, limit: "unlimited", active: true });
    fake.put("storeCoupons", "WINTER15", { code: "WINTER15", name: { he: "חורף", ar: "", en: "" }, type: "percent", value: 15, expiresOn: "2026-12-31", audience: "members", minOrder: 0, limit: "once", active: true });
    fake.put("storeCoupons", "OFF1", { code: "OFF1", name: { he: "", ar: "", en: "" }, type: "percent", value: 5, expiresOn: null, audience: "members", minOrder: 0, limit: "unlimited", active: false });
    fake.put("storeCoupons", "ALL10", { code: "ALL10", name: { he: "", ar: "", en: "" }, type: "percent", value: 10, expiresOn: null, audience: "all", minOrder: 0, limit: "unlimited", active: true });
    fake.put("storeCoupons", "OLD", { code: "OLD", name: { he: "", ar: "", en: "" }, type: "percent", value: 10, expiresOn: "2026-01-01", audience: "members", minOrder: 0, limit: "unlimited", active: true });
    const list = await listMemberCoupons(fake.db as never, NOW);
    expect(list.map((c) => c.code)).toEqual(["WINTER15", "VIP5"]);
    expect(list[1]).toMatchObject({ type: "fixed", value: 5, minOrder: 40 });
  });

  it("the member page shows them with \"Use\"; the coupons page opens a members coupon from ?new=members", () => {
    expect(read("src/app/api/club/me/route.ts")).toMatch(/memberCoupons/);
    expect(read("src/features/club/club-coupons.tsx")).toMatch(/applyCoupon\(ticket\.code\)/);
    expect(read("src/features/club/club-coupons.tsx")).toMatch(/openCart\(\)/);
    expect(read("src/features/admin/coupons-admin.tsx")).toMatch(/get\("new"\) !== "members"/);
    expect(read("src/features/admin/club-gift-settings.tsx")).toMatch(/\?new=members/);
  });
});

describe("texts follow the settings (he/ar/en)", () => {
  const admin = read("src/data/admin-translations.ts");
  const count = (key: string) => admin.split(`"${key}":`).length - 1;
  it("no fixed 10% / 30 days / 5 cups / ₪100 in the club texts", () => {
    for (const key of ["admin.club.capabilities.welcomeCoupon", "admin.clubMembers.welcomeLabel", "admin.clubMembers.col.welcome"]) {
      expect(count(key)).toBe(3);
    }
    expect(admin).not.toMatch(/"admin\.club\.capabilities\.welcomeCoupon": "[^"]*10%/);
    expect(admin).not.toMatch(/"admin\.club\.capabilities\.welcomeCouponHint": "[^"]*\(30/);
    expect(admin).not.toMatch(/"admin\.club\.capabilities\.coffeeCardHint": "5 /);
    expect(admin).not.toMatch(/"admin\.club\.values\.earnRatio":/);
    expect(admin).not.toMatch(/"club3\.perk\.coffee\.body": "[^"]*(שישית|سادس|6th)/);
    expect(admin).toMatch(/"club3\.scan\.couponAvailable": "[^"]*\{gift\}/);
    expect(read("src/app/club/page.tsx")).not.toMatch(/title="6 = 🎁"/);
  });

  it("the admin login picture: its own setting, then the store image, then the built-in one", () => {
    const form = read("src/features/auth/admin-login-form.tsx");
    expect(form).toMatch(/settings\?\.adminLoginImageUrl\?\.trim\(\) \|\| settings\?\.storeImageUrl\?\.trim\(\) \|\| undefined/);
    expect(form.match(/src=\{loginImage\}/g)).toHaveLength(2);
    expect(count("admin.settings.adminLoginImage")).toBe(3);
  });
});
