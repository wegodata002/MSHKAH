import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPrice(price: number): string {
  return `${price.toFixed(2)} ₪`;
}

/** Left-to-right isolate (U+2066 … U+2069): keeps "39.00 ₪" in that order inside Hebrew / Arabic text. */
const LRI = "⁦";
const PDI = "⁩";

/**
 * A price for the screen: same text as {@link formatPrice}, wrapped in an invisible LTR isolate so
 * it reads "39.00 ₪" on every page and in every language (without it, an RTL paragraph shows
 * "₪ 39.00"). Negative amounts keep the minus inside: "-10.00 ₪". Not for printing / plain text.
 */
export function displayPrice(price: number): string {
  return `${LRI}${formatPrice(price)}${PDI}`;
}

/** An amount taken off, with the typographic minus: "−5.00 ₪", kept in that order like {@link displayPrice}. */
export function displayAmountOff(amount: number): string {
  return `${LRI}−${formatPrice(amount)}${PDI}`;
}

import type { Locale } from "@/lib/i18n/types";

const LOCALE_TAGS: Record<Locale, string> = {
  he: "he-IL",
  ar: "ar-IL",
  en: "en-IL",
};

export function formatDate(date: string, locale: Locale = "he"): string {
  return new Intl.DateTimeFormat(LOCALE_TAGS[locale], {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}

export function formatDateShort(date: string, locale: Locale = "he"): string {
  return new Intl.DateTimeFormat(LOCALE_TAGS[locale], {
    day: "numeric",
    month: "short",
  }).format(new Date(date));
}

export function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}
