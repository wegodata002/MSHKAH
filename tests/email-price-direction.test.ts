import { describe, expect, it } from "vitest";
import { formatEmailPrice, isolateEmailAmount } from "@/lib/email/price";
import { renderNewOrderEmail, renderOrderUpdatedEmail, renderOverdueOrderEmail, type OrderEmailBase } from "@/lib/email/templates";
import { renderCustomerPaymentSuccessEmail } from "@/lib/email/customer-payment-templates";
import { emailIls, formatClubDate, renderClubWelcomeEmail, welcomeGiftLine } from "@/lib/email/loyalty-templates";
import { computeSignificantOrderChanges } from "@/lib/email/significant-diff";

const LRI = String.fromCharCode(0x2066);
const PDI = String.fromCharCode(0x2069);
const SPAN = (v: string) => `<span dir="ltr" style="unicode-bidi:isolate;white-space:nowrap;">${v}</span>`;

const order: OrderEmailBase = {
  orderId: "o1",
  orderNumber: "1042",
  createdAt: "2026-12-01T09:30:00.000Z",
  customerName: "דנה",
  items: [
    { productName: "Iced latte", quantity: 1, price: 18 },
    { productName: "Croissant", quantity: 2, price: 12.5 },
  ],
  total: 43,
  paymentMethod: "card",
  paymentStatus: "paid",
  orderType: "pickup",
  status: "new",
  viewUrl: "https://example.com/admin/orders/o1",
};

/** "<digits> ₪" not preceded by a digit or by the LRI mark: an amount left unprotected. */
const UNISOLATED = new RegExp(`(?<![\\d${LRI}])\\d+\\.\\d{2} ₪`, "g");

/**
 * Amounts in an email body outside the LTR span. The subject is repeated in <title> / the preheader
 * with the LRI marks, which also keep it in order.
 */
function bareAmounts(html: string): string[] {
  const withoutSpans = html.split(/<span dir="ltr" style="unicode-bidi:isolate;white-space:nowrap;">[^<]*<\/span>/).join("");
  return withoutSpans.match(UNISOLATED) ?? [];
}

describe("formatEmailPrice", () => {
  it("HTML: '18.00 ₪' inside an LTR, isolated span; text: between LTR-isolate marks", () => {
    expect(formatEmailPrice(18)).toBe(SPAN("18.00 ₪"));
    expect(formatEmailPrice(12.5, "text")).toBe(`${LRI}12.50 ₪${PDI}`);
    expect(isolateEmailAmount("₪15")).toBe(`${LRI}₪15${PDI}`);
  });
});

describe("customer payment email (he / ar / en)", () => {
  it.each(["he", "ar", "en"] as const)("%s: item lines and the total in the span, the text part isolated", (locale) => {
    const mail = renderCustomerPaymentSuccessEmail(order, locale, "https://example.com/track");
    expect(mail.html).toContain(SPAN("18.00 ₪"));
    expect(mail.html).toContain(SPAN("25.00 ₪"));
    expect(mail.html).toContain(SPAN("43.00 ₪"));
    expect(bareAmounts(mail.html)).toEqual([]);
    expect(mail.text).toContain(`${LRI}18.00 ₪${PDI}`);
    expect(mail.text).toContain(`${LRI}43.00 ₪${PDI}`);
    expect(mail.text.match(UNISOLATED)).toBeNull();
  });
});

describe("staff emails", () => {
  it("new order: the subject, the body and the text part", () => {
    const mail = renderNewOrderEmail(order);
    expect(mail.subject).toBe(`הזמנה חדשה שולמה באשראי — #1042 — ${LRI}43.00 ₪${PDI}`);
    expect(bareAmounts(mail.html)).toEqual([]);
    expect(mail.html).toContain(SPAN("43.00 ₪"));
    expect(mail.text).toContain(`סה״כ: ${LRI}43.00 ₪${PDI}`);
  });

  it("overdue (Arabic): the amount is a span, not escaped markup", () => {
    const mail = renderOverdueOrderEmail({ orderNumber: "1042", statusLabel: "جديد", waitLabel: "25 دقيقة", total: 43, customerName: "x", createdAt: order.createdAt, viewUrl: order.viewUrl });
    expect(mail.html).toContain(`<strong>المبلغ:</strong> ${SPAN("43.00 ₪")}`);
    expect(mail.html).not.toContain("&lt;span");
    expect(mail.text).toContain(`${LRI}43.00 ₪${PDI}`);
  });

  it("order updated: the item lines in the span; the change line keeps its old text (its fingerprint stops repeat emails)", () => {
    const changes = computeSignificantOrderChanges({ ...order, total: 43 } as never, { ...order, total: 55.5 } as never);
    expect(changes.find((c) => c.label === "סה״כ")).toMatchObject({ before: "₪43.00", after: "₪55.50" });
    const mail = renderOrderUpdatedEmail({ ...order, total: 55.5, changes });
    expect(bareAmounts(mail.html)).toEqual([]);
  });
});

describe("club emails", () => {
  it("'₪15' kept in order: isolated in the HTML and the text (Arabic drew it '15₪')", () => {
    expect(emailIls(15)).toBe(`${LRI}₪15${PDI}`);
    expect(emailIls(0.5)).toBe(`${LRI}₪0.50${PDI}`);
    const ar = renderClubWelcomeEmail({ memberNumber: "M-1", earn: { spendIls: 15, points: 1 }, pointValueIls: 0.5, accountUrl: "https://x", showMarketingConsent: false, locale: "ar" });
    expect(ar.html).toContain(`نقطة على كل ${LRI}₪15${PDI}`);
    expect(ar.text).toContain(`نقطة على كل ${LRI}₪15${PDI}`);
    expect(ar.html).toContain(`كل نقطة تساوي ${LRI}₪0.50${PDI}`);
    expect(welcomeGiftLine({ type: "fixed", value: 15, minOrder: 50 }, "ar")).toContain(`${LRI}₪50${PDI}`);
  });

  it("no '₪' left unisolated in the club welcome email, in any language", () => {
    for (const locale of ["he", "ar", "en"] as const) {
      const mail = renderClubWelcomeEmail({
        memberNumber: "M-1",
        earn: { spendIls: 100, points: 5 },
        pointValueIls: 0.5,
        accountUrl: "https://x",
        showMarketingConsent: false,
        locale,
        coupon: { code: "W", terms: { type: "fixed", value: 15, minOrder: 50 }, expiresAt: "2026-12-31T00:00:00.000Z" },
      });
      for (const part of [mail.html, mail.text]) {
        expect(part.match(/₪[\d.]+/g)?.length, locale).toBeGreaterThan(0);
        expect(part).not.toMatch(/(^|[^\u2066])₪\d/);
      }
    }
  });
});

describe("club email date in Arabic", () => {
  const RLM = String.fromCharCode(0x200f);

  it("no right-to-left marks inside the date (they turned 31/12/2026 into 312026/12/)", () => {
    const ar = formatClubDate("2026-12-31T10:00:00.000Z", "ar");
    expect(ar).not.toContain(RLM);
    expect(ar).toMatch(/^31\/12\/2026$/);
    expect(formatClubDate("2026-12-31T10:00:00.000Z", "he")).toMatch(/^31\.12\.2026$/);
    expect(formatClubDate("2026-12-31T10:00:00.000Z", "en")).not.toContain(RLM);
  });

  it("the welcome email's 'valid until' carries the clean date in its LTR span", () => {
    const mail = renderClubWelcomeEmail({
      memberNumber: "M-1",
      earn: { spendIls: 100, points: 1 },
      accountUrl: "https://x",
      showMarketingConsent: false,
      locale: "ar",
      coupon: { code: "W", terms: { type: "fixed", value: 15, minOrder: 0 }, expiresAt: "2026-12-31T10:00:00.000Z" },
    });
    expect(mail.html).toContain('<span dir="ltr">31/12/2026</span>');
    expect(mail.html).not.toContain(RLM);
    expect(mail.text).not.toContain(RLM);
  });
});
