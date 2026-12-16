import { Timestamp } from "firebase/firestore";
import { toIsoTimestamp } from "@/lib/dates/normalize";
import type { OrderStatus, PaymentStatus } from "@/types";

import type { BusinessType } from "@/types";

export interface FirestoreCategory {
  nameHe: string;
  nameAr: string;
  nameEn: string;
  icon: string;
  imageUrl: string;
  color?: string;
  sortOrder: number;
  active: boolean;
  parentId?: string | null;
  showOnOffers?: boolean;
  freeDelivery?: boolean;
  freeDeliveryMin?: number;
}

export interface FirestoreProduct {
  /** Admin → Sales: written by the server only (see `@/lib/sales/sale-price`). */
  sales?: unknown;
  nameHe: string;
  nameAr: string;
  nameEn: string;
  descriptionHe?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  /** @deprecated legacy single description */
  description?: string;
  categoryId: string;
  subcategoryId?: string | null;
  price: number;
  cost: number;
  profit: number;
  businessType: BusinessType;
  imageUrl: string;
  barcode?: string;
  sku?: string;
  isWeighted?: boolean;
  weighted?: boolean;
  includesVat?: boolean;
  vatIncluded?: boolean;
  available: boolean;
  popular: boolean;
  newProduct: boolean;
  active: boolean;
  sortOrder: number;
  hidden?: boolean;
  isTestProduct?: boolean;
  freeDelivery?: boolean;
  freeDeliveryMin?: number;
  showFullImage?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface FirestoreCustomer {
  name: string;
  phone: string;
  email: string;
  address: string;
  favoriteProducts: string[];
  notes?: string;
  ordersCount: number;
  totalSpending?: number;
  lastOrder: Timestamp | null;
  createdAt: Timestamp;
}

export interface FirestoreOrderItem {
  productId: string;
  productName: string;
  quantity: number;
  price: number;
  basePrice?: number;
  modifiers?: import("@/types/modifier-firestore").FirestoreOrderModifier[];
  notes?: string;
  kitchenNotes?: string[];
  /** A product of a bundle (Admin → Sales → Bundles): which bundle line, its name and price. */
  bundle?: { lineId: string; bundleId: string; name: string; slotId: string; price: number; regularPrice: number };
}

export type FirestoreOrderAlert = {
  status?: "SENDING" | "SENT" | "FAILED";
  sentAt?: Timestamp | null;
  attemptedAt?: Timestamp | null;
  claimedAt?: Timestamp | null;
  failedAt?: Timestamp | null;
  lastAttemptAt?: Timestamp | null;
  lastError?: string;
  messageId?: string;
  attempts?: number;
};

export interface FirestoreOrder {
  orderNumber: string;
  customerId: string;
  customerName: string;
  items: FirestoreOrderItem[];
  status: OrderStatus;
  subtotal: number;
  discount: number;
  /** Normalized coupon code; the server derives the card-payment discount from it. */
  couponCode?: string;
  delivery: number;
  total: number;
  paymentMethod: string;
  paymentStatus?: PaymentStatus;
  paymentProvider?: string;
  paymentTransactionId?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerFullName?: string;
  orderType?: "pickup" | "delivery" | "dine_in";
  /** Dine-in: the table (id as in its QR link) and its area / number when the order was placed. */
  tableId?: string;
  tableArea?: "inside" | "outside";
  tableNumber?: number;
  deliveryAddress?: string;
  deliveryLocationUrl?: string;
  /** Set by POST /api/orders/create (optional on older orders). */
  deliveryZoneId?: string;
  deliveryZoneName?: string;
  /** "HH:MM" chosen pickup time. */
  pickupTime?: string;
  /** Where the money is collected: online (HYP), counter, courier or table. */
  paymentCollection?: "online" | "counter" | "courier" | "table";
  /** "server" when prices and fees were computed by the server. */
  pricedBy?: "server";
  notes: string;
  isTestOrder?: boolean;
  /** UI locale at checkout (ar/he/en). Optional on legacy orders. */
  locale?: "ar" | "he" | "en";
  createdAt: Timestamp;
  receivedAt?: Timestamp | null;
  confirmedAt?: Timestamp | null;
  preparationStartedAt?: Timestamp | null;
  readyAt?: Timestamp | null;
  /** Delivery: left the cafe with the courier (set by the manager, later also by the courier). */
  outForDeliveryAt?: Timestamp | null;
  deliveredAt?: Timestamp | null;
  completedAt?: Timestamp | null;
  cancelledAt?: Timestamp | null;
  paidAt?: Timestamp | null;
  /** Staff member who confirmed a cash payment at the counter. */
  paidBy?: string;
  /** Where an unpaid (cash) order was paid: at the counter, or to the courier in cash / by card. */
  /** Club points paid with (after the coupon) and their value in ₪; `total` is already after them. */
  pointsRedeemed?: number;
  pointsDiscount?: number;
  /** When the points were given back (order cancelled / card payment failed). */
  pointsReleasedAt?: string;
  /** Coffee card: the free cups' value (₪), off the products before the coupon; `total` is already after it. */
  coffeeDiscount?: number;
  /** Coffee card: the free cups (one item per cup). */
  coffeeGift?: import("@/lib/loyalty/coffee-order").OrderCoffeeGift;
  paidVia?: "cash_counter" | "counter_card" | "courier_cash" | "courier_card" | "waiter_cash" | "waiter_card";
  paidInsteadOfCard?: boolean;
  /** A site card order not paid yet that someone chose to prepare anyway. */
  preparedUnpaid?: boolean;
  /** { action, at (Timestamp), by, via?, amount? } — see lib/orders/payment-state. */
  paymentLog?: unknown[];
  duplicateCardPayment?: { paymentId: string; transactionId?: string; amount: number; at: unknown };
  /** Dine-in: who marked it served ("רנא" or "רנא · טאבלט בר"). */
  servedBy?: string;
  /** Entered by a waiter for the guest. */
  createdBy?: string;
  source?: "waiter";
  /** Dine-in: "YYYY-MM-DD" (Jerusalem) the order was placed; the waiter screen lists today's. */
  serviceDate?: string;
  /** Delivery: the courier (staffMembers id) and a copy of the name for the admin. Never sent to the customer. */
  courierId?: string;
  courierName?: string;
  courierAssignedAt?: Timestamp | null;
  /** "YYYY-MM-DD" (Jerusalem) of the assignment: the courier's list shows today's. */
  courierAssignedDate?: string;
  alerts?: {
    receivedCritical?: FirestoreOrderAlert;
    preparingCritical?: FirestoreOrderAlert;
    readyCritical?: FirestoreOrderAlert;
    preparingEscalation?: FirestoreOrderAlert;
    readyEscalation?: FirestoreOrderAlert;
  };
  cancelReason?: string;
  cancelledBy?: string;
  /** Server-managed email notification flags (Admin SDK only). */
  notifications?: {
    newOrderEmail?: {
      status: "SENDING" | "SENT" | "FAILED";
      provider?: "BREVO";
      claimedAt?: Timestamp | null;
      sentAt?: Timestamp | null;
      failedAt?: Timestamp | null;
      lastAttemptAt?: Timestamp | null;
      messageId?: string;
      lastError?: string;
      attempts?: number;
      fingerprint?: string;
    };
    orderUpdatedEmail?: {
      status: "SENDING" | "SENT" | "FAILED";
      provider?: "BREVO";
      claimedAt?: Timestamp | null;
      sentAt?: Timestamp | null;
      failedAt?: Timestamp | null;
      lastAttemptAt?: Timestamp | null;
      messageId?: string;
      lastError?: string;
      attempts?: number;
      fingerprint?: string;
    };
    customerConfirmationEmail?: {
      status: "SENDING" | "SENT" | "FAILED";
      provider?: "BREVO";
      claimedAt?: Timestamp | null;
      sentAt?: Timestamp | null;
      failedAt?: Timestamp | null;
      lastAttemptAt?: Timestamp | null;
      messageId?: string;
      lastError?: string;
      attempts?: number;
    };
    customerFailureEmail?: {
      status: "SENDING" | "SENT" | "FAILED";
      provider?: "BREVO";
      claimedAt?: Timestamp | null;
      sentAt?: Timestamp | null;
      failedAt?: Timestamp | null;
      lastAttemptAt?: Timestamp | null;
      messageId?: string;
      lastError?: string;
      attempts?: number;
    };
    orderCancelledEmail?: {
      status: "SENDING" | "SENT" | "FAILED";
      provider?: "BREVO";
      claimedAt?: Timestamp | null;
      sentAt?: Timestamp | null;
      failedAt?: Timestamp | null;
      lastAttemptAt?: Timestamp | null;
      messageId?: string;
      lastError?: string;
      attempts?: number;
    };
    /** Legacy compatibility — true only after confirmed SENT */
    newOrderEmailSent?: boolean;
    newOrderEmailSentAt?: Timestamp | null;
    newOrderEmailProvider?: string;
    newOrderEmailLastError?: string;
    newOrderEmailFailedAt?: Timestamp | null;
  };
}

export interface FirestoreBanner {
  title: string;
  subtitle: string;
  titleHe?: string;
  titleAr?: string;
  titleEn?: string;
  subtitleHe?: string;
  subtitleAr?: string;
  subtitleEn?: string;
  buttonHe?: string;
  buttonAr?: string;
  buttonEn?: string;
  imageUrl: string;
  mobileImageUrl?: string;
  cta?: string;
  ctaUrl?: string;
  ctaAction?: "none" | "link" | "product" | "category";
  ctaTargetId?: string;
  desktopPositionX?: number;
  desktopPositionY?: number;
  mobilePositionX?: number;
  mobilePositionY?: number;
  desktopZoom?: number;
  mobileZoom?: number;
  active: boolean;
  sortOrder: number;
  startDate?: string;
  endDate?: string;
}

export interface FirestoreUser {
  email: string;
  displayName: string;
  role: "Admin" | "Manager" | "Employee";
  active: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface FirestoreSettings {
  storeName: string;
  /** Arabic / English store name; `storeName` is the Hebrew. */
  storeNameI18n?: { ar?: string; en?: string };
  logoUrl: string;
  storeImageUrl: string;
  /** Admin login page picture (Settings → Branding); empty = the store image. */
  adminLoginImageUrl?: string;
  phone: string;
  address: string;
  /** Arabic / English address; `address` is the Hebrew. */
  addressI18n?: { ar?: string; en?: string };
  /** Legacy free text, kept in sync with openingHours for older readers. */
  hours: string;
  /** Weekly schedule: { sun..sat: { open, from: "HH:MM", to: "HH:MM" } }. */
  openingHours?: Record<string, { open: boolean; from: string; to: string }> | null;
  /** Pickup / delivery / dine-in options. Parsed by normalizeFulfillmentSettings. */
  fulfillment?: unknown;
  currency: string;
  theme: {
    primary: string;
    accent: string;
    background: string;
  };
  /** Short description of the business (footer), one field per language. */
  about?: { he?: string; ar?: string; en?: string };
  /** Optional note under the opening hours (e.g. "Closed on holidays"), one field per language. */
  hoursNote?: { he?: string; ar?: string; en?: string };
  seo?: { title: string; description: string };
  social?: { instagram: string; facebook: string; whatsapp: string };
  mapsUrl?: string;
  faviconUrl?: string;
  showProductThumbnails?: boolean;
  /** Email the owner once per printing outage. */
  printFailureEmail?: boolean;
  updatedAt: Timestamp;
}

export interface FirestoreUiTranslations {
  locale: string;
  strings: Record<string, string>;
  version: number;
  updatedAt?: Timestamp;
}

export type FirestoreDoc<T> = T & { id: string };

export function timestampToIso(value: Timestamp | string | Date | null | undefined | unknown): string {
  return toIsoTimestamp(value) ?? new Date(0).toISOString();
}

export function isoToTimestamp(iso: string): Timestamp {
  return Timestamp.fromDate(new Date(iso));
}

export function nowTimestamp(): Timestamp {
  return Timestamp.now();
}
