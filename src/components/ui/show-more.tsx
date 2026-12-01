"use client";

import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { cn } from "@/lib/utils";

/** The first `step` items, then `step` more per click. Starts over when `resetKey` changes (tab, filter…). */
export function useShowMore<T>(items: readonly T[], step: number, resetKey?: unknown) {
  const [count, setCount] = useState(step);
  useEffect(() => setCount(step), [resetKey, step]);
  return {
    visible: items.slice(0, count),
    hidden: Math.max(0, items.length - count),
    showMore: () => setCount((c) => c + step),
  };
}

/** "Show more (N)" — N = how many are still hidden. Renders nothing when none are. */
export function ShowMoreButton({
  hidden,
  onClick,
  className,
  ...rest
}: { hidden: number; onClick: () => void; className?: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "className" | "type" | "hidden">) {
  const t = useT();
  if (hidden <= 0) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "mx-auto flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-turquoise/30 px-4 text-sm font-semibold text-turquoise transition-colors hover:bg-turquoise/10",
        className
      )}
      data-show-more
      {...rest}
    >
      {t("common.showMore").replace("{count}", String(hidden))}
      <ChevronDown className="h-4 w-4" strokeWidth={2} aria-hidden />
    </button>
  );
}

/** A list rendered in place (e.g. inside a chat message) with its own "Show more". */
export function ShowMoreList<T>({
  items,
  step,
  render,
  container,
  buttonClassName,
}: {
  items: readonly T[];
  step: number;
  render: (item: T) => ReactNode;
  /** Wraps the rows (e.g. a <ul>); the button goes after it, outside the list. */
  container?: (rows: ReactNode) => ReactNode;
  buttonClassName?: string;
}) {
  const { visible, hidden, showMore } = useShowMore(items, step);
  const rows = visible.map(render);
  return (
    <>
      {container ? container(rows) : rows}
      <ShowMoreButton hidden={hidden} onClick={showMore} className={buttonClassName} />
    </>
  );
}
