import type { Metadata } from "next";
import { AdminShell } from "@/features/admin/admin-shell";
import { pwaAppMetadata } from "@/lib/pwa/metadata";

/** The admin installs as its own app: "MISHKAT Admin", dark brown icon (manifest: /manifest.webmanifest, which answers "admin" on portal.). */
export const metadata: Metadata = pwaAppMetadata("admin");

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AdminShell>{children}</AdminShell>;
}
