import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { kitchenTicketHtml } from "@/lib/orders/kitchen-ticket";
import { receiptPaymentLine } from "@/lib/orders/payment-label";
import { buildReceiptModelFromFirestoreOrder, buildReceiptModelFromOrder } from "@/lib/print-jobs/receipt-model";
import type { Order } from "@/types";
import type { FirestoreOrder } from "@/types/firestore";

/** An order placed on the site, paid on pickup. */
function order(partial: Partial<Order> = {}): Order {
  return {
    id: "o1",
    orderNumber: "MC-1",
    customerId: "c",
    customerName: "דנה",
    items: [{ productId: "p1", productName: "קפה", quantity: 1, price: 45 }],
    total: 45,
    status: "pending",
    paymentStatus: "pending",
    paymentMethod: "cash",
    orderType: "pickup",
    locale: "he",
    createdAt: "2026-12-16T11:00:00+02:00",
    ...partial,
  } as Order;
}

const LOCALES = ["he", "ar", "en"] as const;
const COLLECT = {
  he: "לא שולם — לגבות ₪45.00",
  ar: "غير مدفوع — يُحصَّل ₪45.00",
  en: "Not paid — collect ₪45.00",
};

describe("how an unpaid order will be paid, on paper", () => {
  it("pickup from the site: cash; delivery: cash or card", () => {
    const cash = { he: "מזומן", ar: "نقدًا", en: "Cash" };
    const either = { he: "מזומן/כרטיס", ar: "نقدًا/بطاقة", en: "Cash/Card" };
    for (const locale of LOCALES) {
      expect(receiptPaymentLine(order(), locale)).toBe(`${COLLECT[locale]} · ${cash[locale]}`);
      expect(receiptPaymentLine(order({ orderType: "delivery" }), locale)).toBe(`${COLLECT[locale]} · ${either[locale]}`);
    }
  });

  it("nothing added when nobody chose: table, waiter's pickup, site card, old order without a type", () => {
    for (const locale of LOCALES) {
      for (const partial of [
        { orderType: "dine_in", tableArea: "inside", tableNumber: 3 },
        { source: "waiter" },
        { paymentMethod: "card", paymentProvider: "HYP" },
        { orderType: undefined },
      ] as Partial<Order>[]) {
        expect(receiptPaymentLine(order(partial), locale)).toBe(COLLECT[locale]);
      }
    }
    expect(receiptPaymentLine(order({ total: 0 }), "he")).toBe("לא שולם — לגבות ₪0.00");
  });

  it("paid orders keep how they were paid", () => {
    expect(receiptPaymentLine(order({ paymentStatus: "paid", paidVia: "counter_card" }), "he")).toBe("שולם · אשראי בקופה");
  });

  it("the receipt built from the stored order knows a waiter entered it", () => {
    const stored = { ...order({ source: "waiter" }) } as unknown as FirestoreOrder;
    expect(buildReceiptModelFromFirestoreOrder(stored, order().createdAt).paymentLabel).toBe(COLLECT.he);
    const site = { ...order() } as unknown as FirestoreOrder;
    expect(buildReceiptModelFromFirestoreOrder(site, order().createdAt).paymentLabel).toBe(`${COLLECT.he} · מזומן`);
  });

  it("the kitchen ticket: same line; 'to pay' only while not paid", () => {
    const unpaid = kitchenTicketHtml(order());
    expect(unpaid).toContain(`${COLLECT.he} · מזומן`);
    expect(unpaid).toContain(">סה״כ לתשלום<");
    const paid = kitchenTicketHtml(order({ paymentStatus: "paid", paidVia: "cash_counter" }));
    expect(paid).toContain(">סה״כ<");
    expect(paid).not.toContain("סה״כ לתשלום");
  });
});

// The café PC prints with Segoe UI Bold 36px in a 528px line, and squeezes what is longer.
const FONT = "C:/Windows/Fonts/segoeuib.ttf";
describe.skipIf(!existsSync(FONT))("the line stays readable on the printer", () => {
  it("is never squeezed below 75% of its width, up to ₪1,000+", async () => {
    const { createCanvas, GlobalFonts } = await import("@napi-rs/canvas");
    GlobalFonts.registerFromPath(FONT, "ReceiptWidthTest");
    const ctx = createCanvas(10, 10).getContext("2d");
    ctx.font = 'bold 36px "ReceiptWidthTest"';
    for (const locale of LOCALES) {
      for (const orderType of ["pickup", "delivery"] as const) {
        const { paymentLabel } = buildReceiptModelFromOrder(order({ orderType, total: 1245, locale }));
        expect(528 / ctx.measureText(paymentLabel).width).toBeGreaterThan(0.75);
      }
    }
  });
});
