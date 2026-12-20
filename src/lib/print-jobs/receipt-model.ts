import { calculateLineTotal } from "@/lib/product-builder/engine";
import { PRINT_LOCALES, type PrintLocale, type ReceiptItemLine, type ReceiptModel } from "@/lib/print-jobs/types";
import { parsePrintLocale } from "@/lib/print-jobs/ids";
import { tableDisplayName } from "@/lib/fulfillment/settings";
import { BUSINESS_TIMEZONE } from "@/lib/orders/status";
import type { FirestoreOrder, FirestoreOrderItem } from "@/types/firestore";
import type { Order, OrderItem } from "@/types";
import { receiptPaymentLine } from "@/lib/orders/payment-label";

const COPY: Record<
  PrintLocale,
  {
    brand: string;
    brandSecondary: string;
    headline: string;
    cash: string;
    card: string;
    pickup: string;
    delivery: string;
    paymentUnknown: string;
  }
> = {
  ar: {
    brand: "مشكاة",
    brandSecondary: "MISHKAT CAFE",
    headline: "طلب جديد",
    cash: "نقداً",
    card: "بطاقة",
    pickup: "استلام ذاتي",
    delivery: "توصيل",
    paymentUnknown: "غير محدد",
  },
  he: {
    brand: "MISHKAT CAFE",
    brandSecondary: "משקאת",
    headline: "הזמנה חדשה",
    cash: "מזומן",
    card: "כרטיס",
    pickup: "איסוף עצמי",
    delivery: "משלוח",
    paymentUnknown: "לא צוין",
  },
  en: {
    brand: "MISHKAT CAFE",
    brandSecondary: "مشكاة",
    headline: "NEW ORDER",
    cash: "Cash",
    card: "Card",
    pickup: "Pickup",
    delivery: "Delivery",
    paymentUnknown: "Unspecified",
  },
};

const NOTE_NOISE =
  /^(איסוף עצמי|استلام ذاتي|pickup from the store|pickup only|الطلبات للاستلام)/i;
const PHONE_NOISE = /^(טלפון|الهاتف|phone)\s*:/i;

function localeTags(locale: PrintLocale): string {
  if (locale === "he") return "he-IL";
  if (locale === "en") return "en-GB";
  return "ar-IL";
}

export function paymentMethodLabel(method: string | undefined, locale: PrintLocale): string {
  const copy = COPY[locale];
  const key = (method || "").trim().toLowerCase();
  if (key === "cash" || key === "מזומן" || key === "نقداً") return copy.cash;
  if (key === "card" || key === "כרטיס" || key === "بطاقة") return copy.card;
  return method?.trim() || copy.paymentUnknown;
}

export function pickupLabel(locale: PrintLocale): string {
  return COPY[locale].pickup;
}

export function fulfillmentLabel(
  locale: PrintLocale,
  orderType?: "pickup" | "delivery" | "dine_in"
): string {
  return orderType === "delivery" ? COPY[locale].delivery : COPY[locale].pickup;
}

export function formatMoney(amount: number): string {
  return `${amount.toFixed(2)} ₪`;
}

/**
 * Date and 24-hour time of an order on the café's clock (Asia/Jerusalem). The receipt is built
 * on the server, whose clock is UTC — never read the server's own hours or date.
 */
export function formatReceiptDateParts(
  iso: string,
  locale: PrintLocale
): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { date: iso, time: "" };
  }
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: BUSINESS_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const time = `${get("hour")}:${get("minute")}`;
  try {
    const date = new Intl.DateTimeFormat(localeTags(locale), {
      timeZone: BUSINESS_TIMEZONE,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(d);
    return { date, time };
  } catch {
    return { date: `${get("day")}/${get("month")}/${get("year")}`, time };
  }
}

function displayOrderNumber(orderNumber: string): string {
  const trimmed = orderNumber.trim();
  if (!trimmed) return "";
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}

function customerNotes(raw: string | undefined, phone?: string): string | undefined {
  if (!raw?.trim()) return undefined;
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !NOTE_NOISE.test(line))
    .filter((line) => !PHONE_NOISE.test(line))
    .filter((line) => !phone || !line.includes(phone));
  return lines.length ? lines.join("\n") : undefined;
}

/** The lines the checkout adds under the customer's note, in its three languages. */
const DELIVERY_LINES = new Set(["משלוח", "توصيل", "delivery"]);

/**
 * Only what the customer wrote: the order notes also hold lines the checkout adds at the end
 * ("משלוח" + "כתובת: …", or "… · שולחן 3 · פנים"), which agent 1.1.0 prints in their own place.
 * Found by the order's own address / table, so a changed label on the site does not matter.
 */
function customerNoteOnly(notes: string | undefined, added: { address?: string; tables?: string[] }): string {
  let lines = (notes ?? "").split("\n").filter(Boolean);
  const address = added.address?.split(/\r?\n/)[0]?.trim();
  if (address) {
    const at = lines.findLastIndex((line) => line.endsWith(`: ${address}`));
    if (at >= 0) lines = lines.slice(0, at);
    if (DELIVERY_LINES.has(lines.at(-1)?.toLowerCase() ?? "")) lines.pop();
  }
  const last = lines.at(-1);
  if (last && added.tables?.some((table) => last.endsWith(` · ${table}`))) lines.pop();
  return lines.join("\n");
}

function mapItem(item: OrderItem | FirestoreOrderItem): ReceiptItemLine {
  const modifiers = (item.modifiers ?? []).map((mod) => {
    const qty = mod.quantity > 1 ? `${mod.quantity} × ` : "";
    const group = mod.groupName?.trim();
    const name = mod.optionName?.trim() || "";
    const label = group && name && !name.includes(group) ? `${group}: ${qty}${name}` : `${qty}${name}`;
    return { label: label.trim() };
  });

  const extras = [
    item.notes?.trim(),
    ...(item.kitchenNotes ?? []).map((n) => n.trim()).filter(Boolean),
  ].filter((value): value is string => Boolean(value));

  return {
    quantity: item.quantity,
    name: "bundle" in item && item.bundle?.name ? `${item.productName} (${item.bundle.name})` : item.productName,
    lineTotal: calculateLineTotal(item.price, item.quantity),
    modifiers,
    notes: extras.length ? extras.join(" · ") : undefined,
  };
}

type OrderLike = {
  orderNumber: string;
  customerName: string;
  customerPhone?: string;
  items: Array<OrderItem | FirestoreOrderItem>;
  notes?: string;
  total: number;
  subtotal?: number;
  discount?: number;
  /** Club points paid with (₪): printed inside the discount line (the printer agent knows no other field). */
  pointsDiscount?: number;
  /** Coffee card's free cups (₪): also inside the discount line. */
  coffeeDiscount?: number;
  paymentMethod?: string;
  /** Payment state: the receipt says "Paid · …" or "Not paid — collect ₪X" (fields read as is). */
  paymentStatus?: Order["paymentStatus"];
  paymentProvider?: string;
  paidVia?: Order["paidVia"];
  /** "waiter": staff entered it, so no payment method was chosen. */
  source?: Order["source"];
  status?: Order["status"];
  isTestOrder?: boolean;
  locale?: string;
  createdAt: string;
  orderType?: "pickup" | "delivery" | "dine_in";
  tableArea?: "inside" | "outside";
  tableNumber?: number;
  deliveryAddress?: string;
  /** "HH:MM" chosen pickup time. */
  pickupTime?: string;
  deliveryZoneName?: string;
};

export function buildReceiptModelFromOrder(
  order: OrderLike,
  localeOverride?: PrintLocale
): ReceiptModel {
  const locale = localeOverride ?? parsePrintLocale(order.locale);
  const copy = COPY[locale];
  const { date, time } = formatReceiptDateParts(order.createdAt, locale);
  const allOff =
    Math.round(((Number(order.discount) || 0) + (Number(order.pointsDiscount) || 0) + (Number(order.coffeeDiscount) || 0)) * 100) / 100;
  const discount = allOff > 0 ? allOff : undefined;
  const subtotal = discount && order.subtotal && order.subtotal > 0 ? order.subtotal : undefined;
  const isDelivery = order.orderType === "delivery";
  // Dine-in: "שולחן 3 · פנים" on the fulfillment line the printer agent already prints (no agent update).
  const table =
    order.orderType === "dine_in" && order.tableArea && order.tableNumber
      ? tableDisplayName({ area: order.tableArea, number: order.tableNumber }, locale)
      : null;
  const pickupTime = !isDelivery && !table ? order.pickupTime?.trim() : undefined;
  const address = isDelivery ? order.deliveryAddress?.trim() || undefined : undefined;
  const zone = isDelivery ? order.deliveryZoneName?.trim() || undefined : undefined;
  const notes = customerNotes(order.notes, order.customerPhone);

  return {
    locale,
    brand: copy.brand,
    brandSecondary: copy.brandSecondary,
    headline: copy.headline,
    orderNumber: displayOrderNumber(order.orderNumber),
    date,
    time,
    customerName: order.customerName,
    customerPhone: order.customerPhone?.trim() || undefined,
    items: (order.items ?? []).map(mapItem),
    notes,
    subtotal,
    discount,
    total: order.total,
    // "Paid · Cash at the counter" / "Not paid — collect ₪45.00 · Cash": the field the agent already prints
    // under "Payment:" (no agent update). Without a payment state: the method, as before.
    paymentLabel: receiptPaymentLine({ ...order, paymentStatus: order.paymentStatus ?? "pending", status: order.status ?? "pending" }, locale) || paymentMethodLabel(order.paymentMethod, locale),
    // Time and area ride on fields the printer agent already prints (no agent update needed).
    pickupLabel: table
      ? table
      : pickupTime
        ? `${fulfillmentLabel(locale, order.orderType)} · ${pickupTime}`
        : fulfillmentLabel(locale, order.orderType),
    orderType: isDelivery ? "delivery" : table ? "dine_in" : "pickup",
    deliveryAddress: address && zone ? `${zone} — ${address}` : address ?? zone,
    // For print agent 1.1.0 and up (older ones ignore these).
    ...(isDelivery ? { deliveryCity: zone, deliveryStreet: address, customerNote: customerNoteOnly(notes, { address }) } : {}),
    ...(table && order.tableArea && order.tableNumber
      ? {
          customerNote: customerNoteOnly(notes, {
            tables: PRINT_LOCALES.map((l) => tableDisplayName({ area: order.tableArea!, number: order.tableNumber! }, l)),
          }),
        }
      : {}),
    createdTime: time,
  };
}

export function buildReceiptModelFromFirestoreOrder(
  data: FirestoreOrder,
  createdAtIso: string,
  localeOverride?: PrintLocale
): ReceiptModel {
  return buildReceiptModelFromOrder(
    {
      orderNumber: data.orderNumber,
      customerName: data.customerName,
      customerPhone: data.customerPhone,
      items: data.items,
      notes: data.notes,
      total: data.total,
      subtotal: data.subtotal,
      discount: data.discount,
      pointsDiscount: data.pointsDiscount,
      coffeeDiscount: data.coffeeDiscount,
      paymentMethod: data.paymentMethod,
      paymentStatus: data.paymentStatus as Order["paymentStatus"],
      paymentProvider: data.paymentProvider,
      paidVia: data.paidVia,
      source: data.source,
      status: data.status as Order["status"],
      isTestOrder: data.isTestOrder,
      locale: data.locale,
      createdAt: createdAtIso,
      orderType: data.orderType,
      tableArea: data.tableArea,
      tableNumber: data.tableNumber,
      deliveryAddress: data.deliveryAddress,
      pickupTime: data.pickupTime,
      deliveryZoneName: data.deliveryZoneName,
    },
    localeOverride
  );
}

export function buildReceiptModelFromDomainOrder(
  order: Order,
  localeOverride?: PrintLocale
): ReceiptModel {
  return buildReceiptModelFromOrder(order, localeOverride);
}

export function receiptCopy(locale: PrintLocale) {
  return COPY[locale];
}

/** Labels used by the raster renderer (not product data). */
export function receiptUiLabels(locale: PrintLocale) {
  if (locale === "he") {
    return {
      customer: "לקוח",
      phone: "טלפון",
      items: "פריטים",
      notes: "הערות",
      total: "סה״כ",
      payment: "תשלום",
      createdAt: "נוצר בשעה",
      date: "תאריך",
      time: "שעה",
      testBanner: "הדפסת בדיקה",
      discount: "הנחה",
      subtotal: "ביניים",
    };
  }
  if (locale === "en") {
    return {
      customer: "Customer",
      phone: "Phone",
      items: "ITEMS",
      notes: "Notes",
      total: "TOTAL",
      payment: "Payment",
      createdAt: "Order created at",
      date: "Date",
      time: "Time",
      testBanner: "TEST PRINT",
      discount: "Discount",
      subtotal: "Subtotal",
    };
  }
  return {
    customer: "الزبون",
    phone: "الهاتف",
    items: "الأصناف",
    notes: "ملاحظات",
    total: "المجموع",
    payment: "طريقة الدفع",
    createdAt: "وقت الطلب",
    date: "التاريخ",
    time: "الوقت",
    testBanner: "طباعة تجريبية",
    discount: "خصم",
    subtotal: "المجموع الفرعي",
  };
}
