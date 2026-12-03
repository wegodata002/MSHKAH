// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Club welcome email from the Club settings: points rule, point value, coffee card (and "cups from
 * orders"), the personal welcome code; the Admin test copy built the same way, in he / ar / en;
 * dark mode only in this email; numbers and amounts in the right order.
 */

// ── Admin test route: auth, settings read, email captured, no writes ──
let storedSettings: Record<string, unknown> | undefined;
const sent: Array<{ to: string; subject: string; html: string; text: string; kind: string }> = [];
const writes: string[] = [];
const fakeDb = {
  collection(name: string) {
    return {
      doc(id: string) {
        return {
          async get() {
            const data = name === "loyaltySettings" && id === "app" ? storedSettings : undefined;
            return { exists: data !== undefined, data: () => data };
          },
          async set() {
            writes.push(`${name}/${id}`);
          },
          async update() {
            writes.push(`${name}/${id}`);
          },
        };
      },
    };
  },
  async runTransaction() {
    writes.push("transaction");
  },
};
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => fakeDb }));
vi.mock("@/lib/auth/verify-admin", () => ({ requireAdminOnly: async () => ({ uid: "admin" }) }));
vi.mock("@/lib/email/send", () => ({
  sendMishkahEmail: async (input: (typeof sent)[number]) => {
    sent.push(input);
    return { ok: true, messageId: "m1" };
  },
}));

const { renderClubWelcomeEmail, englishOrdinal } = await import("@/lib/email/loyalty-templates");
const { renderClubVerificationCodeEmail } = await import("@/lib/email/loyalty-templates");
const { renderWelcomeFromSettings, renderWelcomeTestEmail, welcomeEmailCoffee, SAMPLE_WELCOME_CODE } = await import("@/lib/loyalty/welcome");
const { parseLoyaltySettings } = await import("@/lib/loyalty/settings");
const { renderTestEmailHtml } = await import("@/lib/email/templates");
const { POST: testEmailRoute } = await import("@/app/api/admin/club/test-email/route");
const { ADMIN_TRANSLATIONS: adminTranslations } = await import("@/data/admin-translations");

const LRI = String.fromCharCode(0x2066);
const PDI = String.fromCharCode(0x2069);
/** The text part without the invisible isolate marks, for easy reading. */
const plain = (s: string) => s.split(LRI).join("").split(PDI).join("");

/** The club as set on the live site: every ₪100 = 1 point, a point is worth ₪5 (redemption on). */
const LIVE = {
  earnSpendMinor: 10000,
  earnPoints: 1,
  pointValueMinor: 500,
  pointValueApproved: true,
  redemptionEnabled: true,
  welcomeCouponEnabled: true,
  welcomeGiftType: "percent",
  welcomeGiftValue: 10,
  welcomeGiftDays: 30,
  welcomeGiftMinOrder: 50,
  coffeeCardEnabled: true,
  coffeeCupsForGift: 5,
  coffeeAutoEnabled: false,
};
const settingsOf = (patch: Record<string, unknown> = {}) => parseLoyaltySettings({ ...LIVE, ...patch });
const member = { memberNumber: "M-1234-ABCD", displayName: "דנה", showMarketingConsent: false };
const coupon = { code: "MK-Q7JK-GAT5", terms: { type: "percent" as const, value: 10, minOrder: 50 }, expiresAt: "2027-01-02T08:00:00.000Z" };

beforeEach(() => {
  storedSettings = { ...LIVE };
  sent.length = 0;
  writes.length = 0;
});

describe("welcome email from the Club settings", () => {
  it("the points rule and the point value come from the settings (₪100 = 1 point, point ₪5)", () => {
    const mail = renderWelcomeFromSettings(settingsOf(), { ...member, locale: "he" });
    expect(plain(mail.text)).toContain("צבירה: נקודה על כל ₪100");
    expect(plain(mail.text)).toContain("כל נקודה שווה ₪5");
  });

  it("changing the settings changes the email, no code change", () => {
    const mail = renderWelcomeFromSettings(settingsOf({ earnSpendMinor: 5000, earnPoints: 3, pointValueMinor: 250 }), { ...member, locale: "he" });
    expect(plain(mail.text)).toContain("3 נקודות על כל ₪50");
    expect(plain(mail.text)).toContain("כל נקודה שווה ₪2.50");
  });

  it("no point value while points cannot be used (redemption off)", () => {
    const mail = renderWelcomeFromSettings(settingsOf({ redemptionEnabled: false }), { ...member, locale: "he" });
    expect(plain(mail.text)).not.toContain("כל נקודה שווה");
  });

  it("coffee card: N cups = cup N+1 free, from the settings", () => {
    const he = renderWelcomeFromSettings(settingsOf(), { ...member, locale: "he" });
    expect(he.text).toContain("כרטיס קפה: על כל 5 כוסות — הכוס ה־6 במתנה");
    expect(he.html).toContain("data-coffee-card");
    const seven = renderWelcomeFromSettings(settingsOf({ coffeeCupsForGift: 7 }), { ...member, locale: "he" });
    expect(seven.text).toContain("על כל 7 כוסות — הכוס ה־8 במתנה");
  });

  it("coffee card off → no coffee lines", () => {
    const mail = renderWelcomeFromSettings(settingsOf({ coffeeCardEnabled: false }), { ...member, locale: "he" });
    expect(mail.html).not.toContain("data-coffee-card");
    expect(mail.text).not.toContain("כרטיס קפה");
    expect(welcomeEmailCoffee(settingsOf({ coffeeCardEnabled: false }))).toBeUndefined();
  });

  it("cups from orders: the automatic line only while it is on (rule only when off)", () => {
    const off = renderWelcomeFromSettings(settingsOf(), { ...member, locale: "he" });
    expect(off.html).not.toContain("data-coffee-auto");
    expect(off.text).not.toContain("אוטומטית");
    const on = renderWelcomeFromSettings(settingsOf({ coffeeAutoEnabled: true }), { ...member, locale: "he" });
    expect(on.html).toContain("data-coffee-auto");
    expect(on.text).toContain("משקאות חמים בהזמנות שלך נספרים בכרטיס אוטומטית.");
  });

  it("coffee lines in Arabic and English", () => {
    const ar = (n: number, auto = false) => renderWelcomeFromSettings(settingsOf({ coffeeCupsForGift: n, coffeeAutoEnabled: auto }), { ...member, locale: "ar" }).text;
    expect(ar(5)).toContain("بطاقة القهوة: كل 5 أكواب — الكوب رقم 6 هدية");
    expect(ar(2)).toContain("كل كوبين — الكوب رقم 3 هدية");
    expect(ar(12)).toContain("كل 12 كوبًا — الكوب رقم 13 هدية");
    expect(ar(5, true)).toContain("المشروبات الساخنة في طلباتكم تُحتسب في البطاقة تلقائيًا.");
    const en = (n: number, auto = false) => renderWelcomeFromSettings(settingsOf({ coffeeCupsForGift: n, coffeeAutoEnabled: auto }), { ...member, locale: "en" }).text;
    expect(en(5)).toContain("Coffee card: Every 5 cups, your 6th cup is free");
    expect(en(10)).toContain("your 11th cup");
    expect(en(20, true)).toContain("your 21st cup");
    expect(en(5, true)).toContain("Hot drinks in your orders are added to the card automatically.");
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(englishOrdinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd"]);
  });

  it("the welcome code: amount, minimum and valid-until, as on the member page", () => {
    for (const [locale, title, min, until] of [
      ["he", "המתנה שלך: 10% הנחה", "בהזמנה מעל ₪50", "בתוקף עד 2.1.2027"],
      ["ar", "هديتكم: خصم 10%", "لطلب فوق ₪50", "صالح حتى 2/1/2027"],
      ["en", "Your gift: 10% off", "On an order over ₪50", "Valid until 02/01/2027"],
    ] as const) {
      const mail = renderWelcomeFromSettings(settingsOf(), { ...member, locale, coupon });
      const text = plain(mail.text);
      expect(text).toContain(title);
      expect(text).toContain(min);
      expect(text).toContain("MK-Q7JK-GAT5");
      expect(text).toContain(until);
      expect(mail.html).toContain("data-coupon");
    }
  });

  it("a fixed-amount gift shows ₪, no minimum line when there is no minimum", () => {
    const mail = renderWelcomeFromSettings(settingsOf(), { ...member, locale: "he", coupon: { ...coupon, terms: { type: "fixed", value: 15, minOrder: 0 } } });
    expect(plain(mail.text)).toContain("המתנה שלך: ₪15 הנחה");
    expect(plain(mail.text)).not.toContain("בהזמנה מעל");
  });

  it("direction: member number, code and date left-to-right; amounts isolated", () => {
    const mail = renderWelcomeFromSettings(settingsOf(), { ...member, locale: "ar", coupon });
    expect(mail.html).toContain('<strong dir="ltr">M-1234-ABCD</strong>');
    expect(mail.html).toMatch(/class="mk-code" dir="ltr"[^>]*>MK-Q7JK-GAT5</);
    expect(mail.html).toContain('<span dir="ltr">2/1/2027</span>');
    // ₪ before the number, kept together in Arabic and Hebrew.
    expect(mail.text).toContain(`${LRI}₪100${PDI}`);
    expect(mail.html).not.toMatch(/100₪|50₪|5₪/);
    expect(mail.html).toMatch(/<html lang="ar" dir="rtl">/);
    expect(renderWelcomeFromSettings(settingsOf(), { ...member, locale: "en" }).html).toMatch(/<html lang="en" dir="ltr">/);
  });

  it("dark mode in the welcome email: colour-scheme, media query, Outlook.com, classes on the boxes", () => {
    const html = renderWelcomeFromSettings(settingsOf({ coffeeAutoEnabled: true }), { ...member, locale: "he", coupon }).html;
    expect(html).toContain('<meta name="color-scheme" content="light dark" />');
    expect(html).toContain("@media (prefers-color-scheme: dark)");
    expect(html).toContain("[data-ogsc] .mk-coupon");
    for (const cls of ["mk-bg", "mk-card mk-text", "mk-coupon", "mk-code", "mk-box", "mk-muted", "mk-foot"]) {
      expect(html).toContain(`class="${cls}"`);
    }
    // Light colours stay inline (Gmail ignores <style> dark rules and keeps / darkens these).
    expect(html).toContain("background:#E6F6F7");
  });

  it("dark mode only there: other emails are unchanged (no colour-scheme, no classes)", () => {
    for (const html of [renderTestEmailHtml().html, renderClubVerificationCodeEmail({ code: "123456", minutesValid: 10 }).html]) {
      expect(html).not.toContain("color-scheme");
      expect(html).not.toContain("prefers-color-scheme");
      expect(html).not.toContain('class="mk-');
    }
  });

  it("the shared builder is used by the real email and the test copy", () => {
    const welcome = readFileSync(resolve(process.cwd(), "src/lib/loyalty/welcome.ts"), "utf8");
    expect(welcome.match(/renderWelcomeFromSettings\(settings, \{/g)?.length).toBe(2);
    const route = readFileSync(resolve(process.cwd(), "src/app/api/admin/club/test-email/route.ts"), "utf8");
    expect(route).toContain("renderWelcomeTestEmail(settings, clubEmailLocale(body?.locale), new Date())");
    // The template itself is unchanged for callers that pass no coffee.
    expect(renderClubWelcomeEmail({ ...member, earn: { spendIls: 100, points: 1 }, accountUrl: "https://x", locale: "he" }).html).not.toContain("data-coffee-card");
  });
});

describe("Admin test copy", () => {
  it("is the same email a new member gets, with a sample code from the gift settings", () => {
    const now = new Date("2026-12-03T10:00:00.000Z");
    const mail = renderWelcomeTestEmail(settingsOf(), "he", now);
    expect(mail.subject).toBe("[בדיקה] ברוך הבא למועדון משקאת");
    const text = plain(mail.text);
    expect(text).toContain("נקודה על כל ₪100");
    expect(text).toContain("כל נקודה שווה ₪5");
    expect(text).toContain("על כל 5 כוסות — הכוס ה־6 במתנה");
    expect(text).toContain(`המתנה שלך: 10% הנחה — לקנייה הראשונה (בהזמנה מעל ₪50): ${SAMPLE_WELCOME_CODE}`);
    // 30 days from today.
    expect(text).toContain("בתוקף עד 2.1.2027");
  });

  it("welcome gift off → no code in the test copy either", () => {
    const mail = renderWelcomeTestEmail(settingsOf({ welcomeCouponEnabled: false }), "he", new Date());
    expect(mail.text).not.toContain(SAMPLE_WELCOME_CODE);
    expect(mail.html).not.toContain("data-coupon");
  });

  it("in the chosen language, subject marked as a test", () => {
    expect(renderWelcomeTestEmail(settingsOf(), "ar", new Date()).subject).toBe("[اختبار] أهلًا بكم في نادي مشكاة");
    expect(renderWelcomeTestEmail(settingsOf(), "en", new Date()).subject).toBe("[Test] Welcome to the Mishkat Club");
  });

  it("the route: reads the saved settings, sends in the chosen language, writes nothing", async () => {
    storedSettings = { ...LIVE, coffeeAutoEnabled: true };
    const req = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as never;
    const res = await testEmailRoute(req({ to: "qa@example.com", locale: "en" }));
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "qa@example.com", kind: "test", subject: "[Test] Welcome to the Mishkat Club" });
    expect(sent[0].text).toContain("Hot drinks in your orders are added to the card automatically.");
    expect(sent[0].text).toContain(SAMPLE_WELCOME_CODE);
    expect(writes).toEqual([]);
    // No language / an unknown one → Hebrew.
    await testEmailRoute(req({ to: "qa@example.com", locale: "fr" }));
    expect(sent[1].subject).toBe("[בדיקה] ברוך הבא למועדון משקאת");
    expect((await testEmailRoute(req({ to: "nope" }))).status).toBe(400);
  });
});

describe("Admin test card", () => {
  const card = readFileSync(resolve(process.cwd(), "src/features/admin/club-admin.tsx"), "utf8");

  it("has a language picker sent with the test", () => {
    expect(card).toContain("data-test-email-locale");
    expect(card).toContain("sendLoyaltyTestEmail({ to: testEmail.trim(), locale: testLocale })");
    for (const opt of ['value="he" lang="he" dir="rtl"', 'value="ar" lang="ar" dir="rtl"', 'value="en" lang="en" dir="ltr"']) expect(card).toContain(opt);
  });

  it("new and changed texts in he / ar / en", () => {
    for (const lang of ["he", "ar", "en"] as const) {
      const dict = (adminTranslations as Record<string, Record<string, string>>)[lang];
      expect(dict["admin.club.testEmail.language"], lang).toBeTruthy();
      expect(dict["admin.club.testEmail.hint"], lang).toBeTruthy();
    }
    const he = (adminTranslations as Record<string, Record<string, string>>).he;
    expect(he["admin.club.testEmail.hint"]).toContain("קוד דוגמה");
  });
});
