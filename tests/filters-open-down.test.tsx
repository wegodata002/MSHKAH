import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { planRoomBelow, scrollParentOf } from "@/lib/ui/room-below";

/**
 * Drop-downs open downward. Without room below, the page (or the box it scrolls in) scrolls up
 * smoothly by just enough; upward only when nothing can scroll (a fixed window at its end).
 * The computer date pop-up is wide and low (shortcuts in a side column).
 */

vi.mock("@/components/providers/locale-provider", () => ({
  useT: () => (key: string) => key,
  useLocale: () => ({ locale: "he", dir: "rtl" }),
}));

afterEach(cleanup);

describe("room below", () => {
  it("enough room: nothing moves, opens down", () => {
    expect(planRoomBelow({ needed: 300, below: 400, above: 200, scrollRoom: 1000 })).toEqual({ scrollBy: 0, flip: false });
  });

  it("not enough room and the page can scroll: scroll by just what is missing, still down", () => {
    expect(planRoomBelow({ needed: 384, below: 200, above: 500, scrollRoom: 2000 })).toEqual({ scrollBy: 184, flip: false });
  });

  it("never scrolls the button under the top (header)", () => {
    const plan = planRoomBelow({ needed: 384, below: 100, above: 120, scrollRoom: 2000 });
    expect(plan.scrollBy).toBe(112);
    expect(plan.flip).toBe(false); // it scrolled, so it stays down (the list scrolls inside)
  });

  it("near the end of the page: scrolls what it can, stays down", () => {
    expect(planRoomBelow({ needed: 384, below: 200, above: 500, scrollRoom: 50 })).toEqual({ scrollBy: 50, flip: false });
  });

  it("nothing can scroll (a fixed window): opens up only when there is more room above", () => {
    expect(planRoomBelow({ needed: 384, below: 120, above: 500, scrollRoom: 0 })).toEqual({ scrollBy: 0, flip: true });
    expect(planRoomBelow({ needed: 384, below: 300, above: 200, scrollRoom: 0 })).toEqual({ scrollBy: 0, flip: false });
  });

  it("never scrolls the page behind a fixed window (dialog / sheet)", () => {
    document.body.innerHTML = `<div id="fixed" style="position:fixed"><div><button id="b">x</button></div></div>`;
    expect(scrollParentOf(document.getElementById("b")!)).toBeNull();
    document.body.innerHTML = "";
  });
});

describe("shared Select", () => {
  const select = readFileSync(resolve(__dirname, "../src/components/ui/select.tsx"), "utf8");
  it("opens down by default and asks for room before flipping", () => {
    expect(select).toContain('side={side ?? (flip ? "top" : "bottom")}');
    expect(select).toContain('avoidCollisions={avoidCollisions ?? position !== "popper"}');
    expect(select).toContain("makeRoomBelow(trigger");
  });
});

describe("date pop-up (computer)", () => {
  it("is wide and low: shortcuts in a side column, calendar next to them, one footer row", async () => {
    const { OrderDatePanel } = await import("@/features/admin/orders/order-date-picker");
    render(<OrderDatePanel value={{ kind: "today" }} onChange={() => {}} today="2026-12-15" layout="wide" footerEnd={<button>close</button>} />);
    const panel = document.querySelector("[data-orders-date-panel]")!;
    expect(panel.getAttribute("data-layout")).toBe("wide");
    expect(panel.querySelector("[data-date-shortcuts]")?.className).toContain("flex-col");
    expect(panel.querySelectorAll("[data-date-shortcut]").length).toBe(5);
    expect(panel.querySelector("[data-calendar-days]")).not.toBeNull();
    expect(panel.textContent).toContain("close");
  });

  it("the phone sheet keeps the stacked panel", () => {
    const bar = readFileSync(resolve(__dirname, "../src/features/admin/orders/orders-filter-bar.tsx"), "utf8");
    expect(bar).toMatch(/<OrderDatePanel value=\{draft\.date\}/);
    expect(bar).not.toMatch(/<OrderDatePanel value=\{draft\.date\}[^>]*layout="wide"/);
    const picker = readFileSync(resolve(__dirname, "../src/features/admin/orders/order-date-picker.tsx"), "utf8");
    expect(picker).toContain('layout="wide"');
    expect(picker).toContain("w-[38rem]");
  });
});
