"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ClipboardList, FileText, Loader2, Package, Search, Sparkles, Tags, Users, Warehouse, X, type LucideIcon } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { BackButton } from "@/components/layout/back-link";
import { useAdminPath } from "@/hooks/useAdminPath";
import { adminInput } from "@/features/admin/components/admin-styles";
import {
  ALL_RESULTS_SEGMENT,
  allowedSearchGroups,
  searchAdmin,
  type AdminSearchRole,
  type SearchGroupId,
  type SearchItem,
} from "@/lib/admin-search/search";
import { cn } from "@/lib/utils";
import { buildSearchItems } from "./search-items";
import { useAdminSearchData, useOrderNumberSearch } from "./use-admin-search-data";

const GROUP_ICON: Record<SearchGroupId, LucideIcon> = {
  pages: FileText,
  products: Package,
  categories: Tags,
  orders: ClipboardList,
  customers: Users,
  members: Sparkles,
  inventory: Warehouse,
};

/** A row of the list: a result, or "All results" of a group. */
type Row =
  | { kind: "item"; key: string; item: SearchItem }
  | { kind: "all"; key: string; group: SearchGroupId; total: number };

const DESKTOP_QUERY = "(min-width: 1024px)";

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/**
 * The admin's top search: as you type, a list split by kind — pages, products, categories, orders
 * (by number), customers (Manager / Admin), club members and raw materials (Admin). A click / Enter
 * opens the result itself; ↑↓ move, Esc closes; Ctrl+K (⌘K) or "/" opens it from anywhere.
 * Desktop: the field in the header with the list under it. Phone / tablet: a 🔍 button that opens a
 * full screen. Read only.
 */
export function AdminSearch() {
  const t = useT();
  const { locale } = useLocale();
  const { user } = useAuth();
  const role = (user?.role ?? null) as AdminSearchRole | null;
  const router = useRouter();
  const adminPath = useAdminPath();
  const listId = useId();
  const desktopInput = useRef<HTMLInputElement>(null);
  const mobileInput = useRef<HTMLInputElement>(null);
  const desktopBox = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [isMac, setIsMac] = useState(false);
  const [portalReady, setPortalReady] = useState(false);
  useEffect(() => setPortalReady(true), []);
  useEffect(() => setIsMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);

  const shown = open || mobileOpen;
  const data = useAdminSearchData(shown, role);
  const allowed = useMemo(() => allowedSearchGroups(role), [role]);
  const orderSearch = useOrderNumberSearch(query, shown && allowed.has("orders"));
  const items = useMemo(() => buildSearchItems(data, orderSearch.orders, role, locale, t), [data, orderSearch.orders, role, locale, t]);
  const groups = useMemo(() => searchAdmin(query, items, role), [query, items, role]);

  const rows = useMemo<Row[]>(
    () =>
      groups.flatMap((group) => {
        const list: Row[] = group.items.map((item) => ({ kind: "item", key: `${group.id}:${item.id}`, item }));
        if (ALL_RESULTS_SEGMENT[group.id]) list.push({ kind: "all", key: `${group.id}:all`, group: group.id, total: group.total });
        return list;
      }),
    [groups]
  );
  useEffect(() => setActive(0), [query]);

  const hrefOf = useCallback(
    (segment: string, params?: Record<string, string>) => {
      const search = params && Object.keys(params).length ? `?${new URLSearchParams(params).toString()}` : "";
      return `${adminPath(segment as Parameters<typeof adminPath>[0])}${search}`;
    },
    [adminPath]
  );

  const close = useCallback(() => {
    setOpen(false);
    setMobileOpen(false);
    setQuery("");
    desktopInput.current?.blur();
  }, []);

  const go = useCallback(
    (row: Row) => {
      if (row.kind === "item") {
        router.push(hrefOf(row.item.segment, row.item.query));
      } else {
        const target = ALL_RESULTS_SEGMENT[row.group]!;
        router.push(hrefOf(target.segment, { ...target.query, q: query.trim() }));
      }
      close();
    },
    [router, hrefOf, close, query]
  );

  // Ctrl+K / ⌘K anywhere; "/" when not typing in a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const shortcut = (event.key === "k" || event.key === "K") && (event.ctrlKey || event.metaKey);
      const slash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !isTypingTarget(event.target);
      if (!shortcut && !slash) return;
      event.preventDefault();
      if (window.matchMedia(DESKTOP_QUERY).matches) {
        setOpen(true);
        desktopInput.current?.focus();
      } else {
        setMobileOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Desktop: a click outside closes the list.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!desktopBox.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  // Phone: focus the field; no page scroll behind the full screen.
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => mobileInput.current?.focus());
    return () => {
      document.body.style.overflow = previous;
      window.cancelAnimationFrame(frame);
    };
  }, [mobileOpen]);

  const onInputKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (!rows.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => (i + 1) % rows.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => (i - 1 + rows.length) % rows.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const row = rows[active];
      if (row) go(row);
    }
  };

  const loading = data.loading || orderSearch.loading;
  const results = (
    <SearchResults
      listId={listId}
      query={query}
      groups={groups.map((g) => g.id)}
      rows={rows}
      active={active}
      loading={loading}
      onHover={setActive}
      onPick={go}
      t={t}
    />
  );
  const activeId = rows[active] ? `${listId}-${active}` : undefined;
  const comboProps = {
    role: "combobox" as const,
    "aria-expanded": shown && query.trim().length > 0,
    "aria-controls": listId,
    "aria-activedescendant": activeId,
    "aria-autocomplete": "list" as const,
    "aria-label": t("admin.search"),
    autoComplete: "off",
    spellCheck: false,
    value: query,
    onChange: (event: { target: { value: string } }) => setQuery(event.target.value),
    onKeyDown: onInputKey,
  };

  return (
    <>
      {/* Desktop (lg+): the field in the header, the list under it. */}
      <div ref={desktopBox} className="relative hidden max-w-sm flex-1 lg:block" data-admin-search="desktop">
        <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-coffee/40" aria-hidden />
        <input
          ref={desktopInput}
          {...comboProps}
          onFocus={() => setOpen(true)}
          placeholder={t("admin.search")}
          className={cn(adminInput, "h-10 w-full ps-9 pe-16")}
          data-admin-search-input
        />
        {/* No dir on the badge itself: a logical position (end-3) follows the element's own direction, so
            dir="ltr" here sent it onto the 🔍 in Hebrew / Arabic. The text inside keeps its order. */}
        <kbd className="pointer-events-none absolute top-1/2 end-3 -translate-y-1/2 rounded-md border border-beige-dark/40 px-1.5 py-0.5 text-[10px] font-semibold text-coffee/55">
          <bdi dir="ltr">{isMac ? "⌘K" : "Ctrl K"}</bdi>
        </kbd>
        {open && query.trim() ? (
          <div className="absolute inset-x-0 top-full z-[60] mt-2 w-[min(32rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-beige-dark/20 bg-warm-white shadow-elevated" data-admin-search-panel>
            <div className="max-h-[min(70vh,34rem)] overflow-y-auto overscroll-contain p-2">{results}</div>
            <p className="border-t border-beige-dark/15 px-3 py-2 text-[11px] text-coffee/55">{t("admin.search.keysHint")}</p>
          </div>
        ) : null}
      </div>

      {/* Phone / tablet: a button that opens the search full screen. */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-beige-dark/30 transition-colors hover:bg-beige/40 lg:hidden dark:border-white/10 dark:hover:bg-white/10"
        aria-label={t("admin.search")}
        data-admin-search-open
      >
        <Search className="h-5 w-5" aria-hidden />
      </button>
      {mobileOpen && portalReady
        ? createPortal(
        <div className="fixed inset-0 z-[1050] flex flex-col bg-cream lg:hidden" role="dialog" aria-modal="true" aria-label={t("admin.search")} data-admin-search="mobile">
          <div className="border-b border-beige-dark/20 bg-warm-white px-3 pb-3 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <BackButton onBack={close} className="-ms-1" />
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-coffee/40" aria-hidden />
              <input ref={mobileInput} {...comboProps} placeholder={t("admin.search")} className={cn(adminInput, "h-12 w-full ps-9 pe-11 text-base")} data-admin-search-input />
              {query ? (
                <button type="button" onClick={() => setQuery("")} className="absolute top-1/2 end-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-coffee/60 hover:bg-beige/50" aria-label={t("admin.search.clear")}>
                  <X className="h-4 w-4" aria-hidden />
                </button>
              ) : null}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            {query.trim() ? results : <p className="px-3 py-6 text-center text-sm text-coffee/60">{t("admin.search.startTyping")}</p>}
          </div>
        </div>
        ,
          // On <body>: the header has backdrop-blur, which makes a "fixed" layer inside it as small as the header.
          document.body
        )
        : null}
    </>
  );
}

function SearchResults({
  listId,
  query,
  groups,
  rows,
  active,
  loading,
  onHover,
  onPick,
  t,
}: {
  listId: string;
  query: string;
  groups: SearchGroupId[];
  rows: Row[];
  active: number;
  loading: boolean;
  onHover: (index: number) => void;
  onPick: (row: Row) => void;
  t: (key: string) => string;
}) {
  if (!rows.length) {
    if (loading) {
      return (
        <p className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-coffee/60" role="status" data-admin-search-loading>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("admin.search.loading")}
        </p>
      );
    }
    return (
      <div className="px-3 py-6 text-center" role="status" data-admin-search-empty>
        <p className="text-sm font-semibold text-dark-brown">{t("admin.search.noResults").replace("{q}", query.trim())}</p>
        <p className="mt-1 text-xs text-coffee/60">{t("admin.search.noResultsHint")}</p>
      </div>
    );
  }
  let index = -1;
  return (
    <div id={listId} role="listbox" aria-label={t("admin.search")} data-admin-search-results>
      {groups.map((group) => {
        const groupRows = rows.filter((row) => (row.kind === "item" ? row.item.group === group : row.group === group));
        const Icon = GROUP_ICON[group];
        return (
          <div key={group} role="group" aria-label={t(`admin.search.group.${group}`)} className="py-1" data-admin-search-group={group}>
            <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-coffee/55">{t(`admin.search.group.${group}`)}</p>
            {groupRows.map((row) => {
              index += 1;
              const i = index;
              const selected = i === active;
              return (
                <div
                  key={row.key}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => onHover(i)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onPick(row)}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-start",
                    selected ? "bg-turquoise/10 ring-1 ring-inset ring-turquoise/30" : "hover:bg-beige/40"
                  )}
                  data-admin-search-row={row.kind}
                >
                  {row.kind === "item" ? (
                    <>
                      <Icon className="h-4 w-4 shrink-0 text-turquoise" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-dark-brown">{row.item.title}</span>
                        {row.item.subtitle ? <span className="block truncate text-xs text-coffee/60">{row.item.subtitle}</span> : null}
                      </span>
                      {row.item.meta ? <span className="shrink-0 text-xs font-semibold text-coffee/70">{row.item.meta}</span> : null}
                    </>
                  ) : (
                    <span className="flex-1 text-xs font-semibold text-turquoise">
                      {t("admin.search.allResults").replace("{group}", t(`admin.search.group.${row.group}`)).replace("{count}", String(row.total))}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
