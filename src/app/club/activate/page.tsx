import { redirect } from "next/navigation";

/**
 * Joining the club is free: there is no payment page any more. An old link to this page (from a
 * payment that was never used) goes to the club.
 */
export default function ClubActivatePage() {
  redirect("/club");
}
