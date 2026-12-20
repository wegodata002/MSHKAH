export const PRINT_JOB_STATUSES = ["PENDING", "PRINTING", "PRINTED", "FAILED"] as const;
export type PrintJobStatus = (typeof PRINT_JOB_STATUSES)[number];

export const PRINT_JOB_TYPES = ["NEW_ORDER", "REPRINT", "TEST"] as const;
export type PrintJobType = (typeof PRINT_JOB_TYPES)[number];

export const PRINT_LOCALES = ["ar", "he", "en"] as const;
export type PrintLocale = (typeof PRINT_LOCALES)[number];

export const DEFAULT_PRINT_LOCALE: PrintLocale = "ar";
export const PRINT_STORE_ID = "mishkah";
export const PRINTER_DISPLAY_NAME = "MISHKAH Kitchen Printer";

export const MAX_PRINT_ATTEMPTS = 3;
/** After attempt 1 fails wait 10s; after attempt 2 fails wait 30s; then FAILED. */
export const PRINT_RETRY_DELAYS_MS = [0, 10_000, 30_000] as const;
export const STALE_PRINTING_MS = 2 * 60 * 1000;
export const AGENT_ONLINE_MS = 90_000;

export interface PrintJob {
  id: string;
  storeId: string;
  orderId: string | null;
  type: PrintJobType;
  status: PrintJobStatus;
  attempts: number;
  lastError: string | null;
  createdAt: string | null;
  printedAt: string | null;
  claimedAt: string | null;
  claimedBy: string | null;
  nextRetryAt: string | null;
  uniqueKey: string | null;
  locale: PrintLocale;
  printerIp?: string | null;
  printerPort?: number | null;
  /** Set when a failed job is sent again ("retry"): a "late" job is counted from here. */
  retriedAt?: string | null;
  /** Set when staff marked a failed job as handled (printed another way): no alert for it. */
  alertDismissedAt?: string | null;
}

export interface PrintAgentHeartbeat {
  agentId: string;
  hostname: string;
  version: string;
  lastSeenAt: string | null;
  printerConnectionStatus: "connected" | "disconnected" | "unknown";
  printerIp?: string | null;
  printerPort?: number | null;
}

export interface ReceiptModifierLine {
  label: string;
}

export interface ReceiptItemLine {
  quantity: number;
  name: string;
  lineTotal: number;
  modifiers: ReceiptModifierLine[];
  notes?: string;
}

export interface ReceiptModel {
  locale: PrintLocale;
  brand: string;
  brandSecondary?: string;
  headline: string;
  orderNumber: string;
  date: string;
  time: string;
  customerName: string;
  customerPhone?: string;
  items: ReceiptItemLine[];
  notes?: string;
  subtotal?: number;
  discount?: number;
  total: number;
  paymentLabel: string;
  pickupLabel: string;
  /** "dine_in" since print agent 1.1.0; agent 1.0.0 does not read it. */
  orderType?: "pickup" | "delivery" | "dine_in";
  /** Area and address in one line (as before). */
  deliveryAddress?: string;
  /**
   * Read by print agent 1.1.0 and up only (1.0.0 ignores them and keeps printing `notes`, which for a
   * delivery also carry the address line — so `notes` must stay as they are).
   */
  deliveryCity?: string;
  deliveryStreet?: string;
  /** What the customer wrote, without the delivery / address / table lines the checkout adds. "" = nothing. */
  customerNote?: string;
  createdTime?: string;
  isTest?: boolean;
}
