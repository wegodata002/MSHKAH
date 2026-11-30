import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * fix/customer-polish: dark mode readable, ✕ on the cart, "Back" on inner pages, prices and hours
 * kept in order in Hebrew / Arabic, the category strip's arrows on the right side, "Show more".
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  return {
    useT: () => (key: string, fallback?: string) => UI_TRANSLATIONS_SEED[locale][key] ?? fallback ?? key,
    useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl" }),
  };
});

const cart = {
  items: [] as unknown[],
  bundleLines: [] as unknown[],
  removeItem: vi.fn(),
  updateQuantity: vi.fn(),
  subtotal: 0,
  discount: 0,
  total: 0,
  itemCount: 0,
  freeDeliveryFrom: null,
  applyCoupon: vi.fn(),
  removeCoupon: vi.fn(),
  couponCode: null,
  couponName: null,
  couponBelowMinimum: false,
  couponMinOrder: 0,
  lastCouponMinOrder: () => 0,
  updateBundleQuantity: vi.fn(),
  removeBundle: vi.fn(),
  hasEndedBundle: false,
};
vi.mock("@/features/cart/cart-context", () => ({ useCart: () => cart }));
vi.mock("@/features/cart/cart-line-editor", () => ({
  useCartLineEditor: () => ({ edit: vi.fn(), editor: null }),
  EditLineButton: () => null,
}));
vi.mock("@/features/checkout/fulfillment-note", () => ({ FulfillmentNote: () => null }));
vi.mock("@/features/club/club-coupon-offer", () => ({ ClubCouponOffer: () => null }));
vi.mock("@/features/sales/cart-sale-parts", () => ({ SaleNotices: () => null, SaleSavingsRow: () => null }));

const { CartPanel } = await import("@/features/cart/cart-panel");
const { BackLink, cameFromThisSite } = await import("@/components/layout/back-link");
const { OpeningHoursText, splitHoursLine } = await import("@/components/layout/opening-hours-text");
const { ShowMoreList, useShowMore } = await import("@/components/ui/show-more");
const { displayAmountOff, displayPrice, formatPrice } = await import("@/lib/utils");
const { scrollHorizontalBy } = await import("@/lib/dom/horizontal-scroll");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");

const ROOT = process.cwd();
const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");

/** Customer-facing source (admin, staff screens and the café menu screen are separate branches). */
function customerFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (/[\\/](admin|staff|menu-display)([\\/]|$)/.test(full)) continue;
      if (statSync(full).isDirectory()) walk(full);
      else if (full.endsWith(".tsx")) out.push(full);
    }
  };
  for (const dir of ["src/app", "src/features", "src/components"]) walk(resolve(ROOT, dir));
  return out;
}

afterEach(() => {
  cleanup();
  locale = "he";
  vi.restoreAllMocks();
});

describe("dark mode", () => {
  it("no colour is flipped twice (the tokens already flip in .dark)", () => {
    const twice = /dark:(?:hover:)?(?:text|bg|border|ring|from|to|via)-(?:warm-white|cream|dark-brown|coffee|beige)\b/;
    const hits = customerFiles().filter((f) => twice.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
    expect(read("src/app/globals.css")).not.toMatch(twice);
  });

  it("light text on turquoise uses the fixed ivory, not the flipping warm-white", () => {
    const bad: string[] = [];
    for (const f of customerFiles()) {
      readFileSync(f, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/bg-turquoise\b/.test(line) && /(^|[\s"'`])text-warm-white\b/.test(line)) bad.push(`${f}:${i + 1}`);
        });
    }
    expect(bad).toEqual([]);
  });

  it("ivory and espresso are defined once and never flipped", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/--color-ivory: #FFFEFB;/);
    expect(css).toMatch(/--color-espresso: #3D2B24;/);
    const darkBlock = css.slice(css.indexOf(".dark {"), css.indexOf("}", css.indexOf(".dark {")));
    expect(darkBlock).not.toMatch(/ivory|espresso/);
  });

  it("surfaces that stay dark use espresso: hero banner, floating checkout, dimmers", () => {
    expect(read("src/features/catalog/banner-hero.tsx")).toMatch(/bg-espresso text-ivory/);
    expect(read("src/features/cart/checkout-fab.tsx")).toMatch(/bg-espresso text-ivory/);
    expect(read("src/components/ui/drawer.tsx")).toMatch(/bg-espresso\/40/);
    expect(read("src/features/assistant/assistant-drawer.tsx")).toMatch(/bg-espresso\/30/);
  });

  it("no white box with text that turns light in dark mode", () => {
    expect(read("src/features/catalog/addons-wizard.tsx")).not.toMatch(/#FFFFFF/);
    expect(read("src/features/catalog/menu-category-strip.tsx")).not.toMatch(/bg-white text-coffee/);
    expect(read("src/features/catalog/subcategory-chips.tsx")).not.toMatch(/bg-white text-coffee/);
    expect(read("src/features/catalog/product-detail-drawer.tsx")).toMatch(/bg-ivory text-espresso/);
  });

  it("the logo sits on a light plate in dark mode", () => {
    expect(read("src/components/brand/app-logo.tsx")).toMatch(/dark:bg-ivory\/90/);
  });
});

describe("product window ✕", () => {
  it("is placed on the window, not inside the photo (desktop side-by-side layout)", () => {
    const src = read("src/features/catalog/product-detail-drawer.tsx");
    const photoActions = src.slice(src.indexOf("const imageActions"), src.indexOf("const closeButton"));
    expect(photoActions).not.toMatch(/common\.close/);
    expect(src).toMatch(/data-product-close/);
    expect(src).toMatch(/\{closeButton\}/);
  });
});

describe("cart ✕ and empty cart", () => {
  it("shows ✕ in the header when the cart can be closed, and it closes", () => {
    const onClose = vi.fn();
    const { container } = render(<CartPanel onClose={onClose} />);
    const close = container.querySelector("[data-cart-close]") as HTMLButtonElement;
    expect(close).toBeTruthy();
    expect(close.getAttribute("aria-label")).toBe("סגור");
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("no ✕ without a close action", () => {
    const { container } = render(<CartPanel />);
    expect(container.querySelector("[data-cart-close]")).toBeNull();
  });

  it("an empty cart offers 'To the menu' in each language", () => {
    for (const [loc, text] of [["he", "לתפריט"], ["ar", "إلى القائمة"], ["en", "To the menu"]] as const) {
      locale = loc;
      const onClose = vi.fn();
      render(<CartPanel onClose={onClose} />);
      const link = screen.getByText(text).closest("a")!;
      expect(link.getAttribute("href")).toBe("/catalog");
      fireEvent.click(link);
      expect(onClose).toHaveBeenCalled();
      cleanup();
    }
  });

  it("the drawer passes the close action on phone and desktop and hides the generic ✕", () => {
    const src = read("src/features/cart/cart-drawer.tsx");
    expect(src.match(/onClose=\{closeCart\}/g)).toHaveLength(2);
    expect(src).toMatch(/hideCloseButton/);
  });
});

describe("Back", () => {
  beforeEach(() => {
    Object.defineProperty(document, "referrer", { value: "", configurable: true });
  });

  it("says Back in the page language, arrow mirrored for English", () => {
    for (const [loc, text] of [["he", "חזרה"], ["ar", "رجوع"], ["en", "Back"]] as const) {
      locale = loc;
      render(<BackLink href="/" />);
      const link = screen.getByText(text).closest("a")!;
      expect(link.getAttribute("href")).toBe("/");
      // ArrowRight points right (RTL back); ltr:rotate-180 turns it left in English.
      expect(link.querySelector("svg")!.getAttribute("class")).toMatch(/ltr:rotate-180/);
      cleanup();
    }
  });

  it("goes back in history when the previous page was this site", () => {
    Object.defineProperty(document, "referrer", { value: `${window.location.origin}/catalog`, configurable: true });
    vi.spyOn(window.history, "length", "get").mockReturnValue(3);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    expect(cameFromThisSite()).toBe(true);
    render(<BackLink href="/" />);
    fireEvent.click(screen.getByText("חזרה"));
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("from another site (or a new tab) it follows its link", () => {
    Object.defineProperty(document, "referrer", { value: "https://google.com/", configurable: true });
    vi.spyOn(window.history, "length", "get").mockReturnValue(3);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    expect(cameFromThisSite()).toBe(false);
    render(<BackLink href="/club" />);
    fireEvent.click(screen.getByText("חזרה"));
    expect(back).not.toHaveBeenCalled();
  });

  it("checkout: “Back to menu” goes back (previous page of the site, else the menu) and never opens the cart", () => {
    Object.defineProperty(document, "referrer", { value: `${window.location.origin}/offers`, configurable: true });
    vi.spyOn(window.history, "length", "get").mockReturnValue(3);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    render(<BackLink href="/catalog" label="חזרה לתפריט" />);
    const link = screen.getByText("חזרה לתפריט").closest("a")!;
    expect(link.getAttribute("href")).toBe("/catalog");
    fireEvent.click(link);
    expect(back).toHaveBeenCalledTimes(1);

    const src = read("src/app/checkout/page.tsx");
    expect(src).toContain('<BackLink href="/catalog" label={t("checkout.backToMenu")} className="mb-2" />');
    // The cart opens only when the customer taps it: checkout never calls openCart.
    expect(src).not.toMatch(/openCart/);
  });

  it("checkout: opened directly (no previous page of the site) → the menu, cart closed", () => {
    Object.defineProperty(document, "referrer", { value: "https://google.com/", configurable: true });
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    render(<BackLink href="/catalog" label="חזרה לתפריט" />);
    fireEvent.click(screen.getByText("חזרה לתפריט"));
    expect(back).not.toHaveBeenCalled();
  });

  it("is on every inner page", () => {
    for (const f of [
      "src/app/checkout/page.tsx",
      "src/app/club/page.tsx",
      "src/app/club/me/page.tsx",
      "src/app/club/card/page.tsx",
      "src/app/club/verify/page.tsx",
      "src/features/favorites/favorites-screen.tsx",
      "src/features/account/account-screen.tsx",
      "src/features/info-pages/info-page-view.tsx",
      "src/features/orders/order-tracking-screen.tsx",
    ]) {
      expect(read(f), f).toMatch(/<BackLink /);
    }
  });
});

describe("prices read 39.00 ₪ everywhere", () => {
  it("screen prices are an LTR isolate around the same text; printing keeps the plain text", () => {
    expect(formatPrice(39)).toBe("39.00 ₪");
    expect(displayPrice(39)).toBe("⁦39.00 ₪⁩");
    expect(displayPrice(-10)).toBe("⁦-10.00 ₪⁩");
    expect(displayAmountOff(5)).toBe("⁦−5.00 ₪⁩");
    expect(read("src/lib/orders/kitchen-ticket.ts")).not.toMatch(/displayPrice/);
  });

  it("customer screens use displayPrice, with the minus inside the price", () => {
    const bad = customerFiles().filter((f) => /\bformatPrice\(|[-−]\{displayPrice\(/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});

describe("opening hours", () => {
  it("splits days and the time range", () => {
    expect(splitHoursLine("الخميس–السبت: 07:00–00:00")).toEqual({ days: "الخميس–السبت", value: "07:00–00:00", isTime: true });
    expect(splitHoursLine("שבת: סגור")).toEqual({ days: "שבת", value: "סגור", isTime: false });
    expect(splitHoursLine("free text")).toEqual({ days: "", value: "free text", isTime: false });
  });

  it("the time range is one left-to-right unit that does not wrap", () => {
    const { container } = render(<OpeningHoursText text={"الأحد–الأربعاء: 07:00–23:00\nالخميس–السبت: 07:00–00:00"} />);
    const ranges = container.querySelectorAll("bdi[data-hours-range]");
    expect(ranges).toHaveLength(2);
    expect(ranges[1]!.getAttribute("dir")).toBe("ltr");
    expect(ranges[1]!.className).toMatch(/whitespace-nowrap/);
    expect(ranges[1]!.textContent).toBe("07:00–00:00");
  });

  it("footer, account and info pages use it", () => {
    for (const f of ["src/components/layout/footer.tsx", "src/features/account/account-screen.tsx", "src/features/info-pages/info-page-view.tsx"]) {
      expect(read(f), f).toMatch(/<OpeningHoursText /);
    }
  });
});

describe("category strip arrows", () => {
  it("toward the end scrolls left in RTL and right in LTR", () => {
    for (const [dir, sign] of [["rtl", -1], ["ltr", 1]] as const) {
      const el = document.createElement("div");
      el.style.direction = dir;
      document.body.append(el);
      const scrollBy = vi.fn();
      el.scrollBy = scrollBy as unknown as typeof el.scrollBy;
      scrollHorizontalBy(el, 300, "auto");
      expect((scrollBy.mock.calls[0]![0] as ScrollToOptions).left).toBe(300 * sign);
      el.remove();
    }
  });

  it("start arrow and fade sit at the start edge (right in Hebrew / Arabic), labels translated", () => {
    const src = read("src/components/ui/horizontal-scroller.tsx");
    expect(src).not.toMatch(/isRtl \? "end-0/);
    expect(src).not.toMatch(/Scroll categories/);
    expect(src).toMatch(/common\.scrollStart/);
    expect(src).toMatch(/common\.scrollEnd/);
  });
});

describe("Show more", () => {
  it("first N, then N more, the count says how many are left", () => {
    const items = Array.from({ length: 15 }, (_, i) => i);
    const { result } = renderHook(() => useShowMore(items, 6));
    expect(result.current.visible).toHaveLength(6);
    expect(result.current.hidden).toBe(9);
    act(() => result.current.showMore());
    expect(result.current.visible).toHaveLength(12);
    act(() => result.current.showMore());
    expect(result.current.hidden).toBe(0);
  });

  it("starts over on a new tab / filter", () => {
    const items = Array.from({ length: 25 }, (_, i) => i);
    const { result, rerender } = renderHook(({ key }) => useShowMore(items, 10, key), { initialProps: { key: "done|all" } });
    act(() => result.current.showMore());
    expect(result.current.visible).toHaveLength(20);
    rerender({ key: "active|all" });
    expect(result.current.visible).toHaveLength(10);
  });

  it("button text in each language; no button when nothing is hidden", () => {
    for (const [loc, text] of [["he", "הצג עוד (4)"], ["ar", "عرض المزيد (4)"], ["en", "Show more (4)"]] as const) {
      locale = loc;
      render(<ShowMoreList items={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]} step={6} render={(n) => <p key={n}>row {n}</p>} />);
      expect(screen.getAllByText(/^row /)).toHaveLength(6);
      fireEvent.click(screen.getByText(text));
      expect(screen.getAllByText(/^row /)).toHaveLength(10);
      expect(document.querySelector("[data-show-more]")).toBeNull();
      cleanup();
    }
  });

  it("10 orders, 10 points rows, 6 products in the assistant", () => {
    expect(read("src/features/orders/my-orders-screen.tsx")).toMatch(/const ORDERS_STEP = 10;/);
    expect(read("src/app/club/me/page.tsx")).toMatch(/const CLUB_HISTORY_STEP = 10;/);
    expect(read("src/features/assistant/assistant-drawer.tsx")).toMatch(/const ASSISTANT_LIST_STEP = 6;/);
  });
});

describe("texts", () => {
  it("every new text exists in Hebrew, Arabic and English", () => {
    for (const key of ["common.showMore", "common.scrollStart", "common.scrollEnd", "cart.toMenu", "checkout.backToMenu", "common.back"]) {
      for (const loc of ["he", "ar", "en"] as const) {
        expect(UI_TRANSLATIONS_SEED[loc][key], `${loc} ${key}`).toBeTruthy();
      }
    }
    expect(UI_TRANSLATIONS_SEED.he["common.showMore"]).toContain("{count}");
    expect(UI_TRANSLATIONS_SEED.ar["common.showMore"]).toContain("{count}");
    expect(UI_TRANSLATIONS_SEED.en["common.showMore"]).toContain("{count}");
  });
});
