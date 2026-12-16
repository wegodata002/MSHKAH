import { BRAND_COLORS } from "@/lib/brand";
import { getPublicSiteUrl } from "@/lib/email/config";
import { formatEmailPrice } from "@/lib/email/price";
import type { OrderChange } from "@/lib/email/significant-diff";
import { formatJerusalemDateTime } from "@/lib/orders/time";
import { BUSINESS_TIMEZONE } from "@/lib/orders/status";
import { tableDisplayName } from "@/lib/fulfillment/settings";

const COLORS = {
  primary: BRAND_COLORS.primary,
  accent: BRAND_COLORS.accent,
  cream: BRAND_COLORS.cream,
  warmWhite: BRAND_COLORS.warmWhite,
  muted: "#6B5A52",
  border: "#E6D9C8",
  danger: "#B42318",
  warning: "#B54708",
  info: "#026AA2",
};

export type EmailBadgeKind = "new" | "updated" | "cancelled" | "critical" | "test";

const BADGE: Record<EmailBadgeKind, { bg: string; color: string; label: Record<"he" | "ar" | "en", string> }> = {
  new: { bg: "#E6F6F7", color: COLORS.accent, label: { he: "הזמנה חדשה", ar: "طلب جديد", en: "New order" } },
  updated: { bg: "#EFF8FF", color: COLORS.info, label: { he: "עדכון הזמנה", ar: "تحديث الطلب", en: "Order updated" } },
  cancelled: { bg: "#FEF3F2", color: COLORS.danger, label: { he: "ביטול הזמנה", ar: "إلغاء الطلب", en: "Order cancelled" } },
  critical: { bg: "#FFFAEB", color: COLORS.warning, label: { he: "תקלה", ar: "خلل", en: "Problem" } },
  test: { bg: "#F5F0EA", color: COLORS.muted, label: { he: "בדיקה", ar: "اختبار", en: "Test" } },
};

/** The badge's text in the email's language (customer emails follow the customer; staff emails stay Hebrew). */
export function emailBadgeLabel(kind: EmailBadgeKind, locale: "he" | "ar" | "en" = "he"): string {
  return BADGE[kind].label[locale] ?? BADGE[kind].label.he;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function emailShell(opts: {
  title: string;
  preheader?: string;
  badge?: EmailBadgeKind;
  bodyHtml: string;
  /** Language of the email: Hebrew/Arabic right-to-left, English left-to-right. Default Hebrew. */
  locale?: "he" | "ar" | "en";
  /**
   * Dark-mode colours for mail apps that follow the reader's setting (Apple Mail, Outlook, …).
   * Only the club welcome email asks for it; every other email stays exactly as it was.
   */
  darkMode?: boolean;
}): string {
  const lang = opts.locale ?? "he";
  const dir = lang === "en" ? "ltr" : "rtl";
  const align = dir === "rtl" ? "right" : "left";
  const siteUrl = getPublicSiteUrl();
  const logoUrl = `${siteUrl}/logo-transparent.png`;
  const badge = opts.badge ? BADGE[opts.badge] : null;
  const dark = opts.darkMode === true;
  /** ` class="…"` only in a dark-mode email, so the other emails' HTML does not change. */
  const cls = (name: string) => (dark ? ` class="${name}"` : "");
  const preheader = opts.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(opts.preheader)}</div>`
    : "";

  return `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(opts.title)}</title>${dark ? EMAIL_DARK_HEAD : ""}
</head>
<body dir="${dir}"${cls("mk-bg")} style="margin:0;padding:0;background:${COLORS.cream};font-family:Arial,Helvetica,sans-serif;color:${COLORS.primary};">
  ${preheader}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"${cls("mk-bg")} style="background:${COLORS.cream};padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"${cls("mk-card")} style="max-width:560px;background:${COLORS.warmWhite};border-radius:16px;overflow:hidden;border:1px solid ${COLORS.border};">
          <tr>
            <td style="background:${COLORS.primary};padding:22px 24px;text-align:center;">
              <img src="${logoUrl}" alt="MISHKAT CAFE" width="72" height="63" style="display:inline-block;border:0;outline:none;max-width:72px;height:auto;" />
              <div style="margin-top:10px;font-size:20px;font-weight:700;letter-spacing:0.04em;color:${COLORS.warmWhite};">MISHKAT CAFE</div>
              ${
                badge
                  ? `<div style="margin-top:12px;display:inline-block;padding:6px 14px;border-radius:999px;background:${badge.bg};color:${badge.color};font-size:12px;font-weight:700;">${escapeHtml(badge.label[lang] ?? badge.label.he)}</div>`
                  : ""
              }
            </td>
          </tr>
          <tr>
            <td dir="${dir}"${cls("mk-card mk-text")} style="padding:28px 24px;text-align:${align};">
              ${opts.bodyHtml}
            </td>
          </tr>
          <tr>
            <td${cls("mk-foot")} style="padding:18px 24px;background:${COLORS.cream};border-top:1px solid ${COLORS.border};text-align:center;">
              <div${cls("mk-strong")} style="font-size:13px;font-weight:700;color:${COLORS.primary};">MISHKAT CAFE</div>
              <div${cls("mk-muted")} style="margin-top:4px;font-size:12px;color:${COLORS.muted};">Coffee • Crêpes • Desserts</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Dark mode for the club welcome email. Mail apps that follow the reader's setting use the media
 * query (Apple Mail, iOS, Outlook for Mac); Outlook.com marks its dark mode with [data-ogsc] /
 * [data-ogsb]. Gmail ignores both and darkens the light colours itself, so the light design has
 * to stay readable there too. The brown header and the turquoise button stay as they are in both.
 */
export const EMAIL_DARK = {
  page: "#14100E",
  card: "#1F1A17",
  text: "#F3ECE4",
  muted: "#C9B8AA",
  border: "#3A302B",
  couponBg: "#0E3436",
  couponBorder: "#3FB8BE",
  codeBg: "#2A2320",
  accentText: "#5FD0D6",
} as const;

const darkRules = (p: string) => `
      ${p}.mk-bg { background:${EMAIL_DARK.page} !important; }
      ${p}.mk-card { background:${EMAIL_DARK.card} !important; border-color:${EMAIL_DARK.border} !important; }
      ${p}.mk-text, ${p}.mk-text h1, ${p}.mk-text p, ${p}.mk-text li, ${p}.mk-strong { color:${EMAIL_DARK.text} !important; }
      ${p}.mk-muted { color:${EMAIL_DARK.muted} !important; }
      ${p}.mk-foot { background:${EMAIL_DARK.page} !important; border-color:${EMAIL_DARK.border} !important; }
      ${p}.mk-coupon { background:${EMAIL_DARK.couponBg} !important; border-color:${EMAIL_DARK.couponBorder} !important; }
      ${p}.mk-code { background:${EMAIL_DARK.codeBg} !important; color:${EMAIL_DARK.text} !important; }
      ${p}.mk-box { background:${EMAIL_DARK.codeBg} !important; border-color:${EMAIL_DARK.border} !important; }
      ${p}.mk-accent { color:${EMAIL_DARK.accentText} !important; }`;

/** In <head> of a dark-mode email only. */
export const EMAIL_DARK_HEAD = `
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    @media (prefers-color-scheme: dark) {${darkRules("")}
    }${darkRules("[data-ogsc] ")}${darkRules("[data-ogsb] ")}
  </style>`;

function ctaButton(url: string, label: string): string {
  return `
    <div style="margin-top:24px;text-align:center;">
      <a href="${escapeHtml(url)}" style="display:inline-block;background:${COLORS.accent};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:14px;font-weight:700;">
        ${escapeHtml(label)}
      </a>
    </div>`;
}

export function renderTestEmailHtml(): { subject: string; html: string; text: string } {
  const subject = "MISHKAT CAFE — בדיקת מערכת המיילים";
  const html = emailShell({
    title: subject,
    badge: "test",
    preheader: "מערכת המיילים מחוברת בהצלחה",
    bodyHtml: `
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:${COLORS.primary};text-align:center;">MISHKAT CAFE</h1>
      <p style="margin:0 0 10px;font-size:16px;line-height:1.6;text-align:center;color:${COLORS.primary};">
        מערכת המיילים מחוברת בהצלחה.
      </p>
      <p style="margin:0;font-size:14px;line-height:1.6;text-align:center;color:${COLORS.muted};">
        זהו מייל בדיקה שנשלח באמצעות Brevo.
      </p>
    `,
  });
  return {
    subject,
    html,
    text: "MISHKAT CAFE\n\nמערכת המיילים מחוברת בהצלחה.\nזהו מייל בדיקה שנשלח באמצעות Brevo.",
  };
}

export type OrderEmailItem = {
  productName: string;
  quantity: number;
  price: number;
  modifiers?: Array<{ optionName: string; quantity?: number }>;
  notes?: string;
  kitchenNotes?: string[];
};

export type OrderEmailBase = {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  items: OrderEmailItem[];
  total: number;
  paymentMethod?: string;
  paymentStatus?: string;
  orderType?: "pickup" | "delivery" | "dine_in";
  tableArea?: "inside" | "outside";
  tableNumber?: number;
  pickupTime?: string;
  deliveryZoneName?: string;
  deliveryAddress?: string;
  status?: string;
  notes?: string;
  viewUrl: string;
};

/** Order date and 24-hour time on the café's clock — emails are built on the server (UTC). */
export function formatDateHe(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: iso, time: "" };
  return {
    date: d.toLocaleDateString("he-IL", {
      timeZone: BUSINESS_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }),
    time: d.toLocaleTimeString("he-IL", {
      timeZone: BUSINESS_TIMEZONE,
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    }),
  };
}

function paymentLabel(method?: string): string {
  if (!method) return "—";
  if (method === "cash") return "מזומן";
  if (method === "card") return "אשראי — HYP";
  return method;
}

function fulfillmentLabel(type?: "pickup" | "delivery" | "dine_in"): string {
  if (type === "delivery") return "משלוח";
  if (type === "dine_in") return "ישיבה במקום";
  return "איסוף עצמי מהעסק";
}

function statusLabel(status?: string): string {
  const map: Record<string, string> = {
    pending: "ממתין",
    confirmed: "אושר",
    preparing: "בהכנה",
    ready: "מוכן",
    delivered: "הושלם",
    cancelled: "בוטל",
  };
  return status ? map[status] ?? status : "—";
}

function itemsHtml(items: OrderEmailItem[]): string {
  return items
    .map((item) => {
      const modifiers = (item.modifiers ?? [])
        .map(
          (m) =>
            `<div style="padding-right:14px;font-size:13px;color:${COLORS.muted};line-height:1.5;">${escapeHtml(m.optionName)}</div>`
        )
        .join("");
      const notes = [...(item.kitchenNotes ?? []), ...(item.notes ? [item.notes] : [])]
        .filter(Boolean)
        .map(
          (n) =>
            `<div style="padding-right:14px;font-size:12px;color:${COLORS.muted};font-style:italic;">${escapeHtml(n)}</div>`
        )
        .join("");
      return `
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid ${COLORS.border};vertical-align:top;">
            <div style="font-size:15px;font-weight:700;color:${COLORS.primary};">
              ${item.quantity} × ${escapeHtml(item.productName)}
            </div>
            ${modifiers}
            ${notes}
          </td>
          <td style="padding:10px 0;border-bottom:1px solid ${COLORS.border};vertical-align:top;text-align:left;white-space:nowrap;font-size:14px;color:${COLORS.primary};">
            ${formatEmailPrice(item.price * item.quantity)}
          </td>
        </tr>`;
    })
    .join("");
}

function customerBlock(payload: OrderEmailBase, extraRows?: string): string {
  const { date, time } = formatDateHe(payload.createdAt);
  return `
    <div style="margin-bottom:18px;padding:14px 16px;border-radius:12px;background:${COLORS.cream};border:1px solid ${COLORS.border};">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.04em;color:${COLORS.muted};margin-bottom:10px;">פרטי הזמנה</div>
      <div style="font-size:14px;line-height:1.7;color:${COLORS.primary};">
        <div><strong>שם:</strong> ${escapeHtml(payload.customerName)}</div>
        ${payload.customerPhone ? `<div><strong>טלפון:</strong> ${escapeHtml(payload.customerPhone)}</div>` : ""}
        ${payload.customerEmail ? `<div><strong>אימייל:</strong> ${escapeHtml(payload.customerEmail)}</div>` : ""}
        <div><strong>תאריך:</strong> ${escapeHtml(date)}</div>
        ${time ? `<div><strong>שעה:</strong> ${escapeHtml(time)}</div>` : ""}
        <div><strong>סוג:</strong> ${escapeHtml(fulfillmentLabel(payload.orderType))}</div>
        ${payload.orderType === "dine_in" && payload.tableArea && payload.tableNumber ? `<div style="font-size:18px;"><strong>${escapeHtml(tableDisplayName({ area: payload.tableArea, number: payload.tableNumber }, "he"))}</strong></div>` : ""}
        ${payload.orderType === "pickup" && payload.pickupTime ? `<div><strong>שעת איסוף:</strong> ${escapeHtml(payload.pickupTime)}</div>` : ""}
        ${payload.orderType === "delivery" && payload.deliveryZoneName ? `<div><strong>אזור:</strong> ${escapeHtml(payload.deliveryZoneName)}</div>` : ""}
        ${payload.orderType === "delivery" && payload.deliveryAddress ? `<div><strong>כתובת:</strong> ${escapeHtml(payload.deliveryAddress)}</div>` : ""}
        <div><strong>תשלום:</strong> ${escapeHtml(paymentLabel(payload.paymentMethod))}</div>
        <div><strong>סטטוס:</strong> ${escapeHtml(statusLabel(payload.status))}</div>
        ${extraRows ?? ""}
      </div>
    </div>`;
}

function notesBlock(notes?: string): string {
  if (!notes?.trim()) return "";
  return `
    <div style="margin:18px 0 0;padding:14px 16px;border-radius:12px;background:#FFF4E5;border:1px solid #F0D2A8;">
      <div style="font-size:12px;font-weight:700;color:${COLORS.primary};margin-bottom:6px;">הערת הזמנה</div>
      <div style="font-size:14px;line-height:1.55;color:${COLORS.primary};white-space:pre-wrap;">${escapeHtml(notes.trim())}</div>
    </div>`;
}

function totalBlock(total: number): string {
  return `
    <div style="margin-top:16px;padding-top:14px;border-top:2px solid ${COLORS.primary};text-align:center;">
      <div style="font-size:13px;color:${COLORS.muted};">סה״כ לתשלום</div>
      <div style="font-size:24px;font-weight:700;color:${COLORS.primary};margin-top:4px;">${formatEmailPrice(total)}</div>
    </div>`;
}

/** @deprecated use OrderEmailBase */
export type NewOrderEmailPayload = OrderEmailBase;
/** @deprecated use OrderEmailItem */
export type NewOrderEmailItem = OrderEmailItem;

export function renderNewOrderEmail(payload: OrderEmailBase): {
  subject: string;
  html: string;
  text: string;
} {
  const paidCard =
    payload.paymentMethod === "card" || payload.paymentStatus === "paid";
  const subject = paidCard
    ? `הזמנה חדשה שולמה באשראי — #${payload.orderNumber} — ${formatEmailPrice(payload.total, "text")}`
    : `הזמנה חדשה #${payload.orderNumber} | MISHKAT CAFE`;
  const html = emailShell({
    title: subject,
    badge: "new",
    preheader: `התקבלה הזמנה חדשה #${payload.orderNumber}`,
    bodyHtml: `
      <h1 style="margin:0 0 6px;font-size:22px;line-height:1.3;text-align:center;color:${COLORS.primary};">הזמנה חדשה התקבלה</h1>
      <p style="margin:0 0 22px;text-align:center;font-size:15px;color:${COLORS.accent};font-weight:700;">
        הזמנה #${escapeHtml(payload.orderNumber)}
      </p>
      ${customerBlock(
        payload,
        paidCard
          ? `<div><strong>ספק תשלום:</strong> HYP</div><div><strong>סטטוס תשלום:</strong> PAID</div>`
          : undefined
      )}
      <div style="font-size:12px;font-weight:700;letter-spacing:0.04em;color:${COLORS.muted};margin-bottom:8px;">פרטי ההזמנה</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemsHtml(payload.items)}</table>
      ${totalBlock(payload.total)}
      ${notesBlock(payload.notes)}
      ${ctaButton(payload.viewUrl, "פתיחת ההזמנה")}
    `,
  });
  return {
    subject,
    html,
    text: `MISHKAT CAFE\nהזמנה חדשה #${payload.orderNumber}\nלקוח: ${payload.customerName}\nסה״כ: ${formatEmailPrice(payload.total, "text")}\n${payload.viewUrl}`,
  };
}

export function renderOrderUpdatedEmail(
  payload: OrderEmailBase & { changes: OrderChange[] }
): { subject: string; html: string; text: string } {
  const subject = `הזמנה #${payload.orderNumber} עודכנה | MISHKAT CAFE`;
  const changesHtml = payload.changes
    .map(
      (c) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid ${COLORS.border};font-size:14px;">
          <div style="font-weight:700;color:${COLORS.primary};">${escapeHtml(c.label)}</div>
          <div style="color:${COLORS.muted};margin-top:4px;">${escapeHtml(c.before)} → <strong style="color:${COLORS.primary};">${escapeHtml(c.after)}</strong></div>
        </td>
      </tr>`
    )
    .join("");

  const html = emailShell({
    title: subject,
    badge: "updated",
    preheader: `הזמנה #${payload.orderNumber} עודכנה`,
    bodyHtml: `
      <h1 style="margin:0 0 6px;font-size:22px;line-height:1.3;text-align:center;color:${COLORS.primary};">הזמנה עודכנה</h1>
      <p style="margin:0 0 22px;text-align:center;font-size:15px;color:${COLORS.info};font-weight:700;">
        הזמנה #${escapeHtml(payload.orderNumber)}
      </p>
      ${customerBlock(payload)}
      <div style="font-size:12px;font-weight:700;letter-spacing:0.04em;color:${COLORS.muted};margin-bottom:8px;">מה השתנה</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${changesHtml}</table>
      <div style="margin-top:18px;font-size:12px;font-weight:700;letter-spacing:0.04em;color:${COLORS.muted};margin-bottom:8px;">מצב נוכחי</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemsHtml(payload.items)}</table>
      ${totalBlock(payload.total)}
      ${notesBlock(payload.notes)}
      ${ctaButton(payload.viewUrl, "פתיחת ההזמנה")}
    `,
  });
  return {
    subject,
    html,
    text: `MISHKAT CAFE\nהזמנה #${payload.orderNumber} עודכנה\n${payload.changes.map((c) => `${c.label}: ${c.before} → ${c.after}`).join("\n")}`,
  };
}

export function renderOrderCancelledEmail(
  payload: OrderEmailBase & { cancelReason?: string }
): { subject: string; html: string; text: string } {
  const subject = `הזמנה #${payload.orderNumber} בוטלה | MISHKAT CAFE`;
  const reasonRow = payload.cancelReason
    ? `<div><strong>סיבת ביטול:</strong> ${escapeHtml(payload.cancelReason)}</div>`
    : "";
  const html = emailShell({
    title: subject,
    badge: "cancelled",
    preheader: `הזמנה #${payload.orderNumber} בוטלה`,
    bodyHtml: `
      <h1 style="margin:0 0 6px;font-size:22px;line-height:1.3;text-align:center;color:${COLORS.danger};">הזמנה בוטלה</h1>
      <p style="margin:0 0 22px;text-align:center;font-size:15px;color:${COLORS.danger};font-weight:700;">
        הזמנה #${escapeHtml(payload.orderNumber)}
      </p>
      ${customerBlock(payload, reasonRow)}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemsHtml(payload.items)}</table>
      ${totalBlock(payload.total)}
      ${notesBlock(payload.notes)}
      ${ctaButton(payload.viewUrl, "פתיחת ההזמנה")}
    `,
  });
  return {
    subject,
    html,
    text: `MISHKAT CAFE\nהזמנה #${payload.orderNumber} בוטלה\n${payload.cancelReason ?? ""}\n${payload.viewUrl}`,
  };
}

export function renderCriticalCheckoutFailureEmail(payload: {
  message: string;
  code?: string;
  occurredAt: string;
}): { subject: string; html: string; text: string } {
  const subject = "תקלה בתהליך הזמנה | MISHKAT CAFE";
  const { date, time } = formatDateHe(payload.occurredAt);
  const html = emailShell({
    title: subject,
    badge: "critical",
    preheader: "תקלה בתהליך הזמנה",
    bodyHtml: `
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;text-align:center;color:${COLORS.warning};">תקלה בתהליך הזמנה</h1>
      <p style="margin:0 0 16px;text-align:center;font-size:14px;color:${COLORS.muted};">
        לקוח ניסה לבצע הזמנה והמערכת נכשלה לפני שמירה מוצלחת.
      </p>
      <div style="padding:14px 16px;border-radius:12px;background:#FFFAEB;border:1px solid #FEDF89;font-size:14px;line-height:1.7;color:${COLORS.primary};">
        <div><strong>זמן:</strong> ${escapeHtml(date)}${time ? ` ${escapeHtml(time)}` : ""}</div>
        ${payload.code ? `<div><strong>קוד:</strong> ${escapeHtml(payload.code)}</div>` : ""}
        <div><strong>פירוט:</strong> ${escapeHtml(payload.message.slice(0, 400))}</div>
      </div>
    `,
  });
  return {
    subject,
    html,
    text: `MISHKAT CAFE\nתקלה בתהליך הזמנה\n${payload.code ?? ""}\n${payload.message}`,
  };
}

export function renderOverdueOrderEmail(payload: {
  orderNumber: string;
  statusLabel: string;
  waitLabel: string;
  total: number;
  customerName: string;
  customerPhone?: string;
  createdAt: string;
  viewUrl: string;
  escalation?: boolean;
}): { subject: string; html: string; text: string } {
  const subject = payload.escalation
    ? `تنبيه عاجل — الطلب ما زال بدون معالجة — #${payload.orderNumber}`
    : `تنبيه طلب متأخر — #${payload.orderNumber}`;
  const when = formatJerusalemDateTime(payload.createdAt);
  const html = emailShell({
    title: subject,
    badge: "critical",
    preheader: "طلب يحتاج إلى متابعة",
    bodyHtml: `
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;text-align:center;color:${COLORS.warning};">طلب يحتاج إلى متابعة</h1>
      <div style="padding:14px 16px;border-radius:12px;background:#FFFAEB;border:1px solid #FEDF89;font-size:14px;line-height:1.8;color:${COLORS.primary};">
        <div><strong>رقم الطلب:</strong> ${escapeHtml(payload.orderNumber)}</div>
        <div><strong>الحالة:</strong> ${escapeHtml(payload.statusLabel)}</div>
        <div><strong>مدة الانتظار:</strong> ${escapeHtml(payload.waitLabel)}</div>
        <div><strong>المبلغ:</strong> ${formatEmailPrice(payload.total)}</div>
        <div><strong>العميل:</strong> ${escapeHtml(payload.customerName || "—")}</div>
        <div><strong>الهاتف:</strong> ${escapeHtml(payload.customerPhone || "—")}</div>
        <div><strong>وقت الطلب:</strong> ${escapeHtml(when)}</div>
      </div>
      ${ctaButton(payload.viewUrl, "فتح الطلب في لوحة الإدارة")}
    `,
  });
  return {
    subject,
    html,
    text: [
      "طلب يحتاج إلى متابعة",
      payload.orderNumber,
      payload.statusLabel,
      payload.waitLabel,
      formatEmailPrice(payload.total, "text"),
      payload.viewUrl,
    ].join("\n"),
  };
}

export type PrintFailureEmailKind = "agent_offline" | "printer_offline" | "failed" | "late";

/** Owner alert: printing stopped (one email per outage), in Arabic like the overdue-order email. */
export function renderPrintFailureEmail(payload: {
  kinds: PrintFailureEmailKind[];
  failedCount: number;
  lateCount: number;
  orderNumbers: string[];
  lastError: string | null;
  startedAt: string;
  printerUrl: string;
}): { subject: string; html: string; text: string } {
  const subject = "تنبيه — مشكلة في طباعة الطلبات | MISHKAT CAFE";
  const lines = payload.kinds.map((kind) => {
    if (kind === "agent_offline") return "كمبيوتر الطباعة مطفأ أو غير متصل بالإنترنت";
    if (kind === "printer_offline") return "الطابعة لا ترد — تأكدوا أنها مشغّلة ومتصلة بالشبكة";
    if (kind === "failed") return `${payload.failedCount} طلبات لم تُطبع`;
    return `${payload.lateCount} طلبات تنتظر الطباعة أكثر من دقيقتين`;
  });
  const since = formatJerusalemDateTime(payload.startedAt);
  const html = emailShell({
    title: subject,
    badge: "critical",
    locale: "ar",
    preheader: "الطلبات لا تُطبع في المطبخ",
    bodyHtml: `
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;text-align:center;color:${COLORS.warning};">الطلبات لا تُطبع في المطبخ</h1>
      <div style="padding:14px 16px;border-radius:12px;background:#FFFAEB;border:1px solid #FEDF89;font-size:14px;line-height:1.8;color:${COLORS.primary};">
        ${lines.map((line) => `<div>• ${escapeHtml(line)}</div>`).join("")}
        ${payload.orderNumbers.length ? `<div><strong>أرقام الطلبات:</strong> ${escapeHtml(payload.orderNumbers.join("، "))}</div>` : ""}
        <div><strong>منذ:</strong> ${escapeHtml(since)}</div>
        ${payload.lastError ? `<div style="color:${COLORS.muted};font-size:12px;"><strong>الخطأ:</strong> <span dir="ltr">${escapeHtml(payload.lastError.slice(0, 200))}</span></div>` : ""}
      </div>
      <p style="margin:16px 0 0;text-align:center;font-size:13px;color:${COLORS.muted};">لن تصل رسالة أخرى عن هذه المشكلة. عند حلّها يختفي التنبيه من الشاشات تلقائياً.</p>
      ${ctaButton(payload.printerUrl, "فتح صفحة الطابعة")}
    `,
  });
  return {
    subject,
    html,
    text: ["الطلبات لا تُطبع في المطبخ", ...lines, payload.orderNumbers.join("، "), since, payload.printerUrl]
      .filter(Boolean)
      .join("\n"),
  };
}

const PAID_VIA_AR: Record<string, string> = {
  cash_counter: "نقداً في الصندوق",
  counter_card: "بطاقة في الصندوق",
  waiter_cash: "نقداً للنادل",
  waiter_card: "بطاقة للنادل",
  courier_cash: "نقداً للمرسال",
  courier_card: "بطاقة للمرسال",
};

/** To the manager: the site card payment went through after the order was paid to the staff — refund it in HYP. */
export function renderDuplicateCardPaymentEmail(payload: {
  orderNumber: string;
  amount: number;
  transactionId: string;
  paidVia: string;
  paidBy: string;
  orderUrl: string;
}): { subject: string; html: string; text: string } {
  const subject = `تنبيه — دفع مزدوج للطلب ${payload.orderNumber} | MISHKAT CAFE`;
  const amount = `₪${payload.amount.toFixed(2)}`;
  const paidTo = PAID_VIA_AR[payload.paidVia] ?? payload.paidVia;
  const lines = [
    `رقم الطلب: ${payload.orderNumber}`,
    `المبلغ بالبطاقة عبر الموقع: ${amount}`,
    `دُفع قبل ذلك: ${paidTo}${payload.paidBy ? ` (${payload.paidBy})` : ""}`,
    `رقم العملية في HYP: ${payload.transactionId}`,
  ];
  const html = emailShell({
    title: subject,
    badge: "critical",
    locale: "ar",
    preheader: "يجب إرجاع المبلغ للزبون في HYP",
    bodyHtml: `
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;text-align:center;color:${COLORS.warning};">دفع مزدوج — يجب إرجاع المبلغ</h1>
      <p style="margin:0 0 12px;text-align:center;font-size:14px;color:${COLORS.primary};">دفع الزبون بالبطاقة على الموقع بعد أن سُجّل الطلب مدفوعاً في المقهى. أرجعوا مبلغ البطاقة في HYP.</p>
      <div style="padding:14px 16px;border-radius:12px;background:#FFFAEB;border:1px solid #FEDF89;font-size:14px;line-height:1.8;color:${COLORS.primary};">
        ${lines.map((line) => `<div>• ${escapeHtml(line)}</div>`).join("")}
      </div>
      ${ctaButton(payload.orderUrl, "فتح الطلب")}
    `,
  });
  return {
    subject,
    html,
    text: ["دفع مزدوج — يجب إرجاع المبلغ في HYP", ...lines, payload.orderUrl].join("\n"),
  };
}
