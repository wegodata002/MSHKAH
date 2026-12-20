"use client";

import { useEffect, useMemo, useState } from "react";
import { useUnfinishedSitePayments } from "@/hooks/useUnfinishedSitePayments";
import type { VerifiedPayment } from "@/lib/orders/dashboard";
import { isOpenAttempt, withoutPaidAttempts } from "@/lib/orders/unfinished-payments";
import { subscribeToPaymentFacts } from "@/services/orderService";

/**
 * The unfinished payment attempts as the manager sees them (the page and the number on the tiles):
 * live, newest first. A payment record for the order (HYP confirmed, the order not updated yet) =
 * paid: not an attempt. `open` = not cancelled.
 */
export function useUnfinishedAttempts(enabled = true) {
  const live = useUnfinishedSitePayments(enabled);
  const [payments, setPayments] = useState<VerifiedPayment[]>([]);
  useEffect(() => {
    if (!enabled) return;
    return subscribeToPaymentFacts(setPayments, () => setPayments([]));
  }, [enabled]);
  const orders = useMemo(() => withoutPaidAttempts(live.orders, payments), [live.orders, payments]);
  const open = useMemo(() => orders.filter(isOpenAttempt), [orders]);
  return { orders, open, loading: live.loading, error: live.error };
}
