"use client";

import { useEffect, useRef, useState } from "react";
import { getAllProductsForExport } from "@/services/productService";
import { getAllCategoriesForExport } from "@/services/categoryService";
import { getCustomers } from "@/services/customerService";
import { subscribeToIngredients } from "@/services/costingService";
import { findOrdersByNumberPrefix } from "@/services/orderService";
import { clientAdminFetch } from "@/lib/auth/client-admin-fetch";
import { allowedSearchGroups, orderNumberPrefixes, type AdminSearchRole } from "@/lib/admin-search/search";
import type { Category, Customer, Order, Product } from "@/types";
import type { CostingIngredient } from "@/lib/costing/types";
import type { AdminMemberRow } from "@/lib/loyalty/admin/member-list";

export type AdminSearchData = {
  products: Product[];
  categories: Category[];
  customers: Customer[];
  members: AdminMemberRow[];
  ingredients: CostingIngredient[];
  /** True until the first load finished (or failed). */
  loading: boolean;
};

const EMPTY: AdminSearchData = { products: [], categories: [], customers: [], members: [], ingredients: [], loading: true };

/** One read of the raw materials (they only have a live listener): first snapshot, then closed. */
function readIngredientsOnce(): Promise<CostingIngredient[]> {
  return new Promise((resolve) => {
    let done = false;
    let unsubscribe: (() => void) | null = null;
    const finish = (items: CostingIngredient[]) => {
      if (done) return;
      done = true;
      resolve(items);
      // The listener may call back before subscribe returned.
      queueMicrotask(() => unsubscribe?.());
    };
    unsubscribe = subscribeToIngredients(finish, () => finish([]));
    if (done) unsubscribe();
  });
}

/**
 * What the top search looks through, read once — the first time the search opens (never on page
 * load). Only what the role may see is read: customers for Manager / Admin, club members and raw
 * materials for Admin. Read only: no listener stays open, nothing is written.
 */
export function useAdminSearchData(open: boolean, role: AdminSearchRole | null | undefined): AdminSearchData {
  const [data, setData] = useState<AdminSearchData>(EMPTY);
  const started = useRef(false);

  useEffect(() => {
    if (!open || started.current || !role) return;
    started.current = true;
    const allowed = allowedSearchGroups(role);
    const safe = <T,>(promise: Promise<T>, fallback: T) => promise.catch(() => fallback);
    void Promise.all([
      safe(getAllProductsForExport(), [] as Product[]),
      safe(getAllCategoriesForExport(), [] as Category[]),
      allowed.has("customers") ? safe(getCustomers(), [] as Customer[]) : Promise.resolve([] as Customer[]),
      allowed.has("members")
        ? clientAdminFetch<{ members: AdminMemberRow[] }>("/api/admin/club/members", { action: "list" })
            .then((result) => (result.ok ? result.data?.members ?? [] : []))
            .catch(() => [] as AdminMemberRow[])
        : Promise.resolve([] as AdminMemberRow[]),
      allowed.has("inventory") ? readIngredientsOnce() : Promise.resolve([] as CostingIngredient[]),
    ]).then(([products, categories, customers, members, ingredients]) => {
      setData({ products, categories, customers, members, ingredients, loading: false });
    });
  }, [open, role]);

  return data;
}

/**
 * Orders whose number starts with the search ("MC-2026-K3…", or "K3X9" read off a ticket → this
 * and last year). One small read per prefix (at most 5 each), after a short pause.
 */
export function useOrderNumberSearch(query: string, enabled: boolean): { orders: Order[]; loading: boolean } {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const prefixes = enabled ? orderNumberPrefixes(query).join("|") : "";

  useEffect(() => {
    if (!prefixes) {
      setOrders([]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      Promise.all(prefixes.split("|").map((prefix) => findOrdersByNumberPrefix(prefix, 5).catch(() => [] as Order[])))
        .then((lists) => {
          if (!active) return;
          const seen = new Set<string>();
          setOrders(lists.flat().filter((o) => !seen.has(o.id) && seen.add(o.id)).slice(0, 5));
        })
        .finally(() => active && setLoading(false));
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [prefixes]);

  return { orders, loading };
}
