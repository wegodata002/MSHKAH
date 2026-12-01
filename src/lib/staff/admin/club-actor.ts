import type { StaffActor } from "@/lib/loyalty/admin/coffee";
import type { WaiterContext } from "@/lib/waiter/admin/context";

/**
 * A staff device at the counter acts like an Employee: the same club-card actions, recorded under
 * the device's name ("אייפד בר"). Its id keeps it apart from people, so it may undo only its own
 * last action (like an Employee).
 */
export function deviceClubActor(ctx: WaiterContext): StaffActor {
  return { uid: `device:${ctx.device.id}`, name: ctx.device.name, role: "Employee" };
}

/** Per device: scans and counter actions per window (a counter is busy, a loop is not). */
export const STAFF_CLUB_LIMIT = { windowSeconds: 10 * 60, limit: 120 } as const;
