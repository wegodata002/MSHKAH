import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { getDb } from "@/lib/firebase";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { nowTimestamp } from "@/types/firestore";
import { ServiceError, type ServiceResult, success, failure } from "@/lib/errors";
import type { FirestoreSettings } from "@/types/firestore";
import { BRAND } from "@/lib/brand";
import {
  normalizeLocalizedExtra,
  normalizeLocalizedText,
  type LocalizedExtra,
  type LocalizedText,
} from "@/lib/settings/localized";
import {
  DEFAULT_OPENING_HOURS,
  resolveOpeningHours,
  type OpeningHours,
} from "@/lib/settings/opening-hours";
import {
  DEFAULT_FULFILLMENT,
  normalizeFulfillmentSettings,
  type FulfillmentSettings,
} from "@/lib/fulfillment/settings";

export interface AppSettings {
  storeName: string;
  /** Arabic / English; `storeName` is the Hebrew (as saved until now). */
  storeNameI18n: LocalizedExtra;
  logoUrl: string;
  storeImageUrl: string;
  /** The picture on the admin login page; empty = the store image (then the built-in picture). */
  adminLoginImageUrl: string;
  showProductThumbnails: boolean;
  /** Email the owner once per printing outage (checked every 5 minutes). Off by default. */
  printFailureEmail: boolean;
  phone: string;
  address: string;
  /** Arabic / English; `address` is the Hebrew. */
  addressI18n: LocalizedExtra;
  hours: string;
  /** Optional note under the opening hours, per language. */
  hoursNote: LocalizedText;
  /** Short description of the business (footer), per language; empty = the built-in text. */
  about: LocalizedText;
  /**
   * Weekly schedule shown on the site. Null only when no schedule is stored and the legacy
   * `hours` text was customised (that text is then shown as before).
   */
  openingHours: OpeningHours | null;
  /** Pickup / delivery / dine-in options (defaults when nothing is stored). */
  fulfillment: FulfillmentSettings;
  currency: string;
  theme: {
    primary: string;
    accent: string;
    background: string;
  };
  seo: { title: string; description: string };
  social: { instagram: string; facebook: string; whatsapp: string };
  mapsUrl: string;
  faviconUrl: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  storeName: BRAND.name,
  storeNameI18n: {},
  addressI18n: {},
  hoursNote: {},
  about: {},
  logoUrl: BRAND.logo,
  storeImageUrl: BRAND.store,
  adminLoginImageUrl: "",
  showProductThumbnails: true,
  printFailureEmail: false,
  phone: "",
  address: "",
  hours: "Sun–Thu 7:00–22:00",
  openingHours: DEFAULT_OPENING_HOURS,
  fulfillment: DEFAULT_FULFILLMENT,
  currency: "ILS",
  theme: {
    primary: "#3D2B24",
    accent: "#007A80",
    background: "#F8F3ED",
  },
  seo: { title: BRAND.name, description: BRAND.taglineAlt },
  social: { instagram: "", facebook: "", whatsapp: "" },
  mapsUrl: "",
  faviconUrl: BRAND.logo,
};

function mapSettings(data: FirestoreSettings | undefined): AppSettings {
  if (!data) return DEFAULT_SETTINGS;
  return {
    storeName: data.storeName ?? DEFAULT_SETTINGS.storeName,
    storeNameI18n: normalizeLocalizedExtra(data.storeNameI18n),
    addressI18n: normalizeLocalizedExtra(data.addressI18n),
    hoursNote: normalizeLocalizedText(data.hoursNote),
    about: normalizeLocalizedText(data.about),
    logoUrl: data.logoUrl ?? DEFAULT_SETTINGS.logoUrl,
    storeImageUrl: data.storeImageUrl ?? DEFAULT_SETTINGS.storeImageUrl,
    adminLoginImageUrl: typeof data.adminLoginImageUrl === "string" ? data.adminLoginImageUrl : "",
    showProductThumbnails: data.showProductThumbnails ?? DEFAULT_SETTINGS.showProductThumbnails,
    printFailureEmail: data.printFailureEmail === true,
    phone: data.phone ?? "",
    address: data.address ?? "",
    hours: data.hours ?? DEFAULT_SETTINGS.hours,
    openingHours: resolveOpeningHours(data),
    fulfillment: normalizeFulfillmentSettings(data.fulfillment),
    currency: data.currency ?? "ILS",
    theme: data.theme ?? DEFAULT_SETTINGS.theme,
    seo: data.seo ?? DEFAULT_SETTINGS.seo,
    social: data.social ?? DEFAULT_SETTINGS.social,
    mapsUrl: data.mapsUrl ?? "",
    faviconUrl: data.faviconUrl ?? DEFAULT_SETTINGS.faviconUrl,
  };
}

export async function getSettings(): Promise<AppSettings> {
  try {
    const db = getDb();
    const snap = await getDoc(doc(db, COLLECTIONS.settings, "app"));
    if (!snap.exists()) return DEFAULT_SETTINGS;
    return mapSettings(snap.data() as FirestoreSettings);
  } catch (error) {
    throw new ServiceError(
      error instanceof Error ? error.message : "Failed to fetch settings",
      "SETTINGS_READ_FAILED"
    );
  }
}

export function subscribeToSettings(
  onData: (settings: AppSettings) => void,
  onError: (error: string) => void
): Unsubscribe {
  try {
    const db = getDb();
    return onSnapshot(
      doc(db, COLLECTIONS.settings, "app"),
      (snap) => {
        onData(mapSettings(snap.exists() ? (snap.data() as FirestoreSettings) : undefined));
      },
      (err) => onError(err.message)
    );
  } catch (error) {
    onError(error instanceof Error ? error.message : "Failed to subscribe");
    return () => {};
  }
}

export async function updateSettings(
  input: Partial<AppSettings>
): Promise<ServiceResult<AppSettings>> {
  try {
    const db = getDb();
    const ref = doc(db, COLLECTIONS.settings, "app");
    await setDoc(
      ref,
      { ...input, updatedAt: nowTimestamp() },
      { merge: true }
    );
    const snap = await getDoc(ref);
    return success(mapSettings(snap.data() as FirestoreSettings));
  } catch (error) {
    return failure(error, "Failed to update settings");
  }
}
