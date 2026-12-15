"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { makeRoomBelow } from "@/lib/ui/room-below";

/** The list's height cap (24rem), the same as max-h below. */
const LIST_MAX_PX = 384;

const Select = SelectPrimitive.Root;
const SelectGroup = SelectPrimitive.Group;
const SelectValue = SelectPrimitive.Value;

const SelectTrigger = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(
      "flex h-10 w-full items-center justify-between rounded-xl border border-beige-dark/40 bg-warm-white/80 px-3 py-2 text-base text-dark-brown placeholder:text-coffee/50 lg:text-sm focus:outline-none focus:ring-2 focus:ring-turquoise/20 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1",
      className
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="h-4 w-4 opacity-50" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectContent = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = "popper", collisionPadding = 12, side, avoidCollisions, ...props }, ref) => {
  // Always opens downward. Without room below, the page (or the box it scrolls in) scrolls up
  // smoothly so the whole list fits; upward only when nothing can scroll (a fixed window at its end).
  // The component stays mounted while closed; the list element itself mounts on every open, so the
  // room check runs from its ref (once per open, after layout).
  const [flip, setFlip] = React.useState(false);
  const measure = position === "popper" && !side;
  const setRefs = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
      if (!measure) return;
      if (!node) {
        setFlip(false);
        return;
      }
      requestAnimationFrame(() => {
        const viewport = node.querySelector("[data-radix-select-viewport]");
        const trigger = node.id ? document.querySelector(`[aria-controls="${CSS.escape(node.id)}"]`) : null;
        if (!viewport || !trigger || !node.isConnected) return;
        const frame = node.offsetHeight - node.clientHeight + 8; // borders + the 4px gap
        const plan = makeRoomBelow(trigger, Math.min(viewport.scrollHeight + frame, LIST_MAX_PX));
        if (plan.flip) setFlip(true);
      });
    },
    [ref, measure]
  );

  return (
  <SelectPrimitive.Portal>
    {/* Above dialogs and sheets; never taller than the room on screen, the list scrolls inside;
        closes on a tap outside (Radix). */}
    <SelectPrimitive.Content
      ref={setRefs}
      className={cn(
        "relative z-[1020] min-w-[8rem] overflow-hidden rounded-xl border border-beige-dark/30 bg-warm-white text-dark-brown shadow-elevated ring-1 ring-black/5 dark:border-white/10 dark:ring-white/10 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
        position === "popper" &&
          "max-h-[min(24rem,var(--radix-select-content-available-height))] data-[side=bottom]:translate-y-1 data-[side=top]:-translate-y-1",
        position !== "popper" && "max-h-96",
        className
      )}
      position={position}
      collisionPadding={collisionPadding}
      side={side ?? (flip ? "top" : "bottom")}
      avoidCollisions={avoidCollisions ?? position !== "popper"}
      data-opens={flip ? "up" : "down"}
      {...props}
    >
      <SelectPrimitive.Viewport
        className={cn(
          "p-1",
          position === "popper" &&
            "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]"
        )}
      >
        {children}
      </SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
  );
});
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectItem = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      "relative flex w-full cursor-pointer select-none items-center gap-2 rounded-lg py-2 ps-8 pe-2 text-sm outline-none focus:bg-beige/60 data-[state=checked]:font-semibold data-[disabled]:pointer-events-none data-[disabled]:opacity-50 dark:focus:bg-white/10",
      className
    )}
    {...props}
  >
    <span className="absolute start-2 flex h-3.5 w-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="h-4 w-4 text-turquoise" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

/** A small heading over a group of items (inside SelectGroup). */
const SelectLabel = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn("px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-coffee/45", className)}
    {...props}
  />
));
SelectLabel.displayName = SelectPrimitive.Label.displayName;

const SelectSeparator = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator ref={ref} className={cn("-mx-1 my-1 h-px bg-beige-dark/20 dark:bg-white/10", className)} {...props} />
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName;

export {
  Select,
  SelectLabel,
  SelectSeparator,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectItem,
};
