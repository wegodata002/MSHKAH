"use client";

import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** An on / off switch (saved at once by its owner). `locked` shows the state without changing it. */
export function ToggleSwitch({
  checked,
  onChange,
  label,
  busy,
  locked,
  className,
  ...data
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  busy?: boolean;
  locked?: boolean;
  className?: string;
} & { [key: `data-${string}`]: string | undefined }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={busy || locked}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2",
        checked ? "bg-turquoise" : "bg-beige-dark/40",
        locked && "cursor-not-allowed opacity-60",
        className
      )}
      {...data}
    >
      <span
        className={cn(
          "absolute top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow transition-[inset-inline-start]",
          checked ? "start-[1.375rem]" : "start-0.5"
        )}
      >
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-turquoise" />}
      </span>
    </button>
  );
}
