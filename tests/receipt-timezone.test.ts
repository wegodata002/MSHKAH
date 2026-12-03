import { describe, expect, it } from "vitest";
import {
  buildReceiptModelFromOrder,
  formatReceiptDateParts,
} from "@/lib/print-jobs/receipt-model";
import { formatTicketDate, kitchenTicketHtml } from "@/lib/orders/kitchen-ticket";
import { buildAsciiTestPayload } from "@/lib/printer/test-payloads";
import {
  formatDateHe,
  renderCriticalCheckoutFailureEmail,
  renderNewOrderEmail,
} from "@/lib/email/templates";
import type { Order } from "@/types";

// The receipt is built on the server (UTC) and printed in the café (Asia/Jerusalem):
// every printed date and time must be the café's, whatever the machine's own zone is.

const WINTER = "2026-12-03T10:00:00Z"; // UTC+2 → 12:00
const SUMMER = "2026-07-15T10:00:00Z"; // UTC+3 → 13:00
const LATE_NIGHT = "2026-12-03T23:30:00Z"; // → 01:30 on 04/12

const ticketOrder = {
  id: "o1",
  orderNumber: "MC-1",
  customerName: "Test",
  customerPhone: "0500000000",
  items: [],
  total: 0,
  subtotal: 0,
  status: "received",
  orderType: "pickup",
  paymentMethod: "cash",
  locale: "he",
} as unknown as Order;

describe("receipt date and time — Asia/Jerusalem", () => {
  it("winter 10:00Z prints 12:00", () => {
    for (const locale of ["he", "ar", "en"] as const) {
      expect(formatReceiptDateParts(WINTER, locale).time).toBe("12:00");
    }
  });

  it("summer 10:00Z prints 13:00", () => {
    for (const locale of ["he", "ar", "en"] as const) {
      expect(formatReceiptDateParts(SUMMER, locale).time).toBe("13:00");
    }
  });

  it("23:30Z prints the next day's date, 01:30", () => {
    const he = formatReceiptDateParts(LATE_NIGHT, "he");
    expect(he.time).toBe("01:30");
    expect(he.date).toMatch(/04.12.2026/);
    expect(formatReceiptDateParts(LATE_NIGHT, "en").date).toBe("04/12/2026");
  });

  it("24-hour clock, midnight as 00", () => {
    expect(formatReceiptDateParts("2026-12-03T13:05:00Z", "en").time).toBe("15:05");
    expect(formatReceiptDateParts("2026-12-03T22:07:00Z", "he").time).toBe("00:07");
  });

  it("the receipt model carries the café time in both time lines", () => {
    const model = buildReceiptModelFromOrder({
      orderNumber: "MC-1",
      customerName: "Test",
      customerPhone: "0500000000",
      items: [],
      total: 0,
      subtotal: 0,
      discount: 0,
      paymentMethod: "cash",
      locale: "he",
      createdAt: WINTER,
    } as Parameters<typeof buildReceiptModelFromOrder>[0]);
    expect(model.time).toBe("12:00");
    expect(model.createdTime).toBe("12:00");
  });

  it("a bad date is passed through as before", () => {
    expect(formatReceiptDateParts("not-a-date", "he")).toEqual({ date: "not-a-date", time: "" });
  });
});

describe("kitchen ticket date — Asia/Jerusalem", () => {
  it("winter 12:00, summer 13:00, late night the next day", () => {
    expect(formatTicketDate(WINTER)).toContain("12:00:00");
    expect(formatTicketDate(SUMMER)).toContain("13:00:00");
    const late = formatTicketDate(LATE_NIGHT);
    expect(late).toContain("01:30:00");
    expect(late).toMatch(/4\.12\.2026/);
  });

  it("the ticket HTML shows the café time", () => {
    const html = kitchenTicketHtml({ ...ticketOrder, createdAt: WINTER } as Order);
    expect(html).toContain("12:00:00");
  });
});

describe("printer test page stamp — Asia/Jerusalem", () => {
  it("prints the café time", () => {
    const text = buildAsciiTestPayload(new Date(WINTER)).toString("latin1");
    expect(text).toContain("03/12/2026, 12:00:00");
  });
});

describe("order email date and time — Asia/Jerusalem", () => {
  const order = (createdAt: string) =>
    renderNewOrderEmail({
      orderId: "abc",
      orderNumber: "MC-1",
      createdAt,
      customerName: "A",
      items: [{ productName: "X", quantity: 1, price: 10 }],
      total: 10,
      viewUrl: "https://portal.mishkatcafe.dev/orders?order=abc",
    }).html;

  it("winter 10:00Z → 12:00, summer → 13:00", () => {
    expect(formatDateHe(WINTER)).toEqual({ date: "03.12.2026", time: "12:00" });
    expect(formatDateHe(SUMMER).time).toBe("13:00");
    expect(order(WINTER)).toContain("<strong>שעה:</strong> 12:00");
    expect(order(SUMMER)).toContain("<strong>שעה:</strong> 13:00");
  });

  it("23:30Z → the next day, 01:30", () => {
    expect(formatDateHe(LATE_NIGHT)).toEqual({ date: "04.12.2026", time: "01:30" });
    expect(order(LATE_NIGHT)).toContain("04.12.2026");
  });

  it("the checkout-failure alert uses the café time too", () => {
    const mail = renderCriticalCheckoutFailureEmail({ message: "x", occurredAt: WINTER });
    expect(mail.html).toContain("03.12.2026 12:00");
  });
});
