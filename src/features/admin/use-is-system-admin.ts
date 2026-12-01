"use client";

import { useAuth } from "@/components/providers/auth-provider";
import { isAdminRole } from "@/lib/auth/roles";

/**
 * True for a system admin (role "Admin"). Discounts, bundles and free delivery change what the
 * customer pays, so only a system admin changes them; the other staff see their state.
 */
export function useIsSystemAdmin(): boolean {
  const { user } = useAuth();
  return !!user && isAdminRole(user.role);
}
