import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildReceiptModelFromOrder } from "@/lib/print-jobs/receipt-model";
import { wrapLines, renderReceiptRaster } from "../printer-agent-standalone/src/receipt-raster";
import type { ReceiptModel as AgentReceipt } from "../printer-agent-standalone/src/types";

/**
 * fix/printer-agent-delivery-receipt: print agent 1.1.0 prints a delivery with its address and a table
 * as a table. Agent 1.0.0 stays in the shop until it is replaced: what it prints must not change.
 */

const PHONE = "0521234567";
const base = {
  orderNumber: "MC-2026-K3X9ZQ1A",
  customerName: "דנה",
  customerPhone: PHONE,
  items: [{ productId: "p", productName: "לאטה", quantity: 1, price: 45 }],
  total: 45,
  paymentMethod: "cash",
  createdAt: "2026-12-20T10:00:00.000Z",
};
const L = {
  he: { phone: "טלפון", delivery: "משלוח", address: "כתובת", dineIn: "בשולחן", table: "שולחן 3 · פנים", note: "להתקשר לפני", pickup: "איסוף עצמי מהעסק" },
  ar: { phone: "الهاتف", delivery: "توصيل", address: "العنوان", dineIn: "على الطاولة", table: "طاولة 3 · داخل", note: "اتصلوا قبل الوصول", pickup: "استلام ذاتي من المحل" },
  en: { phone: "Phone", delivery: "Delivery", address: "Address", dineIn: "At the table", table: "Table 3 · Inside", note: "Call first", pickup: "Pickup from the store" },
} as const;
const LOCALES = ["he", "ar", "en"] as const;
const STREET = "רחוב הזית 4";

/** As the checkout writes the notes. */
const delivery = (l: keyof typeof L, note: string = L[l].note) =>
  buildReceiptModelFromOrder({
    ...base,
    locale: l,
    orderType: "delivery",
    deliveryZoneName: "עין מאהל",
    deliveryAddress: STREET,
    notes: [note, `${L[l].phone}: ${PHONE}`, L[l].delivery, `${L[l].address}: ${STREET}`].filter(Boolean).join("\n"),
  });
const table = (l: keyof typeof L, note: string = L[l].note) =>
  buildReceiptModelFromOrder({
    ...base,
    locale: l,
    orderType: "dine_in",
    tableArea: "inside",
    tableNumber: 3,
    notes: [note, `${L[l].dineIn} · ${L[l].table}`].filter(Boolean).join("\n"),
  });

describe("what the server sends", () => {
  it.each(LOCALES)("delivery (%s): type, city, street and only the customer's own note", (l) => {
    expect(delivery(l)).toMatchObject({ orderType: "delivery", deliveryCity: "עין מאהל", deliveryStreet: STREET, customerNote: L[l].note, customerPhone: PHONE });
    expect(delivery(l, "").customerNote).toBe("");
  });

  it.each(LOCALES)("table (%s): its own type, the table's name, no table line in the note", (l) => {
    expect(table(l)).toMatchObject({ orderType: "dine_in", pickupLabel: L[l].table, customerNote: L[l].note });
    expect(table(l, "").customerNote).toBe("");
  });

  it("pickup: nothing new", () => {
    const pickup = buildReceiptModelFromOrder({ ...base, locale: "he", orderType: "pickup", pickupTime: "12:30", notes: `בלי סוכר\n${L.he.pickup}` });
    expect(pickup).toMatchObject({ orderType: "pickup", pickupLabel: "איסוף עצמי · 12:30", notes: "בלי סוכר" });
    for (const key of ["customerNote", "deliveryCity", "deliveryStreet"]) expect(pickup).not.toHaveProperty(key);
  });

  it("a customer who writes the word delivery or the address keeps their note", () => {
    expect(delivery("he", `משלוח\nלא לצלצל ב${STREET}`).customerNote).toBe(`משלוח\nלא לצלצל ב${STREET}`);
  });

  it("agent 1.0.0: the fields it prints are as before, with the address still in the notes", () => {
    for (const l of LOCALES) {
      expect(delivery(l).pickupLabel).toBe({ he: "משלוח", ar: "توصيل", en: "Delivery" }[l]);
      expect(delivery(l).notes).toBe(`${L[l].note}\n${L[l].delivery}\n${L[l].address}: ${STREET}`);
      expect(table(l).notes).toBe(`${L[l].note}\n${L[l].dineIn} · ${L[l].table}`);
    }
  });
});

describe("agent 1.1.0", () => {
  it("long text goes over lines instead of being squeezed; nothing is lost", () => {
    const measure = (s: string) => s.length;
    expect(wrapLines("aa bb cc\n\ndd", 5, measure)).toEqual(["aa bb", "cc", "dd"]);
    expect(wrapLines("a abcdefgh i", 4, measure)).toEqual(["a", "abcd", "efgh", "i"]);
  });

  it("the paper: a table is shorter than a pickup, a delivery longer; an older server still prints", async () => {
    const height = async (model: unknown) => (await renderReceiptRaster(model as AgentReceipt)).height;
    const plain = { ...base, locale: "he" };
    const pickup = await height(buildReceiptModelFromOrder({ ...plain, orderType: "pickup" }));
    expect(await height(table("he", ""))).toBeLessThan(pickup);
    expect(await height(delivery("he", ""))).toBeGreaterThan(pickup);
    expect(await height({ ...buildReceiptModelFromOrder({ ...plain, orderType: "pickup" }), orderType: undefined })).toBe(pickup);
  }, 20_000);

  it("one version everywhere", () => {
    const version = JSON.parse(readFileSync("printer-agent-standalone/package.json", "utf8")).version;
    expect(version).toBe("1.1.0");
    expect(readFileSync("printer-agent-standalone/src/index.ts", "utf8")).toContain(`const VERSION = "${version}";`);
  });
});
