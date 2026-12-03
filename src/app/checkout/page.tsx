"use client";

import { useEffect, useRef, useState } from "react";
import { normalizeIsraeliPhone } from "@/lib/customers/phone";
import { parseLocationLink } from "@/lib/fulfillment/location-link";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { rememberMyOrder } from "@/lib/orders/my-orders";
import { motion, AnimatePresence } from "framer-motion";
import {
  Loader2,
  Phone,
  User,
  MessageSquare,
  CheckCircle2,
  Banknote,
  CreditCard,
  ShoppingBag,
  Tag,
  X,
  Trash2,
} from "lucide-react";
import { Header } from "@/components/layout/header";
import { CheckoutProgress } from "@/components/checkout/checkout-progress";
import { BackLink } from "@/components/layout/back-link";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT, useLocale } from "@/components/providers/locale-provider";
import { useLocalizedProduct } from "@/hooks/useLocalizedContent";
import { useCart } from "@/features/cart/cart-context";
import { getOrCreateGuestCustomer, GUEST_CUSTOMER_ID } from "@/services";
import { cartToOrderBundles, cartToOrderItems, submitOrder, type SubmitOrderResult } from "@/lib/orders/submit-order-client";
import { CartBundleRow } from "@/features/bundles/cart-bundle-row";
import { deliveryFeeAfterOffers } from "@/lib/bundles/bundle";
import { couponMessageKey } from "@/lib/orders/coupons";
import { couponDisplayName } from "@/lib/coupons/store-coupons";
import { ClubCouponOffer } from "@/features/club/club-coupon-offer";
import { PointsAtCheckout, pointsRefusalKey, usePointsAtCheckout } from "@/features/club/points-at-checkout";
import { CoffeeAtCheckout, CoffeeGiftNames, useClubCoffeeCard, useCoffeeAtCheckout } from "@/features/club/coffee-at-checkout";
import { EditLineButton, useCartLineEditor } from "@/features/cart/cart-line-editor";
import { requestNewOrderEmailNotification, requestNewOrderPrintJob, requestCriticalCheckoutFailureNotification } from "@/lib/email/client-notify";
import { displayPrice, cn } from "@/lib/utils";
import { calculateLineTotal } from "@/lib/product-builder/engine";
import { formatLocalTime } from "@/lib/fulfillment/availability";
import { checkoutFingerprint } from "@/features/checkout/checkout-fingerprint";
import { zoneName } from "@/lib/fulfillment/settings";
import { useFulfillmentAvailability, describeNext } from "@/features/checkout/use-fulfillment-availability";
import {
  DeliveryZonePicker,
  DineInTableCard,
  OrderTypePicker,
  PickupTimeSelect,
  StoreContact,
  resolveOrderType,
  type CheckoutOrderType,
  type ZoneChoice,
} from "@/features/checkout/checkout-fulfillment";
import { rememberTable, useScannedTable } from "@/lib/dine-in/scanned-table";
import { tableDisplayName } from "@/lib/fulfillment/settings";
import { detailsFromOrder, valuesToFill, type CheckoutDetails, type FillField } from "@/lib/customers/checkout-details";
import { readDeviceDetails, rememberDeviceDetails } from "@/lib/customers/saved-checkout-details";
import { hasClubHint } from "@/lib/loyalty/club-hint";
import { SalePrice } from "@/features/sales/sale-price-view";
import { SaleNotices, SaleSavingsRow } from "@/features/sales/cart-sale-parts";

function OrderLineItem({
  item,
  onRemove,
  onEdit,
}: {
  item: import("@/types").CartItem;
  onRemove: () => void;
  onEdit: (item: import("@/types").CartItem) => void;
}) {
  const t = useT();
  const localized = useLocalizedProduct(item.product);
  return (
    <div className="space-y-0.5 text-sm" data-summary-line={item.lineId}>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-coffee/70">
          {item.quantity}× {localized.name}
        </span>
        <SalePrice
          product={item.product}
          size="sm"
          amount={calculateLineTotal(item.unitPrice, item.quantity)}
          regularAmount={calculateLineTotal(item.regularUnitPrice ?? item.unitPrice, item.quantity)}
          className="text-sm font-normal text-inherit"
        />
        {/* Pen: change add-ons, quantity or note in the product window. */}
        <EditLineButton item={item} onEdit={onEdit} className="h-11 w-11 rounded-full hover:bg-beige/50" iconClassName="h-4 w-4" />
        {/* Same as the cart: remove right away, no confirmation. */}
        <button
          type="button"
          onClick={onRemove}
          data-remove-line
          className="-me-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-coffee/40 transition-colors hover:bg-red-50 hover:text-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-turquoise"
          aria-label={`${t("cart.remove")} ${localized.name}`}
        >
          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
      {item.selections.map((s) => (
        <p key={`${s.groupId}-${s.optionId}`} className="ps-3 text-xs text-coffee/45">
          + {s.optionName}
        </p>
      ))}
      {item.notes && (
        <p className="ps-3 text-xs text-coffee/45">
          {t("builder.notes")}: {item.notes}
        </p>
      )}
    </div>
  );
}

export default function CheckoutPage() {
  const t = useT();
  const { locale } = useLocale();
  const router = useRouter();
  const {
    items, subtotal, discount, total,
    clearCart, couponCode, applyCoupon, removeCoupon, removeItem,
    couponName, couponBelowMinimum, couponMinOrder, lastCouponMinOrder,
    bundleLines, updateBundleQuantity, removeBundle, freeDeliveryFrom, hasEndedBundle,
    couponBase, couponDiscountFor,
  } = useCart();
  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState<string | null>(null);
  // Pen in the order summary: edit a line (add-ons, quantity, note) in the product window.
  const { edit: editLine, editor: lineEditor } = useCartLineEditor();

  // Same logic as the cart panel (shared coupon table in cart-context).
  const handleCoupon = async () => {
    if (!couponInput.trim()) return;
    const check = await applyCoupon(couponInput);
    setCouponError(check === "ok" ? null : t(couponMessageKey(check)).replace("{min}", displayPrice(lastCouponMinOrder())));
  };

  // Clearing the whole field cancels an applied coupon (same as ✕); partial edits don't.
  const handleCouponInputChange = (value: string) => {
    setCouponInput(value);
    // Any change to the code hides the old coupon message.
    setCouponError(null);
    if (!value.trim() && couponCode) removeCoupon();
  };

  // Keep an applied coupon visible in the field (e.g. applied in the cart or after reload).
  useEffect(() => {
    if (couponCode) setCouponInput((current) => (current.trim() ? current : couponCode));
  }, [couponCode]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  // What can be ordered now (opening hours, delivery hours and areas from the settings).
  // The browser only shows it; the server checks it again and prices the order.
  const availability = useFulfillmentAvailability();
  const [orderTypeChoice, setOrderType] = useState<CheckoutOrderType>("pickup");
  const [pickupTimeChoice, setPickupTime] = useState("");
  const [zoneChoice, setZoneChoice] = useState<ZoneChoice>("");
  const [address, setAddress] = useState("");
  const [locationLink, setLocationLink] = useState("");
  const pickupOk = availability.pickup.available;
  const deliveryOk = availability.delivery?.available === true;
  // "At the table": only after scanning a table QR (3 hours), for a table still in the settings.
  const scanned = useScannedTable();
  const table = scanned ? availability.tables.find((tb) => tb.id === scanned.tableId) ?? null : null;
  const dineInOk = Boolean(table) && availability.dineIn?.available === true;
  // Scanned a table: start on "At the table" (once; the customer can still switch).
  const tablePreselected = useRef(false);
  useEffect(() => {
    if (table && !tablePreselected.current) {
      tablePreselected.current = true;
      setOrderType("dine_in");
    }
  }, [table]);
  // A type that is not available falls back to the one that is.
  const orderType: CheckoutOrderType = resolveOrderType(orderTypeChoice, { pickup: pickupOk, delivery: deliveryOk, dineIn: dineInOk });
  const isDineIn = orderType === "dine_in";
  const slotTimes = availability.pickup.available ? availability.pickup.slots.map((s) => formatLocalTime(s)) : [];
  // A chosen time that has passed falls back to the earliest one.
  const pickupTime = slotTimes.includes(pickupTimeChoice) ? pickupTimeChoice : slotTimes[0] ?? "";
  const deliveryZone = availability.zones.find((z) => z.id === zoneChoice);
  // Free delivery from a sale or a bundle in the cart (from its minimum, on all the products), as the
  // server works it out; the area's minimum order below still applies.
  // Coffee card (club member, "cups from orders" on): the free cups come off the products first; the
  // coupon, the area's minimum and free delivery are on what is left (as the server).
  const coffeeCard = useClubCoffeeCard(true);
  const coffee = useCoffeeAtCheckout({ items, bundles: bundleLines }, coffeeCard.card, coffeeCard.reload);
  const productsTotal = Math.round((subtotal - coffee.discount) * 100) / 100;
  const couponOff = coffee.discount > 0 ? couponDiscountFor(couponBase - coffee.couponPart, productsTotal) : discount;
  const zoneFee = orderType === "delivery" && deliveryZone ? deliveryZone.fee : 0;
  const deliveryOffer = deliveryFeeAfterOffers(zoneFee, productsTotal, freeDeliveryFrom);
  const deliveryFee = deliveryOffer.fee;
  const belowMinimum = Boolean(deliveryZone && deliveryZone.minOrder > 0 && productsTotal < deliveryZone.minOrder);
  const nothingAvailable = !availability.loading && !pickupOk && !deliveryOk && !dineInOk;
  const canOrder =
    !availability.loading &&
    (orderType === "dine_in"
      ? dineInOk
      : orderType === "pickup"
        ? pickupOk && Boolean(pickupTime)
        : deliveryOk && Boolean(deliveryZone) && !belowMinimum) &&
    !hasEndedBundle;
  const displayTotal = coffee.discount > 0 ? Math.max(0, Math.round((productsTotal - couponOff + deliveryFee) * 100) / 100) : total + deliveryFee;
  const [payment, setPayment] = useState<"cash" | "card">("cash");
  const [hypAvailability, setHypAvailability] = useState<"unknown" | "enabled" | "disabled">("unknown");
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  // Paying with club points (after the sale and the coupon; never at the table). The server decides.
  const points = usePointsAtCheckout({
    productsAfterCoupon: Math.round((productsTotal - couponOff) * 100) / 100,
    totalBeforePoints: displayTotal,
    allowed: !isDineIn && !pendingOrderId,
  });
  const payTotal = Math.round((displayTotal - points.discount) * 100) / 100;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  // Tracking link of the order just placed ("Track your order" on the confirmation screen).
  const [trackingHref, setTrackingHref] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/payments/hyp/status")
      .then(async (res) => {
        const data = (await res.json()) as { enabled?: boolean; missing?: string[] };
        if (cancelled) return;
        const hypAvailable = res.ok && data.enabled === true;
        setHypAvailability(hypAvailable ? "enabled" : "disabled");
        if (!hypAvailable) {
          const missing = Array.isArray(data.missing) && data.missing.length > 0
            ? data.missing.join(", ")
            : "status endpoint unavailable";
          console.warn(`[checkout] HYP disabled: missing ${missing}`);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHypAvailability("disabled");
          console.warn("[checkout] HYP disabled: status endpoint unavailable");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (hypAvailability === "disabled" && payment === "card") setPayment("cash");
  }, [hypAvailability, payment]);

  // At the table: no payment on the site; it is paid at the end, to the waiter or at the counter.
  useEffect(() => {
    if (isDineIn && payment === "card") setPayment("cash");
  }, [isDineIn, payment]);

  // Free cups leave nothing to pay: no card payment of ₪0 — "pay on the spot" (nothing to pay there).
  const nothingToPay = coffee.discount > 0 && payTotal <= 0;
  useEffect(() => {
    if (nothingToPay && payment === "card") setPayment("cash");
  }, [nothingToPay, payment]);

  // A card order that was created but not paid (the payment page failed to open) is reused on the
  // next try — but only while nothing changed. Any change to the cart, coupon, order type, area,
  // address, pickup time or payment method needs a new order, so forget the old one.
  const orderFingerprint = checkoutFingerprint({
    items,
    couponCode,
    orderType,
    zoneId: orderType === "delivery" ? deliveryZone?.id ?? "" : orderType === "dine_in" ? table?.id ?? "" : "",
    address: orderType === "delivery" ? `${address.trim()}|${locationLink.trim()}` : "",
    pickupTime: orderType === "pickup" ? pickupTime : "",
    payment,
    coffeeGift: coffee.requestKeys,
  });
  useEffect(() => {
    setPendingOrderId(null);
  }, [orderFingerprint]);

  // Details from the last order. A club member logged in here: from the member (server, any
  // device; name from the profile). Anyone else: what this device kept (180 days).
  const [saved, setSaved] = useState<{ details: CheckoutDetails; member: boolean } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/checkout/details", { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as { ok?: boolean; member?: boolean; details?: CheckoutDetails };
        if (!res.ok || !data.ok) throw new Error("details unavailable");
        return data.member ? { details: data.details ?? {}, member: true } : { details: readDeviceDetails() ?? {}, member: false };
      })
      .catch(() => {
        // Server not reachable: a member (marker cookie) gets nothing filled; others use the device.
        const member = hasClubHint();
        return { details: member ? {} : readDeviceDetails() ?? {}, member };
      })
      .then((next) => {
        if (!cancelled) setSaved(next);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fill only empty fields, each at most once, when its order type is chosen: the name always,
  // the phone for pickup/delivery, area/address/link for delivery (the area only if it still exists).
  const filled = useRef(new Set<FillField>());
  const typePickedByCustomer = useRef(false);
  const pickOrderType = (next: CheckoutOrderType) => {
    typePickedByCustomer.current = true;
    setOrderType(next);
  };
  const zoneIds = availability.zones.map((z) => z.id).join("|");
  useEffect(() => {
    if (!saved || availability.loading) return;
    // A scanned table switches to "At the table" in this same pass: wait for it (name only there).
    if (table && orderTypeChoice !== "dine_in" && !typePickedByCustomer.current) return;
    const { fill, considered } = valuesToFill(
      saved.details,
      { name, phone, zoneId: zoneChoice, address, locationUrl: locationLink },
      orderType,
      zoneIds ? zoneIds.split("|") : [],
      filled.current
    );
    considered.forEach((field) => filled.current.add(field));
    if (fill.name) setName(fill.name);
    if (fill.phone) setPhone(fill.phone);
    if (fill.zoneId) setZoneChoice(fill.zoneId);
    if (fill.address) setAddress(fill.address);
    if (fill.locationUrl) setLocationLink(fill.locationUrl);
  }, [saved, availability.loading, table, orderTypeChoice, orderType, zoneIds, name, phone, zoneChoice, address, locationLink]);

  // No card payment while HYP is off, or when free cups left nothing to pay.
  const cardDisabled = hypAvailability === "disabled" || nothingToPay;

  if (items.length === 0 && bundleLines.length === 0 && !success) {
    return (
      <>
        <Header searchQuery="" onSearchChange={() => {}} />
        <div className="mx-auto max-w-lg px-4 py-12">
          <EmptyState
            icon={ShoppingBag}
            title={t("cart.empty")}
            description={t("cart.emptyHint")}
            actionLabel={t("cart.continueShopping")}
            actionHref="/"
          />
        </div>
      </>
    );
  }

  /** A clear message for orders the server turned down. */
  const orderErrorMessage = (result: Extract<SubmitOrderResult, { ok: false }>): string => {
    if (result.code === "PRODUCT_UNAVAILABLE" && result.productNames?.length) {
      return t("checkout.productUnavailable").replace("{items}", result.productNames.join(", "));
    }
    if (result.code === "INVALID_PHONE") return t("checkout.phoneInvalid");
    if (result.code === "INVALID_LOCATION_LINK") return t("checkout.locationLinkInvalid");
    if (result.code === "OPTIONS_UNAVAILABLE") {
      return t("checkout.optionsUnavailable").replace("{items}", (result.productNames ?? []).join(", "));
    }
    if (result.code === "PRODUCT_NOT_FOUND" || result.code === "PRODUCT_UNAVAILABLE") {
      return t("checkout.productMissing");
    }
    if (result.code === "RATE_LIMITED") return t("checkout.tooManyOrders");
    if (result.code === "BUNDLE_UNAVAILABLE" || result.code === "BUNDLE_INVALID") {
      return t(result.code === "BUNDLE_UNAVAILABLE" ? "bundles.error.ended" : "bundles.error.invalid").replace("{bundles}", (result.bundleNames ?? []).join(", "));
    }
    if (result.code === "PICKUP_TIME_UNAVAILABLE") return t("checkout.pickupTimeGone");
    if (result.code === "PICKUP_CLOSED" || result.code === "DELIVERY_UNAVAILABLE") {
      const next = result.nextAt ? new Date(result.nextAt) : null;
      return next && !Number.isNaN(next.getTime())
        ? t("checkout.closedNow").replace("{when}", describeNext(t, locale, next, new Date(), "at"))
        : t(result.code === "PICKUP_CLOSED" ? "checkout.pickupUnavailable" : "checkout.deliveryUnavailable");
    }
    if (result.code === "UNKNOWN_ZONE") return t("checkout.unknownZone");
    if (result.code === "UNKNOWN_TABLE") return t("checkout.unknownTable");
    if (result.code === "DINE_IN_UNAVAILABLE") {
      const next = result.nextAt ? new Date(result.nextAt) : null;
      return next && !Number.isNaN(next.getTime())
        ? t("checkout.closedNow").replace("{when}", describeNext(t, locale, next, new Date(), "at"))
        : t("checkout.dineInUnavailable");
    }
    if (result.code === "COUPON_INVALID") {
      const reason = result.reason;
      const known = ["login_required", "used", "expired", "members_only", "already_used", "min_order", "too_large", "bundles_only"] as const;
      const key = couponMessageKey((known as readonly string[]).includes(reason ?? "") ? (reason as (typeof known)[number]) : "invalid");
      return t(key).replace("{min}", displayPrice(result.minOrder ?? 0));
    }
    if (result.code === "POINTS_UNAVAILABLE") {
      return t(pointsRefusalKey(result.reason)).replace("{max}", String(result.maxPoints ?? 0));
    }
    if (result.code === "COFFEE_CHANGED") return t("coffeeOrder.changed");
    if (result.code === "BELOW_MINIMUM" && result.minOrder) {
      return t("checkout.minimumError").replace("{min}", displayPrice(result.minOrder));
    }
    return t("checkout.orderSaveError");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Phone: required, except at the table (name only).
    if (!name.trim() || (!isDineIn && !phone.trim())) { setError(t("validation.required")); return; }
    // 9 or 10 digits starting with 0, or +972 (sent as 0…); the server checks the same rule.
    const cleanPhone = phone.trim() ? normalizeIsraeliPhone(phone) : "";
    if (cleanPhone === null) { setError(t("checkout.phoneInvalid")); return; }
    if (!canOrder) return;
    if (orderType === "delivery" && !address.trim()) { setError(t("validation.required")); return; }
    // Optional location link: Waze / Google Maps only.
    const location = orderType === "delivery" && locationLink.trim() ? parseLocationLink(locationLink) : undefined;
    if (location === null) { setError(t("checkout.locationLinkInvalid")); return; }

    setLoading(true);
    setError(null);
    try {
      void getOrCreateGuestCustomer();
      // Customers are kept by phone: a table order without a phone stays a guest order.
      const customerResponse = cleanPhone
        ? await fetch("/api/checkout/customer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: name.trim(), phone: cleanPhone }),
          }).catch(() => null)
        : null;
      const customerData = customerResponse?.ok
        ? ((await customerResponse.json()) as { customerId?: string })
        : null;
      const customerId = customerData?.customerId || GUEST_CUSTOMER_ID;

      // Same notes text as before (the printout drops the pickup line).
      const orderNotes = [
        notes.trim(),
        cleanPhone ? `${t("checkout.phone")}: ${cleanPhone}` : "",
        orderType === "delivery"
          ? t("checkout.delivery")
          : orderType === "dine_in" && table
            ? `${t("checkout.dineIn")} · ${tableDisplayName(table, locale)}`
            : t("checkout.pickupFromStore", "איסוף עצמי מהעסק"),
        orderType === "delivery" ? `${t("checkout.address")}: ${address.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      let orderId = pendingOrderId;
      let tracking: { token: string; orderNumber: string } | null = null;
      let payOnline = payment === "card";
      if (!orderId) {
        const result = await submitOrder({
          items: cartToOrderItems(items),
          ...(bundleLines.length > 0 ? { bundles: cartToOrderBundles(bundleLines) } : {}),
          customer: {
            id: customerId,
            name: name.trim(),
            phone: cleanPhone,
          },
          notes: orderNotes || undefined,
          locale,
          couponCode: couponCode || undefined,
          ...(points.requested > 0 ? { redeemPoints: points.requested } : {}),
          ...(coffee.requestKeys.length > 0 ? { coffeeGift: coffee.requestKeys } : {}),
          payment: orderType === "dine_in" ? "table" : payment === "card" ? "online" : orderType === "delivery" ? "courier" : "counter",
          fulfillment:
            orderType === "dine_in" && table
              ? { type: "dine_in", tableId: table.id }
              : orderType === "delivery" && deliveryZone
                ? { type: "delivery", zoneId: deliveryZone.id, address: address.trim(), locationUrl: location?.url }
                : { type: "pickup", pickupTime: pickupTime || undefined },
        });
        if (!result.ok) {
          console.error("[checkout] order failed:", result.code, result.status);
          if (result.status >= 500 || result.status === 0) {
            requestCriticalCheckoutFailureNotification({
              message: `Order create failed (${result.status})`,
              code: result.code,
            });
          }
          if (result.code === "POINTS_UNAVAILABLE") points.onRefused(result.maxPoints);
          if (result.code === "COFFEE_CHANGED") coffee.reload();
          setError(orderErrorMessage(result));
          return;
        }
        orderId = result.id;
        // Free cups left nothing to pay: the server made it "pay on the spot" — no card page.
        if (result.payment && result.payment !== "online") payOnline = false;
        // Not a club member logged in here: keep this order's details on the device for next
        // time (a member's are kept on the server by the order route).
        if (!(saved ? saved.member : hasClubHint())) {
          rememberDeviceDetails(
            detailsFromOrder({
              name: name.trim(),
              phone: cleanPhone,
              orderType,
              zoneId: deliveryZone?.id,
              address: address.trim(),
              locationUrl: location?.url,
            }),
            orderType === "delivery"
          );
        }
        if (result.trackingToken) tracking = { token: result.trackingToken, orderNumber: result.orderNumber };
        if (customerId !== GUEST_CUSTOMER_ID) {
          await fetch("/api/checkout/customer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ customerId, orderId }),
          }).catch(() => null);
        }
      }

      if (payOnline) {
        setPendingOrderId(orderId);
        const payRes = await fetch("/api/payments/hyp/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId,
            customerName: name.trim(),
            customerPhone: cleanPhone,
          }),
        });
        const payData = (await payRes.json()) as { ok?: boolean; paymentUrl?: string };
        if (!payRes.ok || !payData.ok || !payData.paymentUrl) {
          setError(t("checkout.hypOpenError"));
          return;
        }
        window.location.assign(payData.paymentUrl);
        return;
      }

      requestNewOrderEmailNotification(orderId);
      requestNewOrderPrintJob(orderId);

      // Cash: the order is final now. Keep it in "My orders" on this device and open its tracking page.
      // (Card: kept once the payment succeeds, on the payment success page.)
      const nextHref = tracking ? `/orders/${encodeURIComponent(tracking.token)}` : "/orders";
      if (tracking) rememberMyOrder(tracking);
      setTrackingHref(nextHref);
      setSuccess(true);
      clearCart();
      setTimeout(() => router.push(nextHref), 2800);
    } catch (err) {
      console.error("[checkout] unexpected error:", err);
      requestCriticalCheckoutFailureNotification({
        message: err instanceof Error ? err.message : "Unexpected checkout failure",
        code: "CHECKOUT_UNEXPECTED",
      });
      setError(t("checkout.orderSaveError"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Header searchQuery="" onSearchChange={() => {}} />
      {/* Extra bottom space so the end of the page (Place order) scrolls clear of the floating
          accessibility button: above the mobile nav below lg, bottom corner (24-80px) on desktop. */}
      <div className="mx-auto max-w-4xl px-4 pt-8 pb-36 md:px-6 lg:pb-28">
        <CheckoutProgress current={success ? "confirm" : "details"} />

        <AnimatePresence mode="wait">
          {success ? (
            <motion.div
              key="success"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center rounded-3xl bg-warm-white px-6 py-16 text-center shadow-soft"
            >
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-turquoise/15 text-turquoise">
                <CheckCircle2 className="h-10 w-10" strokeWidth={1.75} />
              </div>
              <h2 className="mt-6 font-display text-2xl font-bold text-dark-brown">{t("checkout.success")}</h2>
              <p className="mt-2 text-sm text-coffee/60">{t("checkout.successHint")}</p>
              {trackingHref && (
                <Button asChild variant="turquoise" size="lg" className="mt-6">
                  <Link href={trackingHref} data-track-order>
                    {t("tracking.trackOrder")}
                  </Link>
                </Button>
              )}
            </motion.div>
          ) : (
            <motion.div key="form" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              {/* Back to the previous page of the site (else the menu). The cart opens only when the customer taps it. */}
              <BackLink href="/catalog" label={t("checkout.backToMenu")} className="mb-2" />
              <h1 className="font-display text-3xl font-bold text-dark-brown">{t("checkout.title")}</h1>

              <form onSubmit={handleSubmit} className="mt-8 grid gap-8 lg:grid-cols-5">
                <div className="space-y-6 lg:col-span-3">
                  {availability.loading ? (
                    <div className="flex justify-center rounded-2xl bg-warm-white p-5 shadow-soft">
                      <Loader2 className="h-5 w-5 animate-spin text-turquoise" aria-label={t("common.loading", "Loading")} />
                    </div>
                  ) : (
                    <>
                      <OrderTypePicker value={orderType} onChange={pickOrderType} availability={availability} table={table} />
                      {nothingAvailable ? (
                        <StoreContact
                          message={
                            availability.pickup.available === false && availability.pickup.nextAt
                              ? t("checkout.closedNow").replace(
                                  "{when}",
                                  describeNext(t, locale, availability.pickup.nextAt, availability.now, "at")
                                )
                              : t("checkout.pickupUnavailable")
                          }
                          phone={availability.storePhone}
                        />
                      ) : orderType === "dine_in" && table ? (
                        <DineInTableCard table={table} tables={availability.tables} onChange={(id) => rememberTable(id)} />
                      ) : orderType === "pickup" ? (
                        <PickupTimeSelect slots={availability.pickup.available ? availability.pickup.slots : []} value={pickupTime} onChange={setPickupTime} />
                      ) : (
                        <DeliveryZonePicker
                          zones={availability.zones}
                          value={zoneChoice}
                          onChange={setZoneChoice}
                          address={address}
                          onAddressChange={setAddress}
                          locationLink={locationLink}
                          onLocationLinkChange={setLocationLink}
                          subtotal={productsTotal}
                          storePhone={availability.storePhone}
                        />
                      )}
                    </>
                  )}

                  <div className="rounded-2xl bg-warm-white p-5 shadow-soft">
                    <h2 className="text-sm font-semibold">{t("checkout.details")}</h2>
                    <div className="mt-4 space-y-4">
                      <div>
                        <Label className="flex items-center gap-1"><User className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("checkout.name")}</Label>
                        <Input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          autoComplete="name"
                          name="name"
                          className="mt-1"
                          required
                        />
                      </div>
                      <div>
                        <Label className="flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("checkout.phone")}
                          {isDineIn ? <span className="text-coffee/50">({t("checkout.optional")})</span> : null}
                        </Label>
                        <Input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" className="mt-1" required={!isDineIn} data-phone-optional={isDineIn ? "" : undefined} />
                      </div>
                      <div>
                        <Label className="flex items-center gap-1"><MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("checkout.notes")}</Label>
                        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1" placeholder={t("checkout.notes")} />
                      </div>
                    </div>
                  </div>

                  {isDineIn ? (
                    <div className="rounded-2xl bg-warm-white p-5 shadow-soft" data-pay-at-end>
                      <h2 className="text-sm font-semibold">{t("checkout.payment")}</h2>
                      <p className="mt-3 flex items-center gap-2 rounded-2xl border-2 border-turquoise bg-turquoise/5 px-4 py-4 font-semibold">
                        <Banknote className="h-5 w-5 shrink-0" strokeWidth={1.75} />
                        {t("checkout.dineInPayAtEnd")}
                      </p>
                    </div>
                  ) : (
                  <div className="rounded-2xl bg-warm-white p-5 shadow-soft">
                    <h2 className="text-sm font-semibold">{t("checkout.payment")}</h2>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setPayment("cash")}
                        className={cn(
                          "flex min-h-11 w-full flex-col items-start gap-1 rounded-2xl border-2 px-4 py-4 text-start transition-all",
                          payment === "cash"
                            ? "border-turquoise bg-turquoise/5"
                            : "border-beige-dark/30 bg-warm-white"
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2">
                            <Banknote className="h-5 w-5 shrink-0" strokeWidth={1.75} />
                            <span className="font-semibold">
                              {orderType === "delivery" ? t("checkout.payCourier") : t("checkout.paymentCash")}
                            </span>
                          </span>
                          {payment === "cash" && (
                            <CheckCircle2 className="h-5 w-5 shrink-0 text-turquoise" strokeWidth={1.75} />
                          )}
                        </div>
                        <span className="ps-7 text-xs text-coffee/55">
                          {orderType === "delivery" ? t("checkout.payCourierHint") : t("checkout.paymentCashHint")}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!cardDisabled) setPayment("card");
                        }}
                        disabled={cardDisabled}
                        className={cn(
                          "flex min-h-11 w-full flex-col items-start gap-1 rounded-2xl border-2 px-4 py-4 text-start transition-all",
                          cardDisabled && "cursor-not-allowed opacity-55",
                          !cardDisabled && payment === "card"
                            ? "border-turquoise bg-turquoise/5"
                            : "border-beige-dark/30 bg-warm-white"
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2">
                            <CreditCard className="h-5 w-5 shrink-0" strokeWidth={1.75} />
                            <span className="font-semibold">{t("checkout.paymentCard")}</span>
                          </span>
                          {!cardDisabled && payment === "card" && (
                            <CheckCircle2 className="h-5 w-5 shrink-0 text-turquoise" strokeWidth={1.75} />
                          )}
                        </div>
                        <span className="ps-7 text-xs text-coffee/55">{t("checkout.paymentCardHint")}</span>
                      </button>
                    </div>
                    {cardDisabled && (
                      <p className="mt-3 text-sm text-coffee/60" data-nothing-to-pay={nothingToPay ? "" : undefined}>
                        {t(nothingToPay ? "coffeeOrder.nothingToPay" : "checkout.hypUnavailable")}
                      </p>
                    )}
                    {!cardDisabled && payment === "card" && (
                      <p className="mt-3 text-sm text-coffee/60">{t("checkout.hypRedirectHint")}</p>
                    )}
                  </div>
                  )}
                </div>

                <div className="lg:col-span-2">
                  <div className="sticky top-24 rounded-2xl bg-warm-white p-5 shadow-soft">
                    <h2 className="text-sm font-semibold">{t("checkout.orderSummary")}</h2>
                    <div className="mt-4 space-y-2">
                      {items.map((item) => (
                        <OrderLineItem key={item.lineId} item={item} onRemove={() => removeItem(item.lineId)} onEdit={editLine} />
                      ))}
                      {bundleLines.map((line) => (
                        <CartBundleRow key={line.lineId} line={line} compact onQuantity={(q) => updateBundleQuantity(line.lineId, q)} onRemove={() => removeBundle(line.lineId)} />
                      ))}
                    </div>
                    {hasEndedBundle && (
                      <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status" data-checkout-bundle-ended>
                        {t("bundles.removeEnded")}
                      </p>
                    )}
                    {/* Coupon field — same look as the cart. Inside the order <form>, so the
                        button is type="button" and Enter applies the coupon instead of submitting. */}
                    <div className="mt-4 flex gap-2">
                      <Input
                        value={couponInput}
                        onChange={(e) => handleCouponInputChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleCoupon();
                          }
                        }}
                        placeholder={t("cart.coupon", "Coupon code")}
                        aria-label={t("cart.coupon", "Coupon code")}
                        className="h-9 text-base lg:text-sm"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCoupon()}
                        className="shrink-0"
                        aria-label={t("cart.coupon", "Coupon code")}
                      >
                        <Tag className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {couponError && <p className="mt-2 text-xs text-red-600">{couponError}</p>}
                    {couponBelowMinimum && (
                      <p className="mt-2 text-xs text-amber-700" data-coupon-below-minimum>
                        {t("cart.couponMinOrder").replace("{min}", displayPrice(couponMinOrder))}
                      </p>
                    )}
                    <ClubCouponOffer className="mt-2" />
                    <CoffeeAtCheckout state={coffee} className="mt-3" />
                    <PointsAtCheckout state={points} className="mt-3" />
                    <SaleNotices />
                    <div className="mt-4 space-y-1.5 border-t border-beige-dark/20 pt-4 text-sm">
                      <div className="flex justify-between"><span>{t("cart.subtotal")}</span><span>{displayPrice(subtotal)}</span></div>
                      <SaleSavingsRow />
                      {coffee.discount > 0 && (
                        <div className="flex justify-between gap-2 text-emerald-700" data-summary="coffee-gift">
                          <span className="min-w-0">
                            🎁 {t("coffeeOrder.line")} <CoffeeGiftNames state={coffee} className="text-coffee/60" />
                          </span>
                          <span dir="ltr" className="shrink-0">{displayPrice(-coffee.discount)}</span>
                        </div>
                      )}
                      {couponOff > 0 && (
                        <div className="flex justify-between text-emerald-600">
                          <span className="inline-flex items-center gap-1">
                            {t("cart.discount")} ({couponCode}
                            {couponDisplayName(couponName, locale) ? ` · ${couponDisplayName(couponName, locale)}` : ""})
                            <button
                              type="button"
                              onClick={() => {
                                removeCoupon();
                                setCouponInput("");
                                setCouponError(null);
                              }}
                              aria-label={t("cart.removeCoupon", "Remove coupon")}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-coffee/50 transition-colors hover:bg-beige/60 hover:text-coffee"
                            >
                              <X className="h-3.5 w-3.5" strokeWidth={2} />
                            </button>
                          </span>
                          <span>{displayPrice(-couponOff)}</span>
                        </div>
                      )}
                      {points.requested > 0 && (
                        <div className="flex justify-between text-turquoise" data-summary="points">
                          <span>{t("checkout.points.line").replace("{points}", String(points.requested))}</span>
                          <span dir="ltr">{displayPrice(-points.discount)}</span>
                        </div>
                      )}
                      {orderType === "delivery" && deliveryZone ? (
                        <div className="flex justify-between" data-summary="delivery-fee">
                          <span>
                            {t("checkout.deliveryFeeLabel")} · {zoneName(deliveryZone, locale)}
                          </span>
                          {deliveryOffer.free && zoneFee > 0 ? (
                            <span className="inline-flex items-baseline gap-1.5" data-summary="free-delivery">
                              <span className="font-semibold text-emerald-700">🚚 {t("offers.freeDeliveryShort")}</span>
                              <s className="text-xs text-coffee/45">{displayPrice(zoneFee)}</s>
                            </span>
                          ) : (
                            <span>{displayPrice(deliveryFee)}</span>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-coffee/50">
                          {orderType === "delivery"
                            ? t("checkout.delivery")
                            : pickupTime
                              ? `${t("checkout.pickupFromStore")} · ${pickupTime}`
                              : t("checkout.pickupFromStore")}
                        </p>
                      )}
                      <div className="flex justify-between pt-2 text-lg font-bold">
                        <span>{t("cart.total")}</span>
                        <span className="text-turquoise" data-summary="total">{displayPrice(payTotal)}</span>
                      </div>
                    </div>
                    {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
                    <Button type="submit" variant="turquoise" size="lg" className="mt-4 w-full" disabled={loading || !canOrder || (payment === "card" && cardDisabled)}>
                      {loading ? (
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {payment === "card" ? t("checkout.redirecting") : t("checkout.placeOrder")}
                        </span>
                      ) : payment === "card" ? (
                        t("checkout.paySecure")
                      ) : (
                        t("checkout.placeOrder")
                      )}
                    </Button>
                  </div>
                </div>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {lineEditor}
    </>
  );
}
