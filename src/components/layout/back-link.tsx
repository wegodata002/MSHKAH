"use client";

import Link from "next/link";
import type { MouseEvent } from "react";
import { ArrowRight } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { cn } from "@/lib/utils";

/** True when the previous page in this tab was a page of this site (so "back" stays on the site). */
export function cameFromThisSite(): boolean {
  if (typeof window === "undefined" || window.history.length <= 1) return false;
  try {
    return Boolean(document.referrer) && new URL(document.referrer).origin === window.location.origin;
  } catch {
    return false;
  }
}

type BackLinkProps = {
  /** Where to go when there is no previous page of this site (opened from a link, a new tab…). */
  href: string;
  /** Visible text; defaults to "Back" in the page language. */
  label?: string;
  /**
   * "history" (default): back to the previous page of this site, else `href`.
   * "href": always `href` (e.g. checkout → the menu with the cart open).
   */
  mode?: "history" | "href";
  /** Runs before navigating (e.g. open the cart). */
  onNavigate?: () => void;
  className?: string;
};

/**
 * "← Back" for inner customer pages. The arrow points to where the page came from: right in
 * Hebrew / Arabic (RTL), left in English (LTR).
 */
export function BackLink({ href, label, mode = "history", onNavigate, className }: BackLinkProps) {
  const t = useT();

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onNavigate?.();
    if (mode === "history" && cameFromThisSite()) {
      event.preventDefault();
      window.history.back();
    }
  };

  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-10 items-center gap-1.5 rounded-full text-sm font-medium text-turquoise transition-colors hover:text-turquoise-light",
        className
      )}
      data-back-link
    >
      <ArrowRight className="h-4 w-4 shrink-0 ltr:rotate-180" strokeWidth={1.75} aria-hidden />
      {label ?? t("common.back")}
    </Link>
  );
}

/**
 * "← Back" as a button, for inner screens that are not a separate address (a side panel, a
 * report on screen, a member card on the phone). Same look and arrow as {@link BackLink}: right in
 * Hebrew / Arabic, left in English.
 */
export function BackButton({ onBack, label, className }: { onBack: () => void; label?: string; className?: string }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onBack}
      className={cn(
        "inline-flex min-h-10 items-center gap-1.5 rounded-full text-sm font-medium text-turquoise transition-colors hover:text-turquoise-light",
        className
      )}
      data-back-button
    >
      <ArrowRight className="h-4 w-4 shrink-0 ltr:rotate-180" strokeWidth={1.75} aria-hidden />
      {label ?? t("common.back")}
    </button>
  );
}
