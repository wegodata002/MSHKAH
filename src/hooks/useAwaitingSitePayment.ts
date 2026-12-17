"use client";

import { useEffect, useState } from "react";
import type { Order } from "@/types";
import { subscribeToAwaitingSitePayment } from "@/services/orderService";

/**
 * Site card orders the customer did not finish paying (live, newest first): the "Unfinished orders"
 * page and the count beside its link in the side menu.
 */
export function useAwaitingSitePayment(enabled = true) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    setLoading(true);
    return subscribeToAwaitingSitePayment(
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
