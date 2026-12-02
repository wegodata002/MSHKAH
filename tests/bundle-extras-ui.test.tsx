import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bundle } from "@/lib/bundles/bundle";
import type { BundleReport } from "@/lib/bundles/report";
import type { CartItem, Category, Product } from "@/types";

/**
 * feat/bundle-extras, on screen: the cart's bundle hint and the chooser opened with the cart's
 * products, bundles on the in-store display (/menu-display), the bundle sales report window, and
 * the assistant's bundle card opening that bundle on the Offers page.
 */

const NOW = Date.parse("2026-12-02T10:00:00.000Z");

function prod(id: string, categoryId: string, price: number, over: Partial<Product> = {}): Product {
  return {
    id,
    name_he: `${id}-he`,
    name_ar: `${id}-ar`,
    name_en: `${id}-en`,
    description_he: "",
    description_ar: "",
    description_en: "",
    categoryId,
    price,
    image: "",
    available: true,
    active: true,
    sortOrder: 1,
    ...over,
  } as unknown as Product;
}
const cat = (id: string): Category => ({ id, name_he: `${id}-he`, name_ar: `${id}-ar`, name_en: `${id}-en`, icon: "", image: "", color: "#000", sortOrder: 1, active: true, parentId: null }) as Category;

const PRODUCTS = [prod("latte", "coffee", 18), prod("cappuccino", "coffee", 20), prod("croissant", "pastry", 16), prod("muffin", "pastry", 14)];
const CATEGORIES = [cat("coffee"), cat("pastry")];
const BUNDLE: Bundle = {
  id: "morning",
  name: { he: "בוקר", ar: "صباح", en: "Morning" },
  description: { he: "", ar: "", en: "" },
  price: 30,
  startsAt: "2026-01-01T00:00:00.000Z",
  endsAt: "2027-01-01T00:00:00.000Z",
  slots: [
    { id: "s1", kind: "choice", productIds: ["latte", "cappuccino"], choose: 1 },
    { id: "s2", kind: "fixed", productId: "croissant", quantity: 1 },
  ],
  freeDelivery: false,
  freeDeliveryMin: 0,
  couponsAllowed: false,
};

const cart = {
  items: [] as CartItem[],
  swapToBundle: vi.fn(),
  addBundle: vi.fn(),
  openCart: vi.fn(),
};
const state = { bundles: [BUNDLE] as Bundle[], locale: "he" as "he" | "ar" | "en" };
const fetchReport = vi.fn();

vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => ADMIN_TRANSLATIONS[state.locale][key] ?? UI_TRANSLATIONS_SEED[state.locale][key] ?? fallback ?? key;
  return {
    useT: () => t,
    useOptionalT: () => t,
    useLocale: () => ({ locale: state.locale, dir: state.locale === "en" ? "ltr" : "rtl" }),
  };
});
vi.mock("@/features/cart/cart-context", () => ({
  useCart: () => ({
    ...cart,
    activeBundles: state.bundles,
    liveProducts: new Map(PRODUCTS.map((p) => [p.id, p])),
  }),
}));
vi.mock("@/features/bundles/use-bundles", () => ({ useActiveBundles: () => ({ bundles: state.bundles, loaded: true }) }));
vi.mock("@/features/sales/sale-price-view", async (orig) => ({ ...(await orig<object>()), useSaleClock: () => NOW }));
vi.mock("@/hooks/useProducts", () => ({
  useProducts: () => ({ products: PRODUCTS, loading: false }),
  useCategories: () => ({ categories: CATEGORIES, loading: false }),
}));
vi.mock("@/hooks/useModifiers", () => ({ useProductBuilderConfig: () => ({ config: null, loading: false }) }));
vi.mock("@/hooks/useIsMobile", () => ({ useIsMobile: () => false }));
vi.mock("@/features/catalog/catalog-modifier-preview-context", () => ({
  CatalogModifierPreviewProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useProductModifierPreview: () => [],
}));
vi.mock("@/components/ui/horizontal-scroller", () => ({
  HorizontalScroller: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/layout/language-switcher", () => ({ LanguageSwitcher: () => null }));
vi.mock("@/components/brand/app-logo", () => ({ AppLogo: () => null }));
vi.mock("@/lib/auth/client-admin-fetch", () => ({ clientAdminFetch: (...a: unknown[]) => fetchReport(...a), isPermissionDenied: () => false }));
vi.mock("@/lib/staff/types", () => ({ jerusalemDate: () => "2026-12-02" }));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: ({ fill: _f, unoptimized: _u, priority: _p, ...rest }: Record<string, unknown>) => <img {...(rest as object)} />,
}));
const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => "/offers",
  useSearchParams: () => new URLSearchParams(search),
}));

const { CartBundleHint } = await import("@/features/bundles/cart-bundle-hint");
const { MenuDisplayView } = await import("@/features/menu-display/menu-display-view");
const { BundleSalesReport } = await import("@/features/admin/bundle-sales-report");
const { BundlesSection } = await import("@/features/bundles/bundles-section");
const { bundleOfferHref } = await import("@/features/assistant/assistant-parts");

const line = (lineId: string, p: Product, quantity = 1): CartItem => ({ lineId, product: p, quantity, selections: [], unitPrice: p.price });

beforeEach(() => {
  state.bundles = [BUNDLE];
  state.locale = "he";
  cart.items = [];
  cart.swapToBundle.mockReset();
  sessionStorage.clear();
  fetchReport.mockReset();
  replace.mockReset();
  search = "";
});
afterEach(cleanup);

describe("cart hint", () => {
  it("a latte in the cart: 'add croissant', the bundle price, the saving, a button", () => {
    cart.items = [line("l1", PRODUCTS[0]!)];
    render(<CartBundleHint />);
    const hint = screen.getByText((_, el) => el?.hasAttribute("data-cart-bundle-hint-text") ?? false);
    expect(hint.textContent).toContain("croissant-he");
    expect(hint.textContent).toContain("בוקר");
    expect(hint.textContent).toContain("30.00");
    expect(document.querySelector("[data-cart-bundle-hint-save]")!.textContent).toContain("4.00");
    expect(screen.getByText("השלמת החבילה")).toBeTruthy();
  });

  it("in Arabic and English too", () => {
    cart.items = [line("l1", PRODUCTS[0]!)];
    state.locale = "ar";
    const { unmount } = render(<CartBundleHint />);
    expect(document.querySelector("[data-cart-bundle-hint-text]")!.textContent).toContain("أضيفوا");
    expect(screen.getByText("إكمال الباقة")).toBeTruthy();
    unmount();
    state.locale = "en";
    render(<CartBundleHint />);
    expect(document.querySelector("[data-cart-bundle-hint-text]")!.textContent).toMatch(/^Add croissant-en and get Morning for/);
  });

  it("nothing to suggest: an empty cart, or no saving", () => {
    const { container, unmount } = render(<CartBundleHint />);
    expect(container.querySelector("[data-cart-bundle-hint]")).toBeNull();
    unmount();
    cart.items = [line("l1", PRODUCTS[0]!)];
    state.bundles = [{ ...BUNDLE, price: 40 }];
    render(<CartBundleHint />);
    expect(document.querySelector("[data-cart-bundle-hint]")).toBeNull();
  });

  it("everything in the cart: 'switch to the bundle'", () => {
    cart.items = [line("l1", PRODUCTS[1]!), line("l2", PRODUCTS[2]!)];
    render(<CartBundleHint />);
    expect(screen.getByText("מעבר לחבילה")).toBeTruthy();
  });

  it("✕ hides it for this visit", () => {
    cart.items = [line("l1", PRODUCTS[0]!)];
    const { unmount } = render(<CartBundleHint />);
    fireEvent.click(screen.getByLabelText("סגירת ההצעה"));
    expect(document.querySelector("[data-cart-bundle-hint]")).toBeNull();
    unmount();
    render(<CartBundleHint />);
    expect(document.querySelector("[data-cart-bundle-hint]")).toBeNull();
  });

  it("the button opens the chooser with the latte already chosen (from the cart); adding swaps it into the bundle", async () => {
    cart.items = [line("l1", PRODUCTS[0]!)];
    render(<CartBundleHint />);
    fireEvent.click(screen.getByText("השלמת החבילה"));
    const sheet = await screen.findByRole("dialog");
    const latte = within(sheet).getByRole("radio", { name: /latte-he/ });
    expect(latte.getAttribute("aria-checked")).toBe("true");
    expect(within(sheet).getByText("✓ מהעגלה שלך")).toBeTruthy();
    fireEvent.click(within(sheet).getByText(/הוספה לעגלה/));
    expect(cart.swapToBundle).toHaveBeenCalledTimes(1);
    const [added, sources] = cart.swapToBundle.mock.calls[0]!;
    expect(added).toMatchObject({ bundleId: "morning", quantity: 1 });
    expect(added.picks.map((p: { slotId: string; product: Product }) => [p.slotId, p.product.id])).toEqual([["s1", "latte"], ["s2", "croissant"]]);
    expect(sources).toEqual(["l1", ""]);
  });

  it("choosing another coffee in the window: the latte stays in the cart", async () => {
    cart.items = [line("l1", PRODUCTS[0]!)];
    render(<CartBundleHint />);
    fireEvent.click(screen.getByText("השלמת החבילה"));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("radio", { name: /cappuccino-he/ }));
    expect(within(sheet).queryByText("✓ מהעגלה שלך")).toBeNull();
    fireEvent.click(within(sheet).getByText(/הוספה לעגלה/));
    expect(cart.swapToBundle.mock.calls[0]![1]).toEqual(["", ""]);
  });
});

describe("in-store display (/menu-display)", () => {
  it("a 'Bundles' tab and the bundles first under 'All'; the card opens what's inside (no cart)", async () => {
    render(<MenuDisplayView />);
    expect(document.querySelector("[data-menu-display-bundles-tab]")).toBeTruthy();
    expect(document.querySelector("[data-menu-display-bundles] [data-bundle-card='morning']")).toBeTruthy();
    expect(screen.getAllByText("latte-he").length).toBeGreaterThan(0); // products still there
    fireEvent.click(screen.getByText("מה בחבילה", { selector: "span" }));
    const modal = await screen.findByRole("dialog");
    const parts = within(modal).getAllByText((_, el) => el?.tagName === "LI" && el.hasAttribute("data-menu-bundle-part"));
    expect(parts.map((p) => p.textContent)).toEqual(["1בחירה של 1 מתוך: latte-he, cappuccino-he", "2croissant-he"]);
    expect(within(modal).getByText("להזמנה: בדלפק, או באתר בעמוד המבצעים.")).toBeTruthy();
    expect(within(modal).queryByText(/הוספה לעגלה/)).toBeNull();
  });

  it("the 'Bundles' tab shows only the bundles; no bundles → no tab", () => {
    const { unmount } = render(<MenuDisplayView />);
    fireEvent.click(document.querySelector("[data-menu-display-bundles-tab]")!);
    expect(document.querySelector("[data-bundle-card='morning']")).toBeTruthy();
    expect(screen.queryByText("latte-he")).toBeNull();
    unmount();
    state.bundles = [];
    render(<MenuDisplayView />);
    expect(document.querySelector("[data-menu-display-bundles-tab]")).toBeNull();
    expect(document.querySelector("[data-menu-display-bundles]")).toBeNull();
  });
});

const REPORT: BundleReport = {
  rows: [
    { bundleId: "morning", savedName: "בוקר", sold: 3, orders: 2, revenue: 90, addons: 4, saved: 18 },
    { bundleId: "gone", savedName: "ישנה", sold: 1, orders: 1, revenue: 25, addons: 0, saved: 5 },
  ],
  totals: { sold: 4, orders: 2, revenue: 115, addons: 4, saved: 23 },
  ordersCounted: 9,
};

describe("bundle sales report window", () => {
  it("opens on 7 days; table rows, a deleted bundle marked, the total; cards on a phone", async () => {
    fetchReport.mockResolvedValue({ ok: true, data: { report: REPORT } });
    render(<BundleSalesReport names={new Map([["morning", BUNDLE.name]])} />);
    await waitFor(() => expect(document.querySelector("[data-bundle-report-table]")).toBeTruthy());
    expect(fetchReport).toHaveBeenCalledWith("/api/admin/bundles", { action: "report", from: "2026-11-26", to: "2026-12-02" });
    const rows = document.querySelectorAll("[data-bundle-report-table] tbody tr");
    expect([...rows].map((r) => r.querySelector("td")!.textContent)).toEqual(["בוקר", "ישנה (נמחקה)"]);
    expect(document.querySelector("[data-bundle-report-total]")!.textContent).toContain("115.00");
    expect(document.querySelectorAll("[data-bundle-report-card]")).toHaveLength(3);
    expect(document.querySelector("[data-bundle-report-counted]")!.textContent).toBe("9 הזמנות נספרו בטווח, 2 מהן עם חבילה.");
  });

  it("presets ask the server for their range; 'Other range' checks it first", async () => {
    fetchReport.mockResolvedValue({ ok: true, data: { report: { ...REPORT, rows: [] } } });
    render(<BundleSalesReport names={new Map()} />);
    await screen.findByText("לא נמכרו חבילות בטווח הזה.");
    fireEvent.click(screen.getByText("החודש"));
    await waitFor(() => expect(fetchReport).toHaveBeenLastCalledWith("/api/admin/bundles", { action: "report", from: "2026-12-01", to: "2026-12-02" }));
    fireEvent.click(screen.getByText("טווח אחר"));
    const calls = fetchReport.mock.calls.length;
    fireEvent.change(document.querySelector("[data-bundle-report-from]")!, { target: { value: "2026-12-02" } });
    fireEvent.change(document.querySelector("[data-bundle-report-to]")!, { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByText("הצגה"));
    expect(await screen.findByText(/טווח לא תקין/)).toBeTruthy();
    expect(fetchReport.mock.calls.length).toBe(calls);
  });

  it("a failed load says so", async () => {
    fetchReport.mockResolvedValue({ ok: false, status: 500 });
    render(<BundleSalesReport names={new Map()} />);
    expect(await screen.findByText("לא הצלחנו לטעון את הדוח.")).toBeTruthy();
  });
});

describe("assistant → the bundle on the Offers page", () => {
  it("the chat card links to /offers?bundle=<id>", () => {
    expect(bundleOfferHref("morning")).toBe("/offers?bundle=morning");
  });

  it("/offers?bundle=morning opens its chooser and takes the parameter off; an unknown id opens nothing", async () => {
    search = "bundle=morning";
    const { unmount } = render(<BundlesSection products={PRODUCTS} openFromUrl />);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(replace).toHaveBeenCalledWith("/offers", { scroll: false });
    unmount();
    search = "bundle=nope";
    replace.mockReset();
    render(<BundlesSection products={PRODUCTS} openFromUrl />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(replace).toHaveBeenCalledWith("/offers", { scroll: false });
  });

  it("the menu's own bundles (no openFromUrl) ignore the parameter", async () => {
    search = "bundle=morning";
    render(<BundlesSection products={PRODUCTS} />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });
});
