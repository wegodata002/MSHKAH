"use client";

import { useEffect, useState } from "react";
import type { Order } from "@/types";
import { subscribeToUnfinishedSitePayments } from "@/services/orderService";

/** Unfinished payment attempts (site card orders never paid; live, newest first): Admin → Reports. */
export function useUnfinishedSitePayments(enabled = true) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    setLoading(true);
    return subscribeToUnfinishedSitePayments(
      (data) => {
        setOrders(data);
        setError(null);
        setLoading(false);
      },
      (message) => {
        setError(message);
        setLoading(false);
      }
    );
  }, [enabled]);

  return { orders, loading, error };
}
