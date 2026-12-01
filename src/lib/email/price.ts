/** Left-to-right isolate (U+2066 … U+2069), as on the site (displayPrice). Written as code points so they are visible here. */
const LRI = String.fromCharCode(0x2066);
const PDI = String.fromCharCode(0x2069);

/**
 * A price in an email: "18.00 ₪", kept in that order inside Hebrew and Arabic emails too.
 * Without it, a right-to-left email shows "₪ 18.00".
 * - "html" (default): an LTR span, for the email body.
 * - "text": the amount between invisible LTR-isolate marks, for the subject and the plain-text part.
 */
export function formatEmailPrice(amount: number, mode: "html" | "text" = "html"): string {
  const value = `${amount.toFixed(2)} ₪`;
  return mode === "html"
    ? `<span dir="ltr" style="unicode-bidi:isolate;white-space:nowrap;">${value}</span>`
    : `${LRI}${value}${PDI}`;
}

/**
 * The club emails' short form "₪15" / "₪7.50", isolated the same way. These strings go into both
 * the HTML and the text part, so the invisible marks are used in both. In Arabic, without them,
 * "₪15" after Arabic letters is drawn as "15₪".
 */
export function isolateEmailAmount(value: string): string {
  return `${LRI}${value}${PDI}`;
}
