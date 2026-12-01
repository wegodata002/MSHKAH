import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { ADDRESS_MAX_LENGTH, cleanDetails, detailsFromOrder, type CheckoutDetails } from "@/lib/customers/checkout-details";
import type { LoyaltyMember } from "@/lib/loyalty/types";
import { normalizeIsraeliPhone } from "@/lib/customers/phone";
import { parseLocationLink } from "@/lib/fulfillment/location-link";

/** Active or suspended: a real club member (not a sign-up that never finished). */
export function isClubMember(status: string | undefined): boolean {
  return status === "active" || status === "suspended";
}

/**
 * The member's last checkout details, kept on the member as `checkoutDetails`: phone always,
 * area/address/link only from a delivery order (a delivery without a link removes the old link).
 * The name is never written: it comes from the club profile.
 */
export function memberCheckoutUpdate(order: {
  orderType: "pickup" | "delivery" | "dine_in";
  customerPhone?: string;
  deliveryZoneId?: string;
  deliveryAddress?: string;
  deliveryLocationUrl?: string;
}): Record<string, unknown> | null {
  const details = detailsFromOrder({
    phone: order.customerPhone,
    orderType: order.orderType,
    zoneId: order.deliveryZoneId,
    address: order.deliveryAddress,
    locationUrl: order.deliveryLocationUrl,
  });
  const update: Record<string, unknown> = {};
  if (details.phone) update["checkoutDetails.phone"] = details.phone;
  if (order.orderType === "delivery" && details.address) {
    update["checkoutDetails.address"] = details.address;
    if (details.zoneId) update["checkoutDetails.zoneId"] = details.zoneId;
    update["checkoutDetails.locationUrl"] = details.locationUrl ?? FieldValue.delete();
  }
  if (!Object.keys(update).length) return null;
  update["checkoutDetails.updatedAt"] = new Date().toISOString();
  return update;
}

export async function saveMemberCheckoutDetails(
  db: Firestore,
  memberId: string,
  order: Parameters<typeof memberCheckoutUpdate>[0]
): Promise<void> {
  const update = memberCheckoutUpdate(order);
  if (update) await db.collection(COLLECTIONS.loyaltyMembers).doc(memberId).update(update);
}

type PastOrder = {
  createdAt?: unknown;
  orderType?: string;
  customerPhone?: string;
  deliveryZoneId?: string;
  deliveryAddress?: string;
  deliveryLocationUrl?: string;
};

function orderMillis(value: unknown): number {
  if (value && typeof value === "object" && typeof (value as { toMillis?: unknown }).toMillis === "function") {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === "string" || typeof value === "number") {
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

/**
 * For a member with nothing saved yet (orders from before the details were kept on the member):
 * the phone of the newest order that has one, and area/address/link of the newest delivery.
 */
export function detailsFromPastOrders(orders: PastOrder[]): CheckoutDetails {
  const newest = [...orders].sort((a, b) => orderMillis(b.createdAt) - orderMillis(a.createdAt));
  const out: CheckoutDetails = {};
  for (const order of newest) {
    const phone = cleanDetails({ phone: order.customerPhone }).phone;
    if (phone) {
      out.phone = phone;
      break;
    }
  }
  const delivery = newest.find((o) => o.orderType === "delivery" && cleanDetails({ address: o.deliveryAddress }).address);
  if (delivery) {
    Object.assign(
      out,
      detailsFromOrder({
        orderType: "delivery",
        zoneId: delivery.deliveryZoneId,
        address: delivery.deliveryAddress,
        locationUrl: delivery.deliveryLocationUrl,
      })
    );
  }
  return out;
}

/** How many of the member's orders are looked at (one small read, no ordering → no extra index). */
export const PAST_ORDERS_LIMIT = 30;

/** Read only: the member's orders by `loyalty.memberId`, at most PAST_ORDERS_LIMIT. Nothing is written. */
export async function readPastOrderDetails(db: Firestore, memberId: string): Promise<CheckoutDetails> {
  const snap = await db.collection(COLLECTIONS.orders).where("loyalty.memberId", "==", memberId).limit(PAST_ORDERS_LIMIT).get();
  return detailsFromPastOrders(snap.docs.map((doc) => doc.data() as PastOrder));
}

/** True when the member has something kept from an order or from "My account". */
export function hasSavedCheckoutDetails(member: { checkoutDetails?: unknown }): boolean {
  return Object.keys(cleanDetails(member.checkoutDetails)).length > 0;
}

export type MemberDetailsEditReason = "phone_invalid" | "zone_unknown" | "address_too_long" | "link_invalid";

/**
 * The member's own edit in "My account" → "Order details". Every field is sent; an empty field is
 * removed. The phone is also the profile phone (empty removes both, so no old phone comes back).
 * The area must be one of today's delivery areas; the link only Waze / Google Maps.
 */
export function memberDetailsEdit(
  input: unknown,
  zoneIds: readonly string[],
  now = new Date()
): { ok: true; update: Record<string, unknown> } | { ok: false; reason: MemberDetailsEditReason } {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const phoneText = str(raw.phone);
  const zoneId = str(raw.zoneId);
  const address = str(raw.address);
  const linkText = str(raw.locationUrl);

  const phone = phoneText ? normalizeIsraeliPhone(phoneText) : null;
  if (phoneText && !phone) return { ok: false, reason: "phone_invalid" };
  if (zoneId && !zoneIds.includes(zoneId)) return { ok: false, reason: "zone_unknown" };
  if (address.length > ADDRESS_MAX_LENGTH) return { ok: false, reason: "address_too_long" };
  const link = linkText ? parseLocationLink(linkText) : null;
  if (linkText && !link) return { ok: false, reason: "link_invalid" };

  const remove = FieldValue.delete();
  return {
    ok: true,
    update: {
      "checkoutDetails.phone": phone ?? remove,
      phone: phone ?? remove,
      "checkoutDetails.zoneId": zoneId || remove,
      "checkoutDetails.address": address || remove,
      "checkoutDetails.locationUrl": link?.url ?? remove,
      "checkoutDetails.updatedAt": now.toISOString(),
    },
  };
}

/** What the checkout may fill for the member: profile name, last phone (or the sign-up phone), last delivery. */
export function memberCheckoutDetails(member: Pick<LoyaltyMember, "displayName" | "phone"> & { checkoutDetails?: unknown }): CheckoutDetails {
  const saved = cleanDetails(member.checkoutDetails);
  const profile = cleanDetails({ name: member.displayName, phone: member.phone });
  const out: CheckoutDetails = { ...saved, phone: saved.phone ?? profile.phone };
  delete out.name;
  if (profile.name) out.name = profile.name;
  if (!out.phone) delete out.phone;
  return out;
}
