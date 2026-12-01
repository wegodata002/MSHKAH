// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createFakeFirestore } from "./helpers/fake-firestore";

/**
 * fix/club-settings:
 *   a. Admin → Club → Settings shows the saved values after a refresh (never the defaults on a failed read),
 *      and nothing can be saved before they load.
 *   b. "Every ₪[S] spent = [N] points": two fields, a preview, the same calculation on the server,
 *      an older saved value (₪X = 1 point) shown unchanged, balances untouched.
 *   c. The customer sees "N points for every ₪S" and "Each point is worth ₪X": join page, member card, email.
 */

const fake = createFakeFirestore();
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => fake.db }));

// The browser side of the admin loader: sign-in, the direct read.
const browser = vi.hoisted(() => ({
  user: { getIdToken: async () => "token" } as { getIdToken: () => Promise<string> } | null,
  authReady: vi.fn(async () => undefined),
  getDoc: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({
  getDb: () => ({}),
  getFirebaseAuth: () => ({ authStateReady: browser.authReady, get currentUser() { return browser.user; } }),
}));
vi.mock("firebase/firestore", () => ({ doc: () => ({}), getDoc: browser.getDoc }));

import { earnPointsOrOne, earnWithCarry, pointsForAmount, spendPerSinglePointMinor, spendToNextPoint, toMinor } from "@/lib/loyalty/points-math";
import { isValidEarnPoints, isValidEarnSpendMinor, parseLoyaltySettings } from "@/lib/loyalty/settings";
import { DEFAULT_LOYALTY_SETTINGS } from "@/lib/loyalty/types";
import { awardOrderPoints, writeLoyaltySettings } from "@/lib/loyalty/admin/members";
import { renderClubWelcomeEmail } from "@/lib/email/loyalty-templates";
import { welcomeEmailRate } from "@/lib/loyalty/welcome";
import { earnRateBadge, earnRateText, pointValueText } from "@/features/club/club-rate";
import { earnPreviewAmountMinor, earnRateInvalid } from "@/features/admin/club-earn-rate";
import { loadLoyaltySettings } from "@/services/loyaltyService";
import { ADMIN_TRANSLATIONS } from "@/data/admin-translations";

/** An email amount between the LTR-isolate marks (fix/email-price-direction). */
const iso = (s: string) => `\u2066${s}\u2069`;

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const tr = (locale: "he" | "ar" | "en") => (key: string) => ADMIN_TRANSLATIONS[locale][key] ?? key;

describe("b. the calculation: every ₪S = N points", () => {
  it("N = 1 is exactly the old behaviour (₪250 at ₪100 → 2 points, ₪50 carried)", () => {
    expect(pointsForAmount({ qualifyingAmountMinor: toMinor(250), spendPerPointMinor: toMinor(100) })).toEqual({ points: 2, carryMinor: 5000 });
    expect(pointsForAmount({ qualifyingAmountMinor: toMinor(250), spendPerPointMinor: toMinor(100), pointsPerSpend: 1 })).toEqual({ points: 2, carryMinor: 5000 });
    expect(earnWithCarry({ qualifyingAmountMinor: 1000, carryMinor: 9000, spendPerPointMinor: 3000 })).toEqual({ points: 3, carryMinor: 1000 });
  });

  it("every ₪100 = 5 points: ₪150 → 7 points, the ₪10 left is carried", () => {
    expect(pointsForAmount({ qualifyingAmountMinor: toMinor(150), spendPerPointMinor: toMinor(100), pointsPerSpend: 5 })).toEqual({ points: 7, carryMinor: 1000 });
    expect(pointsForAmount({ qualifyingAmountMinor: toMinor(100), spendPerPointMinor: toMinor(100), pointsPerSpend: 5 }).points).toBe(5);
  });

  it("the carry adds up across orders (every ₪100 = 3 points, ten ₪10 orders → 3 points, none fabricated)", () => {
    let carry = 0;
    let total = 0;
    for (let i = 0; i < 10; i += 1) {
      const r = earnWithCarry({ qualifyingAmountMinor: toMinor(10), carryMinor: carry, spendPerPointMinor: toMinor(100), pointsPerSpend: 3 });
      total += r.points;
      carry = r.carryMinor;
    }
    expect(total).toBe(3);
    expect(carry).toBeGreaterThanOrEqual(0);
  });

  it("nearest rounding with N points", () => {
    // ₪150 at every ₪100 = 3 → 4.5 points → 5 (nearest), 4 (down).
    expect(pointsForAmount({ qualifyingAmountMinor: toMinor(150), spendPerPointMinor: toMinor(100), pointsPerSpend: 3, roundingMode: "nearest" }).points).toBe(5);
    expect(pointsForAmount({ qualifyingAmountMinor: toMinor(150), spendPerPointMinor: toMinor(100), pointsPerSpend: 3 }).points).toBe(4);
  });

  it("spend to the next point and the price of one point follow N", () => {
    expect(spendToNextPoint(0, toMinor(100), 5)).toBe(toMinor(20));
    expect(spendToNextPoint(toMinor(10), toMinor(100), 5)).toBe(toMinor(10));
    expect(spendToNextPoint(toMinor(60), toMinor(100))).toBe(toMinor(40));
    expect(spendPerSinglePointMinor(toMinor(100), 5)).toBe(toMinor(20));
    expect(earnPointsOrOne(0)).toBe(1);
    expect(earnPointsOrOne(2.5)).toBe(1);
    expect(earnPointsOrOne(5)).toBe(5);
  });
});

describe("b. reading and saving the pair", () => {
  beforeEach(() => fake.reset());

  it("an older saved value (₪X = 1 point) shows unchanged; the pair wins when present", () => {
    expect(parseLoyaltySettings({ spendPerPointMinor: 2000 })).toMatchObject({ earnSpendMinor: 2000, earnPoints: 1 });
    expect(parseLoyaltySettings({ spendPerPointMinor: 2000, earnSpendMinor: 10000, earnPoints: 5 })).toMatchObject({ earnSpendMinor: 10000, earnPoints: 5 });
    expect(parseLoyaltySettings({ earnSpendMinor: 5000 })).toMatchObject({ earnSpendMinor: 5000, earnPoints: 1 });
    // Out of range → the default pair, never a mixed one.
    expect(parseLoyaltySettings({ earnSpendMinor: 10000, earnPoints: 0 })).toMatchObject({ earnSpendMinor: 10000, earnPoints: 1 });
    expect(parseLoyaltySettings({ earnSpendMinor: 50, earnPoints: 5 })).toMatchObject({ earnSpendMinor: 10000, earnPoints: 1 });
    expect("spendPerPointMinor" in parseLoyaltySettings({ spendPerPointMinor: 2000 })).toBe(false);
  });

  it("limits: ₪1–₪10,000 (whole agorot), 1–1000 points", () => {
    expect(isValidEarnSpendMinor(100)).toBe(true);
    expect(isValidEarnSpendMinor(1_000_000)).toBe(true);
    expect(isValidEarnSpendMinor(99)).toBe(false);
    expect(isValidEarnSpendMinor(Number.NaN)).toBe(false);
    expect(isValidEarnPoints(1)).toBe(true);
    expect(isValidEarnPoints(1000)).toBe(true);
    expect(isValidEarnPoints(1001)).toBe(false);
    expect(isValidEarnPoints(1.5)).toBe(false);
  });

  it("saving keeps the old single field too (for a rolled-back version), and the other settings", async () => {
    fake.put("loyaltySettings", "app", { spendPerPointMinor: 2000, earnEnabled: true, pointValueMinor: 50, pointValueApproved: true });
    const saved = await writeLoyaltySettings(fake.db as never, { earnSpendMinor: 10000, earnPoints: 5 }, "admin@x");
    expect(saved).toMatchObject({ earnSpendMinor: 10000, earnPoints: 5, earnEnabled: true, pointValueMinor: 50 });
    expect(fake.get("loyaltySettings", "app")).toMatchObject({ earnSpendMinor: 10000, earnPoints: 5, spendPerPointMinor: 2000 });
  });

  it("the server awards with the pair, and a balance already earned is untouched", async () => {
    fake.put("loyaltySettings", "app", { earnEnabled: true, earnSpendMinor: 10000, earnPoints: 5 });
    fake.put("loyaltyMembers", "m1", { status: "active", balancePoints: 12, pointsCarryMinor: 0 });
    const result = await awardOrderPoints(fake.db as never, { memberId: "m1", orderId: "o1", qualifyingAmountMinor: toMinor(150) });
    expect(result?.entry.points).toBe(7);
    expect(fake.get("loyaltyMembers", "m1")).toMatchObject({ balancePoints: 19, pointsCarryMinor: 1000 });
    // Changing the rate later never touches the balance.
    await writeLoyaltySettings(fake.db as never, { earnSpendMinor: 5000, earnPoints: 1 }, "admin@x");
    expect(fake.get("loyaltyMembers", "m1")).toMatchObject({ balancePoints: 19 });
  });

  it("the save route refuses an out-of-range pair and never takes the old field from the browser", () => {
    const route = read("src/app/api/admin/club/settings/route.ts");
    expect(route).toMatch(/"earnSpendMinor" in p && !isValidEarnSpendMinor\(p\.earnSpendMinor\)/);
    expect(route).toMatch(/"earnPoints" in p && !isValidEarnPoints\(p\.earnPoints\)/);
    expect(route).toContain("delete p.spendPerPointMinor");
  });
});

describe("a. the admin page loads the saved values, never the defaults", () => {
  const settingsDoc = { enrollmentEnabled: true, earnEnabled: true, earnSpendMinor: 10000, earnPoints: 5, pointValueMinor: 50, pointValueApproved: true };

  beforeEach(() => {
    browser.user = { getIdToken: async () => "token" };
    browser.authReady.mockClear();
    browser.getDoc.mockReset();
    vi.unstubAllGlobals();
  });

  it("waits for the sign-in, then reads through the server", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, settings: settingsDoc }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadLoyaltySettings();
    expect(browser.authReady).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/club/settings", expect.objectContaining({ headers: { Authorization: "Bearer token" } }));
    expect(result).toMatchObject({ success: true, data: { enrollmentEnabled: true, earnEnabled: true, earnSpendMinor: 10000, earnPoints: 5, pointValueMinor: 50 } });
    expect(browser.getDoc).not.toHaveBeenCalled();
  });

  it("server unavailable (no Admin key) → the document directly", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "UNAVAILABLE" }), { status: 503 })));
    browser.getDoc.mockResolvedValue({ exists: () => true, data: () => settingsDoc });
    const result = await loadLoyaltySettings();
    expect(result).toMatchObject({ success: true, data: { earnPoints: 5, enrollmentEnabled: true } });
  });

  it("both fail → a failure, not the defaults", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    browser.getDoc.mockRejectedValue(new Error("Missing or insufficient permissions."));
    const result = await loadLoyaltySettings();
    expect(result.success).toBe(false);
  });

  it("no permission (403) or nobody signed in → denied, without reading", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Admin only" }), { status: 403 })));
    expect(await loadLoyaltySettings()).toMatchObject({ success: false, code: "PERMISSION_DENIED" });
    expect(browser.getDoc).not.toHaveBeenCalled();
    browser.user = null;
    expect(await loadLoyaltySettings()).toMatchObject({ success: false, code: "PERMISSION_DENIED" });
  });

  it("a document never saved is the real state: the defaults", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    browser.getDoc.mockResolvedValue({ exists: () => false, data: () => undefined });
    expect(await loadLoyaltySettings()).toEqual({ success: true, data: DEFAULT_LOYALTY_SETTINGS });
  });

  it("the page: no live read that falls back to defaults, no form and no Save until loaded, an error with Try again", () => {
    const page = read("src/features/admin/club-admin.tsx");
    const service = read("src/services/loyaltyService.ts");
    expect(service).not.toContain("onSnapshot");
    expect(service).not.toContain("DEFAULT_LOYALTY_SETTINGS");
    expect(page).not.toContain("subscribeToLoyaltySettings");
    expect(page).toMatch(/if \(loadState !== "ready" \|\| !draft\) \{/);
    expect(page).toMatch(/if \(!draft \|\| loadState !== "ready"\) return;/);
    expect(page).toContain("data-club-settings-error");
    expect(page).toContain('t("admin.club.load.retry")');
    expect(page).toContain("data-club-save-error");
    expect(page).toContain("earnRateInvalid(draft)");
  });
});

describe("b. the admin field: every ₪[S] spent = [N] points", () => {
  it("two fields inside one sentence, in each language", () => {
    for (const locale of ["he", "ar", "en"] as const) {
      const sentence = ADMIN_TRANSLATIONS[locale]["admin.club.values.earnSentence"];
      expect(sentence).toContain("{spend}");
      expect(sentence).toContain("{points}");
    }
    const field = read("src/features/admin/club-earn-rate.tsx");
    expect(field).toContain("data-earn-spend");
    expect(field).toContain("data-earn-points");
    expect(field).toContain("data-earn-preview");
    // The preview uses the server's function.
    expect(field).toMatch(/pointsForAmount\(\{/);
  });

  it("invalid → can't save; the preview sample is one and a half steps", () => {
    expect(earnRateInvalid({ earnSpendMinor: 10000, earnPoints: 5 })).toBe(false);
    expect(earnRateInvalid({ earnSpendMinor: Number.NaN, earnPoints: 5 })).toBe(true);
    expect(earnRateInvalid({ earnSpendMinor: 10000, earnPoints: 0 })).toBe(true);
    expect(earnPreviewAmountMinor(10000)).toBe(15000);
    expect(earnPreviewAmountMinor(2000)).toBe(3000);
  });
});

describe("c. what the customer sees", () => {
  const rate = { earnSpendMinor: 10000, earnPoints: 5, pointValueMinor: 50, pointValueApproved: true, redemptionEnabled: true };

  it("N points for every ₪S, in three languages (and the singular)", () => {
    expect(earnRateText(tr("he"), rate)).toBe("5 נקודות על כל ₪100");
    expect(earnRateText(tr("ar"), rate)).toBe("5 نقاط على كل ₪100");
    expect(earnRateText(tr("ar"), { ...rate, earnPoints: 20 })).toBe("20 نقطة على كل ₪100");
    expect(earnRateText(tr("en"), rate)).toBe("5 points for every ₪100");
    expect(earnRateText(tr("he"), { earnSpendMinor: 2000, earnPoints: 1 })).toBe("נקודה על כל ₪20");
    expect(earnRateText(tr("en"), undefined)).toBe("1 point for every ₪100");
    expect(earnRateBadge(rate)).toBe("₪100 = 5⭐");
    expect(earnRateBadge({ earnSpendMinor: 10000, earnPoints: 1 })).toBe("₪100 = ⭐");
  });

  it("each point is worth ₪X, only while points can be used", () => {
    expect(pointValueText(tr("he"), rate)).toBe("כל נקודה שווה ₪0.50");
    expect(pointValueText(tr("ar"), rate)).toBe("كل نقطة تساوي ₪0.50");
    expect(pointValueText(tr("en"), rate)).toBe("Each point is worth ₪0.50");
    expect(pointValueText(tr("he"), { ...rate, redemptionEnabled: false })).toBeNull();
    expect(pointValueText(tr("he"), { ...rate, pointValueApproved: false })).toBeNull();
    expect(pointValueText(tr("he"), { ...rate, pointValueMinor: 0 })).toBeNull();
  });

  it("the join page and the member card use them; the public settings carry the pair", () => {
    const join = read("src/app/club/page.tsx");
    expect(join).toContain("earnRateBadge(settings)");
    expect(join).toContain("pointValueText(t, settings)");
    const card = read("src/app/club/me/page.tsx");
    expect(card).toContain("data-club-rate");
    expect(card).toContain("data-club-point-value");
    expect(card).toMatch(/spendToNextPoint\(member\.pointsCarryMinor, earnRate\.spendMinor, earnRate\.points\)/);
    const me = read("src/app/api/club/me/route.ts");
    expect(me).toContain("earnSpendMinor: settings.earnSpendMinor");
    expect(me).toContain("earnPoints: settings.earnPoints");
  });

  it("the welcome email: the rate and the point value, in each language", () => {
    const he = renderClubWelcomeEmail({ memberNumber: "M-1", earn: { spendIls: 100, points: 5 }, pointValueIls: 0.5, accountUrl: "https://x/club/me", showMarketingConsent: false });
    expect(he.html).toContain(`5 נקודות על כל ${iso("₪100")}`);
    expect(he.html).toContain(`כל נקודה שווה ${iso("₪0.50")}`);
    expect(he.text).toContain(`צבירה: 5 נקודות על כל ${iso("₪100")}`);
    const ar = renderClubWelcomeEmail({ memberNumber: "M-1", earn: { spendIls: 100, points: 5 }, pointValueIls: 0.5, accountUrl: "https://x", showMarketingConsent: false, locale: "ar" });
    expect(ar.html).toContain(`5 نقاط على كل ${iso("₪100")}`);
    expect(ar.html).toContain(`كل نقطة تساوي ${iso("₪0.50")}`);
    const en = renderClubWelcomeEmail({ memberNumber: "M-1", earn: { spendIls: 100, points: 1 }, accountUrl: "https://x", showMarketingConsent: false, locale: "en" });
    expect(en.html).toContain(`1 point for every ${iso("₪100")}`);
    expect(en.html).not.toContain("Each point is worth");
  });

  it("the email's rate comes from the settings; the value only while points can be used", () => {
    const settings = { ...DEFAULT_LOYALTY_SETTINGS, earnSpendMinor: 10000, earnPoints: 5, pointValueMinor: 50, pointValueApproved: true, redemptionEnabled: true };
    expect(welcomeEmailRate(settings)).toEqual({ earn: { spendIls: 100, points: 5 }, pointValueIls: 0.5 });
    expect(welcomeEmailRate({ ...settings, redemptionEnabled: false }).pointValueIls).toBeUndefined();
    expect(read("src/app/api/admin/club/test-email/route.ts")).toContain("...welcomeEmailRate(settings)");
  });
});

describe("texts", () => {
  const keys = [
    "club4.rate.earnOne",
    "club4.rate.earnFew",
    "club4.rate.earnMany",
    "club4.rate.pointValue",
    "admin.club.values.earnTitle",
    "admin.club.values.earnSentence",
    "admin.club.values.earnSpendLabel",
    "admin.club.values.earnPointsLabel",
    "admin.club.values.earnPreview",
    "admin.club.values.earnPreviewOne",
    "admin.club.values.earnPreviewMany",
    "admin.club.values.earnPerPoint",
    "admin.club.values.earnBack",
    "admin.club.values.earnInvalid",
    "admin.club.values.earnHint",
    "admin.club.load.error",
    "admin.club.load.denied",
    "admin.club.load.retry",
    "admin.club.saveError",
  ];

  it("every new text in Hebrew, Arabic and English; the old single-field texts are gone", () => {
    for (const locale of ["he", "ar", "en"] as const) {
      for (const key of keys) expect(ADMIN_TRANSLATIONS[locale][key], `${locale} ${key}`).toBeTruthy();
      for (const gone of ["admin.club.values.spendPerPoint", "admin.club.values.spendPerPointHint", "club2.me.ratio", "club2.perk.points.body"]) {
        expect(ADMIN_TRANSLATIONS[locale][gone], `${locale} ${gone}`).toBeUndefined();
      }
    }
    expect(ADMIN_TRANSLATIONS.ar["admin.club.load.retry"]).not.toBe(ADMIN_TRANSLATIONS.he["admin.club.load.retry"]);
  });
});
