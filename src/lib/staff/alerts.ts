/**
 * New-work alerts on the staff screens (pure parts): what is new since the last check, and the tab
 * title badge. The browser side (sound, vibration, title) is in `features/staff/use-work-alerts.ts`.
 */

/** "(2) MISHKAT" while there is unseen new work; the plain title otherwise. */
export function titleWithBadge(base: string, count: number): string {
  const clean = base.replace(/^\(\d+\)\s*/, "");
  return count > 0 ? `(${count}) ${clean}` : clean;
}

/** Courier: deliveries assigned since the last check that still need them (not delivered / cancelled). */
export function newCourierWork(
  previousIds: ReadonlySet<string> | null,
  list: readonly { id: string; stage: string }[]
): string[] {
  if (!previousIds) return []; // first load: nothing is "new"
  return list.filter((d) => !previousIds.has(d.id) && d.stage !== "delivered" && d.stage !== "cancelled").map((d) => d.id);
}

export type WaiterAlertOrder = { id: string; orderNumber: string; tableId: string; stage: string };

/**
 * Waiter: a new order at a table (from a guest or another waiter; not one this screen just sent),
 * and an order that became ready to serve.
 */
export function newWaiterWork(
  previous: ReadonlyMap<string, string> | null,
  orders: readonly WaiterAlertOrder[],
  sentHere: ReadonlySet<string> = new Set()
): { newOrders: WaiterAlertOrder[]; nowReady: WaiterAlertOrder[] } {
  if (!previous) return { newOrders: [], nowReady: [] }; // first load
  const newOrders = orders.filter((o) => !previous.has(o.id) && o.stage !== "cancelled" && o.stage !== "served" && !sentHere.has(o.orderNumber));
  const nowReady = orders.filter((o) => o.stage === "ready" && previous.has(o.id) && previous.get(o.id) !== "ready");
  // A new order that is already ready counts once, as new.
  return { newOrders, nowReady };
}

/** Staff screen reminder: an order ready this long and still not served / picked up / out. */
export const READY_REMINDER_MIN = 10;

/** Ready (not out, not done) for READY_REMINDER_MIN minutes or more: orange frame on the staff screen. */
export function readyTooLong(order: { stage: string; readyAt?: string | null }, now = Date.now()): boolean {
  if (order.stage !== "ready" || !order.readyAt) return false;
  const at = Date.parse(order.readyAt);
  return Number.isFinite(at) && now - at >= READY_REMINDER_MIN * 60_000;
}

/**
 * The orders that just passed the reminder time and were not reminded about yet: one beep for them,
 * once (never again for the same order on this screen).
 */
export function newReadyReminders(
  reminded: ReadonlySet<string>,
  orders: readonly { id: string; stage: string; readyAt?: string | null }[],
  now = Date.now()
): string[] {
  return orders.filter((o) => !reminded.has(o.id) && readyTooLong(o, now)).map((o) => o.id);
}
