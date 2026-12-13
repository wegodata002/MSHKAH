import type { StaffRole } from "@/lib/staff/types";

/** What /staff shows. */
export type StaffScreenChoice = "courier" | "device" | "pin" | "scan";

/**
 * /staff?for=waiter (the waiters' QR): the staff screen on a joined device, else "scan the QR".
 * /staff?for=courier (the couriers' QR): the courier's deliveries, else the code keypad.
 * /staff with no entrance — where the installed "MISHKAT Staff" app opens — shows whoever is signed
 * in on this device (a courier first, then a joined device), else the keypad with "Scan the staff QR".
 */
export function chooseStaffScreen(input: { forParam: string | null; memberRole: StaffRole | null; hasDevice: boolean }): StaffScreenChoice {
  const courier = input.memberRole === "courier";
  if (input.forParam === "waiter") return input.hasDevice ? "device" : "scan";
  if (input.forParam === "courier") return courier ? "courier" : "pin";
  if (courier) return "courier";
  if (input.hasDevice) return "device";
  return "pin";
}
