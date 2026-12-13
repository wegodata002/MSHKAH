import type { Metadata } from "next";
import { pwaAppMetadata } from "@/lib/pwa/metadata";

/** The staff screen installs as its own app: "MISHKAT Staff", turquoise icon, opens /staff. */
export const metadata: Metadata = pwaAppMetadata("staff");

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return children;
}
