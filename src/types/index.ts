import type { ProductSale } from "@/lib/sales/sale-price";

export type BusinessType = "beverage" | "food" | "bakery" | "dessert" | "dairy";

export interface Category {
  id: string;
  name_he: string;
  name_ar: string;
  name_en: string;
  icon: string;
  image: string;
  color: string;
  sortOrder: number;
  active: boolean;
  parentId?: string | null;
  /** Admin → Categories: its products also get their own part on the Offers page (off by default). */
  showOnOffers?: boolean;
  /** Admin → Categories: free delivery for an order with one of its products (no discount), from ₪ (0 = any). */
  freeDelivery?: boolean;
  freeDeliveryMin?: number;
}

export interface Product {
  id: string;
  name_he: string;
  name_ar: string;
  name_en: string;
  description_he: string;
  description_ar: string;
  description_en: string;
  categoryId: string;
  subcategoryId?: string | null;
  price: number;
  cost: number;
  /**
   * `true` when an owner / verified-admin signed off on the manual cost.
   * `false` or `undefined` means the number was imported (e.g. from an HTML
   * dump) and must NOT be treated as an authoritative cost in profitability
   * reports. The dish-pricing module reads this flag; defaults to `false`
   * for every record that doesn't declare it. We never flip it silently.
   */
  costVerified?: boolean;
  costVerifiedBy?: string | null;
  costVerifiedAt?: string | null;
  profit: number;
  businessType: BusinessType;
  image: string;
  /** Optional POS barcode / SKU. Missing on existing products. */
  barcode?: string;
  /** Sold by weight. Existing products default to false. */
  isWeighted?: boolean;
  /** Sale price includes VAT. Existing products default to true (no tax line in checkout). */
  includesVat?: boolean;
  isPopular: boolean;
  isNew: boolean;
  available: boolean;
  active: boolean;
  sortOrder: number;
  /** Hidden from the public menu while keeping historical order references. */
  hidden?: boolean;
  /** Temporary HYP / QA item. Exclude from real sales stats when supported. */
  isTestProduct?: boolean;
  /** Browser only: place in "most popular" (real sales, then manual pins); none = not popular. */
  popularRank?: number;
  /**
   * Sales this product is in (Admin → Sales), written by the server only; the product editor never
   * writes it. The price now: `priceNow` in `@/lib/sales/sale-price`.
   */
  sales?: ProductSale[];
  /** Admin → Products: free delivery for an order with this product (no discount), from ₪ (0 = any). */
  freeDelivery?: boolean;
  freeDeliveryMin?: number;
  /** Admin → Products: show the whole picture (no cropping), with a blurred copy in the margins. */
  showFullImage?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  address: string;
  ordersCount: number;
  totalSpending: number;
  lastOrder: string;
  favoriteItems: string[];
  notes: string;
  avatar?: string;
}

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "ready"
  | "delivered"
  | "cancelled";

export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

export interface OrderItem {
  productId: string;
  productName: string;
  quantity: number;
  price: number;
  basePrice?: number;
  modifiers?: import("@/types/modifiers").SelectedModifier[];
  notes?: string;
  kitchenNotes?: string[];
  /** A product of a bundle (Admin → Sales → Bundles): which bundle line, its name and price. */
  bundle?: { lineId: string; bundleId: string; name: string; slotId: string; price: number; regularPrice: number };
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  status: OrderStatus;
  items: OrderItem[];
  subtotal?: number;
  discount?: number;
  delivery?: number;
  total: number;
  paymentMethod?: string;
  paymentStatus?: PaymentStatus;
  paymentProvider?: string;
  paymentTransactionId?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerFullName?: string;
  adminNotificationStatus?: "SENDING" | "SENT" | "FAILED";
  customerConfirmationStatus?: "SENDING" | "SENT" | "FAILED";
  orderType?: "pickup" | "delivery" | "dine_in";
  /** Dine-in: the table (id as in its QR link) and its area / number. */
  tableId?: string;
  tableArea?: "inside" | "outside";
  tableNumber?: number;
  deliveryAddress?: string;
  /** Customer's Waze / Google Maps link (checked on the server). */
  deliveryLocationUrl?: string;
  /** "HH:MM" chosen pickup time (orders from the server checkout). */
  pickupTime?: string;
  deliveryZoneName?: string;
  notes?: string;
  /** True when the cart contained a marked test product (HYP ₪2 verification). */
  isTestOrder?: boolean;
  /** UI locale at checkout (ar/he/en). Optional on legacy orders. */
  locale?: "ar" | "he" | "en";
  createdAt: string;
  receivedAt?: string | null;
  confirmedAt?: string | null;
  preparationStartedAt?: string | null;
  readyAt?: string | null;
  /** Delivery: left the cafe with the courier. A time stamp on a ready order, not a status. */
  outForDeliveryAt?: string | null;
  /** Delivery: assigned courier (admin only; never sent to the customer). */
  courierId?: string;
  courierName?: string;
  courierAssignedAt?: string | null;
  /** Club points paid with (after the coupon) and their value in ₪; `total` is already after them. */
  pointsRedeemed?: number;
  pointsDiscount?: number;
  /** When the points were given back (order cancelled / card payment failed). */
  pointsReleasedAt?: string;
  /** Coffee card: the free cups' value (₪) and the cups (one item per cup); `total` is already after it. */
  coffeeDiscount?: number;
  coffeeGift?: import("@/lib/loyalty/coffee-order").OrderCoffeeGift;
  paidVia?: "cash_counter" | "counter_card" | "courier_cash" | "courier_card" | "waiter_cash" | "waiter_card";
  /** Who confirmed the payment (staff email, courier or waiter name). */
  paidBy?: string;
  /** A card (site) order the staff were paid for at the counter / table instead. */
  paidInsteadOfCard?: boolean;
  /** A site card order not paid yet that someone chose to prepare anyway (logged in paymentLog). */
  preparedUnpaid?: boolean;
  /** Who did what with the payment, and when (oldest first). */
  paymentLog?: import("@/lib/orders/payment-state").PaymentLogEntry[];
  /** The site card payment went through after the order was paid at the counter: refund it in HYP. */
  duplicateCardPayment?: { paymentId: string; transactionId?: string; amount: number; at: string };
  /** Dine-in: who marked it served. */
  servedBy?: string;
  /** Entered by a waiter for the guest ("רנא" / "רנא · טאבלט בר"). */
  createdBy?: string;
  /** "waiter" when staff entered it (waiter / counter screen); missing = the customer on the site. */
  source?: "waiter";
  deliveredAt?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  paidAt?: string | null;
  cancelReason?: string;
  cancelledBy?: string;
  alerts?: OrderStageAlerts;
}

export type OrderAlertState = {
  status?: "SENDING" | "SENT" | "FAILED";
  sentAt?: string | null;
  attemptedAt?: string | null;
  error?: string;
};

export type OrderStageAlerts = {
  receivedCritical?: OrderAlertState;
  preparingCritical?: OrderAlertState;
  readyCritical?: OrderAlertState;
  preparingEscalation?: OrderAlertState;
  readyEscalation?: OrderAlertState;
};

export interface CartItem {
  lineId: string;
  product: Product;
  quantity: number;
  selections: import("@/types/modifiers").SelectedModifier[];
  unitPrice: number;
  notes?: string;
  configurable?: boolean;
  /** From the cart, priced now (not kept): the regular unit price, and the sale on now, if any. */
  regularUnitPrice?: number;
  sale?: import("@/lib/sales/sale-price").ProductSale | null;
}

/** A bundle in the cart (Admin → Sales → Bundles): which bundle, how many, and the product chosen for each part. */
export interface CartBundleLine {
  lineId: string;
  bundleId: string;
  quantity: number;
  picks: Array<{ slotId: string; product: Product; selections: import("@/types/modifiers").SelectedModifier[]; notes?: string }>;
  /** From the cart, priced now (not kept): the bundle as it is now, its price with add-ons, separately, on or not. */
  bundle?: import("@/lib/bundles/bundle").Bundle;
  unitPrice?: number;
  regularUnitPrice?: number;
  bundlePrice?: number;
  available?: boolean;
}

export interface ProductFilters {
  categoryId?: string;
  subcategoryId?: string;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  isPopular?: boolean;
  isNew?: boolean;
  available?: boolean;
  active?: boolean;
  /** "menu" = the order set by the admin (sortOrder only). */
  sortBy?: "menu" | "newest" | "price-asc" | "price-desc" | "name-asc" | "popular";
}

export interface BannerSlide {
  id: string;
  title: string;
  subtitle: string;
  title_he?: string;
  title_ar?: string;
  title_en?: string;
  subtitle_he?: string;
  subtitle_ar?: string;
  subtitle_en?: string;
  button_he?: string;
  button_ar?: string;
  button_en?: string;
  image: string;
  mobileImage?: string;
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
