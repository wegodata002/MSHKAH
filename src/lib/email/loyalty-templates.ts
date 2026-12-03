import { emailShell, escapeHtml } from "@/lib/email/templates";
import { giftLabel, type GiftTerms } from "@/lib/loyalty/gift";
import { isolateEmailAmount } from "@/lib/email/price";
import { readCoffeeCupsForGift } from "@/lib/loyalty/coffee";

/**
 * "₪15" / "₪7.50" in the emails (no locale formatting library needed), kept in that order in
 * right-to-left text: without the isolate, Arabic shows "15₪".
 */
export function emailIls(n: number): string {
  return isolateEmailAmount(`₪${Number.isInteger(n) ? String(n) : n.toFixed(2)}`);
}

/**
 * Loyalty-club email templates, in the language the customer used on the site
 * (Hebrew / Arabic right-to-left, English left-to-right).
 *
 * No customer details in the subject line. They reuse the shared `emailShell` so they match the
 * rest of the Mishkat mail, and return the same `{ subject, html, text }` shape so
 * `sendMishkahEmail` can route them unchanged.
 */

export type ClubEmailLocale = "he" | "ar" | "en";

export function clubEmailLocale(value: unknown): ClubEmailLocale {
  return value === "ar" || value === "en" ? value : "he";
}

const DATE_LOCALES: Record<ClubEmailLocale, string> = { he: "he-IL", ar: "ar-u-nu-latn", en: "en-GB" };

/** 24.12.2026 / 24/12/2026, in Israel time. */
const RLM_MARKS = new RegExp(String.fromCharCode(0x200f), "g");

export function formatClubDate(iso: string, locale: ClubEmailLocale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(DATE_LOCALES[locale], {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: "Asia/Jerusalem",
  })
    .format(date)
    // Arabic puts right-to-left marks (U+200F) between the parts; inside the LTR span they reorder
    // "31/12/2026" into "312026/12/". The digits and slashes read correctly without them.
    .replace(RLM_MARKS, "");
}

const CODE_TEXT = {
  he: {
    subject: "קוד אימות למועדון משקאת",
    preheader: "קוד חד־פעמי להצטרפות למועדון",
    intro: (m: number) =>
      `הזן את הקוד הבא בדף ההצטרפות כדי לאמת את כתובת המייל שלך. הקוד תקף ל־${m} דקות ולשימוש חד־פעמי בלבד.`,
    welcomeLine: (g: string) => `אחרי האימות תקבלו קוד הנחה ${g} לקנייה הראשונה.`,
    welcomeMin: (m: string) => `בהזמנה מעל ${m}.`,
    ignore: "אם לא ביקשת את הקוד — אפשר להתעלם מההודעה. אימות המייל מוכיח גישה לתיבה בלבד ואינו משמש כאימות זהות מלא.",
    textValid: (m: number) => `תקף ל־${m} דקות, לשימוש חד־פעמי בלבד.`,
    textIgnore: "אם לא ביקשת, אפשר להתעלם מההודעה.",
  },
  ar: {
    subject: "رمز التحقق لنادي مشكاة",
    preheader: "رمز لمرة واحدة للانضمام إلى النادي",
    intro: (m: number) =>
      `أدخلوا الرمز التالي في صفحة النادي لتأكيد بريدكم الإلكتروني. الرمز صالح لمدة ${m} دقائق ولاستخدام واحد فقط.`,
    welcomeLine: (g: string) => `بعد التحقق ستحصلون على كود خصم ${g} لأول عملية شراء.`,
    welcomeMin: (m: string) => `لطلب فوق ${m}.`,
    ignore: "إذا لم تطلبوا هذا الرمز، يمكنكم تجاهل هذه الرسالة.",
    textValid: (m: number) => `صالح لمدة ${m} دقائق، لاستخدام واحد فقط.`,
    textIgnore: "إذا لم تطلبوا الرمز، يمكنكم تجاهل الرسالة.",
  },
  en: {
    subject: "Your Mishkat Club verification code",
    preheader: "A one-time code for the club",
    intro: (m: number) =>
      `Enter this code on the club page to verify your email. It is valid for ${m} minutes and can be used once.`,
    welcomeLine: (g: string) => `After verifying, you'll get a ${g} discount code for your first purchase.`,
    welcomeMin: (m: string) => `On an order over ${m}.`,
    ignore: "If you didn't ask for this code, you can ignore this email.",
    textValid: (m: number) => `Valid for ${m} minutes, one-time use.`,
    textIgnore: "If you didn't ask for it, you can ignore this email.",
  },
} as const;

export function renderClubVerificationCodeEmail(input: {
  code: string;
  minutesValid: number;
  locale?: ClubEmailLocale;
  /** Shown only to someone joining (not to a member logging in), when the welcome code is on: the gift as set now. */
  welcomeGift?: GiftTerms;
}): { subject: string; html: string; text: string } {
  const locale = clubEmailLocale(input.locale);
  const c = CODE_TEXT[locale];
  const safeCode = escapeHtml(input.code);
  const welcome = input.welcomeGift ? welcomeGiftLine(input.welcomeGift, locale) : "";
  const bodyHtml = `
<h1 style="margin:0 0 12px;font-size:22px;">${c.subject}</h1>
<p style="margin:0 0 16px;font-size:14px;line-height:1.6;">${c.intro(input.minutesValid)}</p>
<div dir="ltr" style="margin:20px 0;text-align:center;font-family:Menlo,Consolas,monospace;font-size:32px;letter-spacing:12px;font-weight:700;background:#F5F0EA;padding:16px;border-radius:12px;">${safeCode}</div>
${welcome ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;font-weight:700;color:#007A80;" data-welcome-line>🎁 ${welcome}</p>` : ""}
<p style="margin:0;font-size:12px;color:#6B5A52;line-height:1.6;">${c.ignore}</p>
`;
  return {
    subject: c.subject,
    html: emailShell({ title: c.subject, preheader: c.preheader, bodyHtml, locale }),
    text: `${c.subject}: ${input.code}\n${c.textValid(input.minutesValid)}\n${welcome ? `${welcome}\n` : ""}${c.textIgnore}`,
  };
}

/** "After verifying, you'll get a 10% discount code… (On an order over ₪50.)" — the email and the admin preview. */
export function welcomeGiftLine(gift: GiftTerms, locale: ClubEmailLocale): string {
  const c = CODE_TEXT[clubEmailLocale(locale)];
  const line = c.welcomeLine(giftLabel(gift, emailIls));
  return gift.minOrder > 0 ? `${line} ${c.welcomeMin(emailIls(gift.minOrder))}` : line;
}

/** "Your gift: 10% off" (welcome email). */
export function welcomeGiftTitle(gift: Pick<GiftTerms, "type" | "value">, locale: ClubEmailLocale): string {
  return WELCOME_TEXT[clubEmailLocale(locale)].giftTitle(giftLabel(gift, emailIls));
}

/** 3 → "3rd", 11 → "11th", 21 → "21st". */
export function englishOrdinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

const WELCOME_TEXT = {
  he: {
    subject: "ברוך הבא למועדון משקאת",
    preheader: "החברות שלך פעילה — צפה בכרטיס המועדון",
    title: (greeting: string) => `ברוך הבא למועדון משקאת${greeting}`,
    active: (earn: string) => `החברות שלך פעילה. בכל רכישה תצבור <strong>${earn}</strong>.`,
    earn: (points: number, price: string) => (points === 1 ? `נקודה על כל ${price}` : `${points} נקודות על כל ${price}`),
    pointValue: (v: string) => `כל נקודה שווה ${v}`,
    memberNo: "מספר חבר",
    giftTitle: (g: string) => `המתנה שלך: ${g} הנחה`,
    minOrder: (m: string) => `בהזמנה מעל ${m}`,
    firstPurchase: "לקנייה הראשונה",
    validUntil: (d: string) => `בתוקף עד ${d}`,
    howTitle: "איך משתמשים:",
    howSite: "באתר: מזינים את הקוד בעגלה (כשאתם מחוברים למועדון)",
    howCounter: "בקופה: מציגים את כרטיס החבר או אומרים את הקוד",
    oneTime: "לשימוש חד־פעמי.",
    cta: "צפייה בכרטיס המועדון",
    terms: "אישרת את תנאי המועדון בעת ההצטרפות.",
    marketing: " הסכמה לקבלת פרסום היא נפרדת ואפשר לשנות אותה בחשבון שלך בכל עת.",
    textWelcome: "ברוך הבא למועדון משקאת.",
    textEarn: (earn: string) => `צבירה: ${earn}`,
    textCard: "כרטיס המועדון",
    coffeeTitle: "כרטיס קפה",
    coffeeRule: (n: number) => `על כל ${n} כוסות — הכוס ה־${n + 1} במתנה`,
    coffeeAuto: "משקאות חמים בהזמנות שלך נספרים בכרטיס אוטומטית.",
  },
  ar: {
    subject: "أهلًا بكم في نادي مشكاة",
    preheader: "عضويتكم فعّالة — شاهدوا بطاقة النادي",
    title: (greeting: string) => `أهلًا بكم في نادي مشكاة${greeting}`,
    active: (earn: string) => `عضويتكم فعّالة. مع كل عملية شراء تجمعون <strong>${earn}</strong>.`,
    earn: (points: number, price: string) =>
      points === 1 ? `نقطة على كل ${price}` : points <= 10 ? `${points} نقاط على كل ${price}` : `${points} نقطة على كل ${price}`,
    pointValue: (v: string) => `كل نقطة تساوي ${v}`,
    memberNo: "رقم العضوية",
    giftTitle: (g: string) => `هديتكم: خصم ${g}`,
    minOrder: (m: string) => `لطلب فوق ${m}`,
    firstPurchase: "لأول عملية شراء",
    validUntil: (d: string) => `صالح حتى ${d}`,
    howTitle: "طريقة الاستخدام:",
    howSite: "في الموقع: أدخلوا الكود في السلة (وأنتم مسجّلون في النادي)",
    howCounter: "في الصندوق: اعرضوا بطاقة العضوية أو قولوا الكود",
    oneTime: "لاستخدام واحد فقط.",
    cta: "عرض بطاقة النادي",
    terms: "وافقتم على شروط النادي عند الانضمام.",
    marketing: " الموافقة على تلقي الإعلانات منفصلة ويمكن تغييرها في حسابكم في أي وقت.",
    textWelcome: "أهلًا بكم في نادي مشكاة.",
    textEarn: (earn: string) => `الجمع: ${earn}`,
    textCard: "بطاقة النادي",
    coffeeTitle: "بطاقة القهوة",
    coffeeRule: (n: number) => `كل ${n === 2 ? "كوبين" : n <= 10 ? `${n} أكواب` : `${n} كوبًا`} — الكوب رقم ${n + 1} هدية`,
    coffeeAuto: "المشروبات الساخنة في طلباتكم تُحتسب في البطاقة تلقائيًا.",
  },
  en: {
    subject: "Welcome to the Mishkat Club",
    preheader: "Your membership is active. See your club card",
    title: (greeting: string) => `Welcome to the Mishkat Club${greeting}`,
    active: (earn: string) => `Your membership is active. You earn <strong>${earn}</strong> you spend.`,
    earn: (points: number, price: string) => `${points} ${points === 1 ? "point" : "points"} for every ${price}`,
    pointValue: (v: string) => `Each point is worth ${v}`,
    memberNo: "Member number",
    giftTitle: (g: string) => `Your gift: ${g} off`,
    minOrder: (m: string) => `On an order over ${m}`,
    firstPurchase: "your first purchase",
    validUntil: (d: string) => `Valid until ${d}`,
    howTitle: "How to use it:",
    howSite: "On the site: enter the code in the cart (while logged in to the club)",
    howCounter: "At the counter: show your member card or say the code",
    oneTime: "One-time use.",
    cta: "View my club card",
    terms: "You accepted the club terms when you joined.",
    marketing: " Marketing consent is separate, and you can change it in your account at any time.",
    textWelcome: "Welcome to the Mishkat Club.",
    textEarn: (earn: string) => `Earning: ${earn}`,
    textCard: "Your club card",
    coffeeTitle: "Coffee card",
    coffeeRule: (n: number) => `Every ${n} cups, your ${englishOrdinal(n + 1)} cup is free`,
    coffeeAuto: "Hot drinks in your orders are added to the card automatically.",
  },
} as const;

export function renderClubWelcomeEmail(input: {
  memberNumber: string;
  displayName?: string;
  /** Earning "every ₪spendIls = points points" (Club settings). */
  earn: { spendIls: number; points: number };
  /** Value of one point (₪), only while points can be used (redemption on and approved); omitted otherwise. */
  pointValueIls?: number;
  accountUrl: string;
  showMarketingConsent: boolean;
  locale?: ClubEmailLocale;
  /** The member's welcome code, when one was given. */
  coupon?: { code: string; terms: GiftTerms; expiresAt: string };
  /** Coffee card, only while it is on (Club settings): N cups → the next one free; `fromOrders` = hot drinks in orders count by themselves. */
  coffee?: { cupsForGift: number; fromOrders: boolean };
}): { subject: string; html: string; text: string } {
  const locale = clubEmailLocale(input.locale);
  const w = WELCOME_TEXT[locale];
  const safeNumber = escapeHtml(input.memberNumber);
  const safeUrl = escapeHtml(input.accountUrl);
  const spendIls = input.earn.spendIls;
  const earnPoints = Number.isInteger(input.earn.points) && input.earn.points >= 1 ? input.earn.points : 1;
  const earn = w.earn(earnPoints, emailIls(spendIls));
  const pointValue = input.pointValueIls && input.pointValueIls > 0 ? w.pointValue(emailIls(input.pointValueIls)) : "";
  const greeting = input.displayName?.trim() ? `, ${escapeHtml(input.displayName.trim())}` : "";
  const coupon = input.coupon;
  const until = coupon ? formatClubDate(coupon.expiresAt, locale) : "";
  const coffee = input.coffee;
  const coffeeRule = coffee ? w.coffeeRule(readCoffeeCupsForGift(coffee.cupsForGift)) : "";
  const coffeeHtml = coffee
    ? `
<div class="mk-box" style="margin:0 0 12px;padding:12px 14px;border:1px solid #E6D9C8;border-radius:12px;background:#F5F0EA;" data-coffee-card>
  <div class="mk-strong" style="font-size:14px;font-weight:700;color:#3D2B24;">☕ ${w.coffeeTitle}</div>
  <div class="mk-strong" style="margin-top:2px;font-size:14px;line-height:1.6;color:#3D2B24;">${coffeeRule}</div>${
    coffee.fromOrders
      ? `
  <div class="mk-muted" style="margin-top:2px;font-size:13px;line-height:1.6;color:#6B5A52;" data-coffee-auto>${w.coffeeAuto}</div>`
      : ""
  }
</div>`
    : "";
  const couponHtml = coupon
    ? `
<div class="mk-coupon" style="margin:20px 0;padding:18px;border:2px dashed #007A80;border-radius:14px;background:#E6F6F7;text-align:center;" data-coupon>
  <div class="mk-strong" style="font-size:18px;font-weight:700;color:#3D2B24;">🎁 ${welcomeGiftTitle(coupon.terms, locale)}</div>
  <div class="mk-strong" style="margin-top:2px;font-size:14px;color:#3D2B24;">${w.firstPurchase}${coupon.terms.minOrder > 0 ? ` · ${w.minOrder(emailIls(coupon.terms.minOrder))}` : ""}</div>
  <div class="mk-code" dir="ltr" style="margin:12px auto 8px;display:inline-block;padding:10px 18px;background:#FFFFFF;border-radius:10px;font-family:Menlo,Consolas,monospace;font-size:24px;font-weight:700;letter-spacing:3px;color:#3D2B24;">${escapeHtml(coupon.code)}</div>
  <div class="mk-muted" style="font-size:13px;color:#6B5A52;">${w.validUntil(`<span dir="ltr">${escapeHtml(until)}</span>`)}</div>
</div>
<p style="margin:0 0 4px;font-size:14px;font-weight:700;">${w.howTitle}</p>
<ul style="margin:0 0 6px;padding-inline-start:20px;font-size:14px;line-height:1.7;">
  <li>${w.howSite}</li>
  <li>${w.howCounter}</li>
</ul>
<p class="mk-muted" style="margin:0 0 10px;font-size:13px;color:#6B5A52;">${w.oneTime}</p>`
    : "";
  const bodyHtml = `
<h1 style="margin:0 0 12px;font-size:22px;">${w.title(greeting)}</h1>
<p style="margin:0 0 10px;font-size:14px;line-height:1.6;">
  ${w.active(earn)}${pointValue ? `<br />${pointValue}.` : ""}
</p>
<p style="margin:0 0 10px;font-size:14px;line-height:1.6;">
  ${w.memberNo}: <strong dir="ltr">${safeNumber}</strong>
</p>${coffeeHtml}${couponHtml}
<div style="margin:22px 0;text-align:center;">
  <a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background:#007A80;color:#FFFFFF;border-radius:10px;text-decoration:none;font-weight:700;">${w.cta}</a>
</div>
<p class="mk-muted" style="margin:0;font-size:12px;color:#6B5A52;line-height:1.6;">
  ${w.terms}${input.showMarketingConsent ? w.marketing : ""}
</p>
`;
  return {
    subject: w.subject,
    html: emailShell({ title: w.subject, preheader: w.preheader, bodyHtml, locale, darkMode: true }),
    text:
      `${w.textWelcome}\n` +
      `${w.memberNo}: ${input.memberNumber}\n` +
      `${w.textEarn(earn)}\n` +
      (pointValue ? `${pointValue}\n` : "") +
      (coffee ? `${w.coffeeTitle}: ${coffeeRule}\n${coffee.fromOrders ? `${w.coffeeAuto}\n` : ""}` : "") +
      (coupon
        ? `${welcomeGiftTitle(coupon.terms, locale)} — ${w.firstPurchase}${coupon.terms.minOrder > 0 ? ` (${w.minOrder(emailIls(coupon.terms.minOrder))})` : ""}: ${coupon.code}\n${w.validUntil(until)}\n` +
          `${w.howTitle}\n- ${w.howSite}\n- ${w.howCounter}\n${w.oneTime}\n`
        : "") +
      `${w.textCard}: ${input.accountUrl}`,
  };
}
