/**
 * The optional phone typed in the club join form, carried to the code page in this tab only
 * (sessionStorage — not in the address, so it is not left in the history or in server logs).
 */
const KEY = "mishkat-club-join-phone";

export function rememberJoinPhone(phone: string): void {
  try {
    if (phone.trim()) sessionStorage.setItem(KEY, phone.trim());
    else sessionStorage.removeItem(KEY);
  } catch {
    // Private mode / storage off: joining still works, without the phone.
  }
}

export function readJoinPhone(): string {
  try {
    return sessionStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function forgetJoinPhone(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing kept
  }
}
