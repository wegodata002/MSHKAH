import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@/types";
import { PAY_COPY, payStateOf, payStateText, receiptPaymentLine } from "@/lib/orders/payment-label";
import { isAwaitingSitePayment, shouldPrintSiteCardNow } from "@/lib/orders/payment-state";
import { buildReceiptModelFromOrder } from "@/lib/print-jobs/receipt-model";
import { kitchenTicketHtml } from "@/lib/orders/kitchen-ticket";
import { computeOrderDashboard } from "@/lib/orders/dashboard";
import { decidePickup, newStaffOrders, splitAwaitingSitePayment, toStaffOrder, workIds } from "@/lib/staff/today-orders";
import { UnpaidCardDialog } from "@/components/orders/unpaid-card-dialog";
import { PaymentStateBadge } from "@/components/orders/payment-state-badge";

vi.mock("@/components/providers/locale-provider", () => {
  const t = (key: string, fallback?: string) => fallback ?? key;
  return { useT: () => t, useOptionalT: () => t, useLocale: () => ({ locale: "he", dir: "rtl", t }) };
});

afterEach(cleanup);

const NOW = new Date("2026-12-16T12:00:00+02:00");

function order(partial: Partial<Order> & { id: string }): Order {
  return {
    orderNumber: `MC-2026-${partial.id.toUpperCase()}`,
    customerId: "c",
    customerName: "דנה",
    items: [{ productId: "p1", productName: "קפה", quantity: 1, price: 45 }],
    total: 45,
    status: "received",
    paymentStatus: "pending",
    orderType: "pickup",
    createdAt: "2026-12-16T11:00:00+02:00",
    ...partial,
  } as Order;
}

// A card order on the site the customer did not finish paying.
const siteCard = order({ id: "site1", paymentMethod: "card", paymentProvider: "HYP" });
const cashPickup = order({ id: "cash1", paymentMethod: "cash" });

describe("one payment state, same words everywhere", () => {
  it("states: paid (how), unpaid (collect), site card not paid", () => {
    expect(payStateOf(siteCard)).toEqual({ kind: "siteCard" });
    expect(payStateOf(cashPickup)).toEqual({ kind: "unpaid" });
    expect(payStateOf({ ...siteCard, paymentStatus: "paid" })).toEqual({ kind: "paid", method: "online" });
    expect(payStateOf({ ...siteCard, paymentStatus: "paid", paidVia: "counter_card" })).toEqual({ kind: "paid", method: "counterCard" });
    expect(payStateOf({ ...cashPickup, paymentStatus: "paid", paidVia: "cash_counter" })).toEqual({ kind: "paid", method: "counterCash" });
    expect(payStateOf({ ...siteCard, status: "cancelled" })).toEqual({ kind: "none" });
    // Prepared anyway: work now, still to collect (orange, not the red "don't prepare").
    expect(payStateOf({ ...siteCard, preparedUnpaid: true, status: "preparing" })).toEqual({ kind: "unpaid" });
  });

  it("texts in he / ar / en", () => {
    expect(payStateText({ kind: "paid", method: "counterCash" }, "he", 45)).toBe("שולם · מזומן בקופה");
    expect(payStateText({ kind: "unpaid" }, "he", 45)).toBe("לא שולם — לגבות ₪45.00");
    expect(payStateText({ kind: "siteCard" }, "he", 45)).toBe("אשראי באתר — לא שולם, לא להכין");
    for (const locale of ["he", "ar", "en"] as const) {
      const copy = PAY_COPY[locale];
      expect(payStateText({ kind: "siteCard" }, locale, 45)).toBe(copy.siteCard);
      expect(payStateText({ kind: "unpaid" }, locale, 45)).toContain("₪45.00");
      expect(payStateText({ kind: "paid", method: "online" }, locale, 45)).toContain(copy.method.online);
      expect(copy.awaitingTitle).toContain("{count}");
      expect(copy.awaitingHint.length).toBeGreaterThan(5);
    }
  });

  it("the receipt line: paid how, or collect ₪X (a site card printed anyway says collect)", () => {
    expect(receiptPaymentLine({ ...siteCard, total: 45 }, "he")).toBe("לא שולם — לגבות ₪45.00");
    expect(receiptPaymentLine({ ...siteCard, paymentStatus: "paid", total: 45 }, "en")).toBe(`Paid · ${PAY_COPY.en.method.online}`);
    expect(receiptPaymentLine({ ...cashPickup, paymentStatus: "paid", paidVia: "cash_counter", total: 45 }, "ar")).toContain(
      PAY_COPY.ar.method.counterCash
    );
  });

  it("the receipt model carries the line in the field the agent already prints", () => {
    const model = buildReceiptModelFromOrder({ ...cashPickup, locale: "he" } as never);
    expect(model.paymentLabel).toBe("לא שולם — לגבות ₪45.00");
    const paid = buildReceiptModelFromOrder({ ...cashPickup, paymentStatus: "paid", paidVia: "cash_counter", locale: "en" } as never);
    expect(paid.paymentLabel).toBe(`Paid · ${PAY_COPY.en.method.counterCash}`);
  });

  it("the kitchen ticket has a prominent payment line", () => {
    const unpaid = kitchenTicketHtml(cashPickup);
    expect(unpaid).toContain("data-ticket-pay");
    expect(unpaid).toContain("pay-unpaid");
    const paid = kitchenTicketHtml({ ...siteCard, paymentStatus: "paid" });
    expect(paid).toContain("pay-paid");
  });

  it("the badge: red for a site card not paid, green for paid", () => {
    render(<PaymentStateBadge state={{ kind: "siteCard" }} total={45} />);
    expect(document.querySelector("[data-pay-state='siteCard']")).not.toBeNull();
    cleanup();
    render(<PaymentStateBadge state={{ kind: "paid", method: "counterCard" }} total={45} />);
    expect(document.querySelector("[data-pay-state='paid']")?.className).toContain("emerald");
  });
});

describe("waiting for payment on the site", () => {
  it("only a received site card order not paid and not prepared anyway", () => {
    expect(isAwaitingSitePayment(siteCard)).toBe(true);
    expect(isAwaitingSitePayment({ ...siteCard, preparedUnpaid: true })).toBe(false);
    expect(isAwaitingSitePayment({ ...siteCard, paymentStatus: "paid" })).toBe(false);
    expect(isAwaitingSitePayment({ ...siteCard, status: "preparing" })).toBe(false);
    expect(isAwaitingSitePayment(cashPickup)).toBe(false);
  });

  it("dashboard stage counts leave it out", () => {
    const stats = computeOrderDashboard([siteCard, cashPickup], NOW);
    expect(stats.received).toBe(1);
  });

  it("staff screen: kept apart, not counted as new, joins the work once paid", () => {
    const a = toStaffOrder(siteCard as never)!;
    const b = toStaffOrder(cashPickup as never)!;
    expect(a.awaitingSitePayment).toBe(true);
    expect(a.payState).toEqual({ kind: "siteCard" });
    const { work, awaiting } = splitAwaitingSitePayment([a, b]);
    expect(work.map((o) => o.id)).toEqual(["cash1"]);
    expect(awaiting.map((o) => o.id)).toEqual(["site1"]);
    expect([...workIds([a, b])]).toEqual(["cash1"]);
    expect(newStaffOrders(new Set(), [a, b]).map((o) => o.id)).toEqual(["cash1"]);
    // Paid now: a new order for the staff (it was not in the known work ids).
    const paid = toStaffOrder({ ...siteCard, paymentStatus: "paid" } as never)!;
    expect(newStaffOrders(workIds([a, b]), [paid, b]).map((o) => o.id)).toEqual(["site1"]);
  });

  it("server: 'ready' needs an answer — paid at the counter, or prepare anyway (logged, printed)", () => {
    expect(decidePickup(siteCard as never, "ready", "רנא")).toMatchObject({ ok: false, code: "UNPAID_SITE_CARD" });
    expect(decidePickup(siteCard as never, "ready", "רנא", "card")).toMatchObject({
      ok: true,
      paid: true,
      print: true,
      patch: { status: "ready", paymentStatus: "paid", paidVia: "counter_card" },
    });
    expect(decidePickup(siteCard as never, "ready", "רנא", "prepare")).toMatchObject({
      ok: true,
      paid: false,
      print: true,
      patch: { status: "ready", preparedUnpaid: true },
      log: { action: "prepare_unpaid", by: "רנא" },
    });
    // Prepared anyway already: no second question.
    expect(decidePickup({ ...siteCard, preparedUnpaid: true } as never, "ready", "רנא")).toMatchObject({ ok: true });
    // A cash order: as before.
    expect(decidePickup(cashPickup as never, "ready", "רנא")).toMatchObject({ ok: true });
  });

  it("prints when it becomes work: paid at the counter, or prepared anyway — not when paid on the site", () => {
    expect(shouldPrintSiteCardNow(siteCard)).toBe(false);
    expect(shouldPrintSiteCardNow({ ...siteCard, preparedUnpaid: true })).toBe(true);
    expect(shouldPrintSiteCardNow({ ...siteCard, paymentStatus: "paid", paidInsteadOfCard: true })).toBe(true);
    expect(shouldPrintSiteCardNow({ ...siteCard, paymentStatus: "paid" })).toBe(false); // HYP prints it
    expect(shouldPrintSiteCardNow({ ...siteCard, preparedUnpaid: true, status: "cancelled" })).toBe(false);
    expect(shouldPrintSiteCardNow({ ...cashPickup, preparedUnpaid: true })).toBe(false);
  });
});

describe("the question before moving it", () => {
  it("offers cash / card at the counter, prepare anyway, cancel", () => {
    const onChoose = vi.fn();
    const onCancel = vi.fn();
    render(<UnpaidCardDialog orderNumber="K3X9" total={45} busy={false} onChoose={onChoose} onCancel={onCancel} />);
    expect(document.querySelector("[data-unpaid-card-dialog]")).not.toBeNull();
    fireEvent.click(document.querySelector("[data-choice='prepare']")!);
    expect(onChoose).toHaveBeenCalledWith("prepare");
    fireEvent.click(document.querySelector("[data-choice='cash']")!);
    expect(onChoose).toHaveBeenCalledWith("cash");
    fireEvent.click(screen.getByText(PAY_COPY.he.ask.cancel));
    expect(onCancel).toHaveBeenCalled();
  });
});
