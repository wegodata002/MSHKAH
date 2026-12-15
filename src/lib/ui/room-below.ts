/**
 * Drop-downs open downward. When a list (or the date pop-up) has no room below its button, the page
 * (or the scrolling box it sits in) scrolls up smoothly by just enough; it opens upward only when
 * nothing can scroll (for example inside a fixed window that is already at its end).
 */

export type RoomPlan = { scrollBy: number; flip: boolean };

/**
 * @param needed      height the list wants (px)
 * @param below       room between the button and the bottom of the screen / box (px)
 * @param above       room above the button (px), for the flip decision
 * @param scrollRoom  how far the scrolling box can still scroll down (px); 0 when nothing scrolls
 */
export function planRoomBelow({
  needed,
  below,
  above,
  scrollRoom,
}: {
  needed: number;
  below: number;
  above: number;
  scrollRoom: number;
}): RoomPlan {
  const missing = Math.ceil(needed - below);
  if (missing <= 0) return { scrollBy: 0, flip: false };
  const scrollBy = Math.max(0, Math.min(missing, scrollRoom, Math.max(0, above - 8)));
  if (scrollBy >= missing) return { scrollBy, flip: false };
  // Cannot make full room below. Scroll what we can; open upward only when nothing scrolled and
  // there is clearly more room above.
  return { scrollBy, flip: scrollBy === 0 && above > below };
}

function canScrollY(el: Element): boolean {
  const style = getComputedStyle(el);
  return /(auto|scroll|overlay)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
}

/**
 * The box that scrolls the element: the nearest scrolling parent, or the page. Never the page behind
 * a fixed window (a dialog / sheet): the search stops at the first fixed parent.
 */
export function scrollParentOf(el: Element): Element | null {
  let node = el.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    if (canScrollY(node)) return node;
    if (getComputedStyle(node).position === "fixed") return null;
    node = node.parentElement;
  }
  const page = document.scrollingElement ?? document.documentElement;
  return page.scrollHeight > page.clientHeight + 1 ? page : null;
}

/** Measure, then scroll smoothly so `needed` px fit under `anchor`. Returns whether to open upward. */
export function makeRoomBelow(anchor: Element, needed: number, margin = 12): RoomPlan {
  const rect = anchor.getBoundingClientRect();
  const box = scrollParentOf(anchor);
  const isPage = !box || box === document.scrollingElement || box === document.documentElement;
  const view = isPage
    ? { top: 0, bottom: window.innerHeight }
    : (() => {
        const r = box!.getBoundingClientRect();
        return { top: Math.max(0, r.top), bottom: Math.min(window.innerHeight, r.bottom) };
      })();
  // A sticky header covers the top of the page: keep the button under it.
  const header = isPage ? stickyHeaderBottom() : view.top;
  const plan = planRoomBelow({
    needed: needed + margin,
    below: view.bottom - rect.bottom,
    above: rect.top - header,
    scrollRoom: box ? box.scrollHeight - box.clientHeight - box.scrollTop : 0,
  });
  if (plan.scrollBy > 0 && box) {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    box.scrollBy({ top: plan.scrollBy, behavior: reduce ? "auto" : "smooth" });
  }
  return plan;
}

function stickyHeaderBottom(): number {
  const header = document.querySelector("header");
  if (!header) return 0;
  const style = getComputedStyle(header);
  if (style.position !== "sticky" && style.position !== "fixed") return 0;
  return Math.max(0, header.getBoundingClientRect().bottom);
}
