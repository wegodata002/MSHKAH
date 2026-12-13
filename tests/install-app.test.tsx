import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let locale: "he" | "ar" | "en" = "he";
let pathname = "/";

vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const t = (key: string, fallback?: string) => UI_TRANSLATIONS_SEED[locale][key] ?? fallback ?? key;
  return {
    useT: () => t,
    useOptionalT: () => t,
    useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl", t }),
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const ROOT = process.cwd();
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

const UA = {
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  ipadAsMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0",
};

function setDevice(ua: string, opts: { touch?: number; standalone?: boolean } = {}) {
  Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
  Object.defineProperty(window.navigator, "maxTouchPoints", { value: opts.touch ?? 0, configurable: true });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("standalone") ? Boolean(opts.standalone) : false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

/** A fresh install store (it keeps state at module level) and fresh components. */
async function load() {
  vi.resetModules();
  const store = await import("@/components/pwa/install-store");
  const { InstallDialog } = await import("@/components/pwa/install-dialog");
  const { InstallAppLink } = await import("@/components/pwa/install-app-link");
  const { PwaManager } = await import("@/components/pwa/pwa-manager");
  return { store, InstallDialog, InstallAppLink, PwaManager };
}

function fakeInstallOffer(outcome: "accepted" | "dismissed") {
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
    prompt: ReturnType<typeof vi.fn>;
    userChoice: Promise<{ outcome: string }>;
  };
  event.prompt = vi.fn(async () => undefined);
  event.userChoice = Promise.resolve({ outcome });
  return event;
}

beforeEach(() => {
  locale = "he";
  pathname = "/";
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});
afterEach(() => cleanup());

describe("install decisions (lib/pwa/install)", async () => {
  const lib = await import("@/lib/pwa/install");

  it("tells iPhone, iPad (which says Mac), Android and computers apart", () => {
    expect(lib.detectPlatform({ userAgent: UA.iphone })).toBe("ios");
    expect(lib.detectPlatform({ userAgent: UA.ipadAsMac, maxTouchPoints: 5 })).toBe("ios");
    expect(lib.detectPlatform({ userAgent: UA.ipadAsMac, maxTouchPoints: 0 })).toBe("desktop");
    expect(lib.detectPlatform({ userAgent: UA.android })).toBe("android");
    expect(lib.detectPlatform({ userAgent: UA.windows })).toBe("desktop");
  });

  it("knows the browsers inside WhatsApp / Instagram / Facebook", () => {
    expect(lib.isInAppBrowser(UA.instagram)).toBe(true);
    expect(lib.isInAppBrowser("Mozilla/5.0 (Linux; Android 14) WhatsApp/2.24")).toBe(true);
    expect(lib.isInAppBrowser("Mozilla/5.0 [FBAN/FBIOS;FBAV/450.0]")).toBe(true);
    expect(lib.isInAppBrowser(UA.iphone)).toBe(false);
    expect(lib.isInAppBrowser(UA.android)).toBe(false);
  });

  it("picks what the window shows", () => {
    const base = { platform: "android" as const, inAppBrowser: false, canPrompt: false, standalone: false };
    expect(lib.installMode({ ...base, standalone: true, canPrompt: true })).toBe("installed");
    expect(lib.installMode({ ...base, inAppBrowser: true, canPrompt: true })).toBe("in-app");
    expect(lib.installMode({ ...base, canPrompt: true })).toBe("prompt");
    expect(lib.installMode({ ...base, platform: "ios" })).toBe("ios");
    expect(lib.installMode(base)).toBe("manual");
    expect(lib.installMode({ ...base, platform: "desktop" })).toBe("manual");
  });

  it("the menu / footer link: hidden in the app and once installed (iPhone cannot know, so it stays)", () => {
    expect(lib.showInstallLink({ standalone: true, installed: false, platform: "ios" })).toBe(false);
    expect(lib.showInstallLink({ standalone: false, installed: true, platform: "android" })).toBe(false);
    expect(lib.showInstallLink({ standalone: false, installed: true, platform: "desktop" })).toBe(false);
    expect(lib.showInstallLink({ standalone: false, installed: true, platform: "ios" })).toBe(true);
    expect(lib.showInstallLink({ standalone: false, installed: false, platform: "android" })).toBe(true);
  });

  it("the banner: second visit on, 30 days after ✕, never in the app / paying / staff pages", () => {
    const now = Date.UTC(2026, 11, 13);
    const ios = {
      standalone: false,
      installed: false,
      platform: "ios" as const,
      inAppBrowser: false,
      canPrompt: false,
      visits: 2,
      dismissedAt: null,
      now,
      pathname: "/catalog",
    };
    expect(lib.shouldShowInstallBanner(ios)).toBe(true);
    expect(lib.shouldShowInstallBanner({ ...ios, visits: 1 })).toBe(false);
    expect(lib.shouldShowInstallBanner({ ...ios, standalone: true })).toBe(false);
    expect(lib.shouldShowInstallBanner({ ...ios, inAppBrowser: true })).toBe(false);
    expect(lib.shouldShowInstallBanner({ ...ios, dismissedAt: now - 10 * 86_400_000 })).toBe(false);
    expect(lib.shouldShowInstallBanner({ ...ios, dismissedAt: now - 31 * 86_400_000 })).toBe(true);
    for (const path of ["/checkout", "/payment/return", "/staff", "/staff/join", "/admin/orders", "/menu-display"]) {
      expect(lib.shouldShowInstallBanner({ ...ios, pathname: path })).toBe(false);
    }
    const android = { ...ios, platform: "android" as const };
    expect(lib.shouldShowInstallBanner(android)).toBe(false);
    expect(lib.shouldShowInstallBanner({ ...android, canPrompt: true })).toBe(true);
    expect(lib.shouldShowInstallBanner({ ...android, canPrompt: true, installed: true })).toBe(false);
  });

  it("reads stored numbers safely", () => {
    expect(lib.readStoredNumber(null)).toBeNull();
    expect(lib.readStoredNumber("")).toBeNull();
    expect(lib.readStoredNumber("abc")).toBeNull();
    expect(lib.readStoredNumber("12")).toBe(12);
  });
});

describe("three installable apps: name, icon, manifest", async () => {
  const { PWA_APPS, PWA_ICONS, PWA_SW_VERSION, STAFF_MANIFEST_PATH } = await import("@/lib/pwa/config");
  const { buildPwaManifest } = await import("@/lib/pwa/manifest");
  const { pwaAppMetadata } = await import("@/lib/pwa/metadata");

  it("names: MISHKAT CAFE, MISHKAT Admin, MISHKAT Staff (no MSHKAH)", () => {
    expect(PWA_APPS.customer.name).toBe("MISHKAT CAFE");
    expect(PWA_APPS.admin.name).toBe("MISHKAT Admin");
    expect(PWA_APPS.staff.name).toBe("MISHKAT Staff");
    for (const app of Object.values(PWA_APPS)) expect(app.shortName.length).toBeLessThanOrEqual(13);
  });

  it("the store keeps id / start \"/\" (existing installs update the same app); staff is its own app under /staff", () => {
    const customer = buildPwaManifest("customer");
    expect(customer.id).toBe("/");
    expect(customer.start_url).toBe("/");
    expect(customer.display).toBe("standalone");
    const staff = buildPwaManifest("staff");
    expect(staff).toMatchObject({ id: "/staff", start_url: "/staff", scope: "/staff", name: "MISHKAT Staff", display: "standalone" });
    const admin = buildPwaManifest("admin");
    expect(admin).toMatchObject({ name: "MISHKAT Admin", display: "standalone", start_url: "/" });
    // Each app its own icons, each with a maskable one for Android.
    const srcs = [customer, staff, admin].map((m) => m.icons!.map((i) => i.src).join());
    expect(new Set(srcs).size).toBe(3);
    for (const m of [customer, staff, admin]) {
      expect(m.icons!.map((i) => `${i.sizes}:${i.purpose}`)).toEqual(["192x192:any", "512x512:any", "512x512:maskable"]);
    }
  });

  it("/manifest.webmanifest: the store on its address, the admin on portal., nothing on menu.", async () => {
    const { GET } = await import("@/app/manifest.webmanifest/route");
    const get = (h: string) => GET({ headers: new Headers({ host: h }) } as never);
    const store = get("mishkatcafe.dev");
    expect(store.headers.get("content-type")).toContain("application/manifest+json");
    expect(await store.json()).toMatchObject({ name: "MISHKAT CAFE", id: "/" });
    expect(await get("portal.mishkatcafe.dev").json()).toMatchObject({ name: "MISHKAT Admin", display: "standalone" });
    expect(get("menu.mishkatcafe.dev").status).toBe(404);
    // Not app/manifest.ts: Next.js would put its link on /staff too, over the staff manifest.
    expect(existsSync(resolve(ROOT, "src/app/manifest.ts"))).toBe(false);
  });

  it("/staff/manifest.webmanifest serves the staff app as a manifest", async () => {
    const { GET } = await import("@/app/staff/manifest.webmanifest/route");
    const res = GET();
    expect(res.headers.get("content-type")).toContain("application/manifest+json");
    expect(await res.json()).toMatchObject({ name: "MISHKAT Staff", start_url: "/staff" });
    expect(STAFF_MANIFEST_PATH).toBe("/staff/manifest.webmanifest");
  });

  it("iPhone name and icon per app (Add to Home Screen reads the page tags)", () => {
    const customer = pwaAppMetadata("customer");
    expect(customer.appleWebApp).toMatchObject({ capable: true, title: "MISHKAT CAFE" });
    expect(customer.manifest).toBe("/manifest.webmanifest");
    const staff = pwaAppMetadata("staff");
    expect(staff.appleWebApp).toMatchObject({ title: "MISHKAT Staff" });
    expect(staff.manifest).toBe(STAFF_MANIFEST_PATH);
    expect(JSON.stringify(staff.icons)).toContain("/icons/staff-apple-180.png");
    const admin = pwaAppMetadata("admin");
    expect(admin.appleWebApp).toMatchObject({ title: "MISHKAT Admin" });
    expect(JSON.stringify(admin.icons)).toContain("/icons/admin-apple-180.png");
    expect(read("src/app/staff/layout.tsx")).toContain('pwaAppMetadata("staff")');
    expect(read("src/app/admin/layout.tsx")).toContain('pwaAppMetadata("admin")');
  });

  it("every icon file exists at its size; iPhone icons have no transparency (iOS would fill it black)", async () => {
    const sharp = (await import("sharp")).default;
    for (const kind of ["app", "admin", "staff"]) {
      for (const [file, size] of [["192", 192], ["512", 512], ["maskable-512", 512], ["apple-180", 180]] as const) {
        const path = resolve(ROOT, `public/icons/${kind}-${file}.png`);
        expect(existsSync(path)).toBe(true);
        const meta = await sharp(path).metadata();
        expect([meta.width, meta.height]).toEqual([size, size]);
        if (file === "apple-180") expect(meta.hasAlpha).toBe(false);
      }
    }
    expect(PWA_ICONS.appleTouch).toBe("/icons/app-apple-180.png");
    // Old files stay for apps installed before.
    for (const old of ["icon-192.png", "icon-512.png", "apple-touch-icon.png"]) expect(existsSync(resolve(ROOT, "public", old))).toBe(true);
  });

  it("the service worker version moves on (old caches are dropped) and caches the new icons", () => {
    const sw = read("public/sw.js");
    expect(PWA_SW_VERSION).toBe("mshkah-pwa-4");
    expect(sw).toContain(`const SW_VERSION = "${PWA_SW_VERSION}";`);
    expect(sw).toContain('"/icons/app-192.png"');
    expect(sw).not.toContain('"/icon-192.png"');
    expect(sw).toMatch(/keys\.filter\(\(key\) => !key\.startsWith\(SW_VERSION\)\)/);
  });

  it("a first visit no longer reloads the page (only a real update does)", () => {
    const src = read("src/components/pwa/pwa-manager.tsx");
    expect(src).toContain("const hadController = Boolean(navigator.serviceWorker.controller);");
    expect(src).toContain("if (hadController) window.location.reload();");
  });
});

describe("texts in he / ar / en", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const keys = Object.keys(UI_TRANSLATIONS_SEED.he).filter((k) => k.startsWith("pwa.app."));

  it("every install text exists in the three languages, none says MSHKAH", () => {
    expect(keys.length).toBeGreaterThanOrEqual(20);
    for (const lang of ["he", "ar", "en"] as const) {
      for (const key of keys) expect(UI_TRANSLATIONS_SEED[lang][key], `${lang} ${key}`).toBeTruthy();
      for (const [key, value] of Object.entries(UI_TRANSLATIONS_SEED[lang])) {
        if (key.startsWith("pwa.")) expect(value).not.toContain("MSHKAH");
      }
      expect(UI_TRANSLATIONS_SEED[lang]["pwa.installTitle"]).toBeUndefined();
      expect(ADMIN_TRANSLATIONS[lang]["admin.qr.appName"]).toBeTruthy();
    }
    expect(UI_TRANSLATIONS_SEED.ar["pwa.app.download"]).toBe("تنزيل التطبيق");
    expect(UI_TRANSLATIONS_SEED.en["pwa.app.download"]).toBe("Download the app");
  });

  it("every pwa.app key used in the code exists", () => {
    const code = ["install-dialog.tsx", "install-app-link.tsx", "pwa-manager.tsx"].map((f) => read(`src/components/pwa/${f}`)).join("\n");
    const used = [...code.matchAll(/t\("(pwa\.app\.[A-Za-z0-9]+)"/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(10);
    for (const key of used) expect(keys).toContain(key);
  });
});

describe("the install window", () => {
  it("iPhone: three steps (Share → Add to Home Screen → Add), in Arabic", async () => {
    locale = "ar";
    setDevice(UA.iphone);
    const { store, InstallDialog } = await load();
    render(<InstallDialog />);
    act(() => store.openInstallDialog());
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("data-install-dialog")).toBe("ios");
    expect(dialog.querySelectorAll("[data-install-step]")).toHaveLength(3);
    expect(dialog.textContent).toContain("اضغطوا على زر المشاركة");
    expect(dialog.textContent).toContain("إضافة إلى الشاشة الرئيسية");
    expect(dialog.getAttribute("dir")).toBe("rtl");
    // Dark mode: the window takes the theme's background, not a fixed white.
    expect(dialog.getAttribute("style")).toContain("var(--color-warm-white)");
  });

  it("Instagram's browser: open in the browser + copy the link (with ?install=1)", async () => {
    locale = "en";
    setDevice(UA.instagram);
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { store, InstallDialog } = await load();
    render(<InstallDialog />);
    act(() => store.openInstallDialog());
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("data-install-dialog")).toBe("in-app");
    expect(dialog.getAttribute("dir")).toBe("ltr");
    fireEvent.click(screen.getByText("Copy link"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("install=1")));
    expect(await screen.findByText("Link copied")).toBeTruthy();
  });

  it("a computer with no install offer: where to find it in the browser menu", async () => {
    setDevice(UA.windows);
    const { store, InstallDialog } = await load();
    render(<InstallDialog />);
    act(() => store.openInstallDialog());
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("data-install-dialog")).toBe("manual");
    expect(dialog.textContent).toContain("סמל ההתקנה בשורת הכתובת");
  });

  it("inside the app: says so instead of steps", async () => {
    setDevice(UA.iphone, { standalone: true });
    const { store, InstallDialog } = await load();
    render(<InstallDialog />);
    act(() => store.openInstallDialog());
    expect((await screen.findByRole("dialog")).getAttribute("data-install-dialog")).toBe("installed");
  });
});

describe("the banner, the link and the QR link", () => {
  it("Android: banner from the second visit; Download opens the browser's install window; installed → gone", async () => {
    setDevice(UA.android);
    localStorage.setItem("mishkat-install-visits", "1");
    const { PwaManager } = await load();
    const offer = fakeInstallOffer("accepted");
    act(() => {
      window.dispatchEvent(offer);
    });
    expect(offer.defaultPrevented).toBe(true);
    const { container } = render(<PwaManager />);
    await waitFor(() => expect(container.querySelector("[data-install-banner='android']")).toBeTruthy());
    expect(container.textContent).toContain("האפליקציה של MISHKAT CAFE");
    expect(localStorage.getItem("mishkat-install-visits")).toBe("2");
    fireEvent.click(container.querySelector("[data-install-banner-button]")!);
    await waitFor(() => expect(offer.prompt).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(container.querySelector("[data-install-banner]")).toBeNull());
    expect(localStorage.getItem("mishkat-app-installed")).toBe("1");
  });

  it("first visit: no banner; the same session never counts twice", async () => {
    setDevice(UA.iphone);
    const { PwaManager } = await load();
    const first = render(<PwaManager />);
    await waitFor(() => expect(localStorage.getItem("mishkat-install-visits")).toBe("1"));
    expect(first.container.querySelector("[data-install-banner]")).toBeNull();
    first.unmount();
    render(<PwaManager />);
    expect(localStorage.getItem("mishkat-install-visits")).toBe("1");
  });

  it("iPhone: ✕ hides the banner for 30 days; Download opens the steps", async () => {
    setDevice(UA.iphone);
    localStorage.setItem("mishkat-install-visits", "3");
    const { PwaManager } = await load();
    const { container } = render(<PwaManager />);
    await waitFor(() => expect(container.querySelector("[data-install-banner='ios']")).toBeTruthy());
    fireEvent.click(container.querySelector("[data-install-banner-button]")!);
    expect((await screen.findByRole("dialog")).getAttribute("data-install-dialog")).toBe("ios");
    fireEvent.click(screen.getByText("הבנתי"));
    fireEvent.click(container.querySelector("[data-install-dismiss]")!);
    await waitFor(() => expect(container.querySelector("[data-install-banner]")).toBeNull());
    const at = Number(localStorage.getItem("mishkat-install-dismissed-at"));
    expect(Date.now() - at).toBeLessThan(5000);
  });

  it("no banner at checkout, and none on the admin address", async () => {
    setDevice(UA.iphone);
    localStorage.setItem("mishkat-install-visits", "3");
    pathname = "/checkout";
    let mod = await load();
    let view = render(<mod.PwaManager />);
    await waitFor(() => expect(localStorage.getItem("mishkat-install-visits")).toBe("4"));
    expect(view.container.querySelector("[data-install-banner]")).toBeNull();
    view.unmount();
    pathname = "/";
    // jsdom runs on localhost; the portal check reads the hostname.
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: new URL("https://portal.mishkatcafe.dev/") });
    try {
      mod = await load();
      view = render(<mod.PwaManager />);
      await act(async () => undefined);
      expect(view.container.querySelector("[data-install-banner]")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
    }
  });

  it("?install=1 (the QR) opens the window and drops the parameter", async () => {
    setDevice(UA.iphone);
    window.history.replaceState(null, "", "/?install=1&lang=ar");
    const { PwaManager } = await load();
    render(<PwaManager />);
    expect((await screen.findByRole("dialog")).getAttribute("data-install-dialog")).toBe("ios");
    expect(window.location.search).toBe("?lang=ar");
  });

  it("the menu / footer link: shown in the browser, hidden inside the app", async () => {
    setDevice(UA.iphone);
    let mod = await load();
    const shown = render(<mod.InstallAppLink variant="menu" />);
    expect(await screen.findByText("הורדת האפליקציה")).toBeTruthy();
    shown.unmount();
    setDevice(UA.iphone, { standalone: true });
    mod = await load();
    const hidden = render(<mod.InstallAppLink variant="footer" />);
    await act(async () => undefined);
    expect(hidden.container.querySelector("[data-install-link]")).toBeNull();
    expect(read("src/components/layout/mobile-menu-drawer.tsx")).toContain('<InstallAppLink');
    expect(read("src/components/layout/footer.tsx")).toContain('variant="footer"');
  });
});

describe("Download the app in the admin and on the staff screen", async () => {
  const lib = await import("@/lib/pwa/install");

  it("each page installs its own app; each app remembers its own install", () => {
    expect(lib.installAppKind({ hostname: "portal.mishkatcafe.dev", pathname: "/" })).toBe("admin");
    expect(lib.installAppKind({ hostname: "localhost", pathname: "/admin/orders" })).toBe("admin");
    expect(lib.installAppKind({ hostname: "localhost", pathname: "/staff" })).toBe("staff");
    expect(lib.installAppKind({ hostname: "localhost", pathname: "/staff/join" })).toBe("staff");
    expect(lib.installAppKind({ hostname: "mishkatcafe.dev", pathname: "/catalog" })).toBe("customer");
    // Customers who installed before keep their flag.
    expect(lib.installedStorageKey("customer")).toBe("mishkat-app-installed");
    expect(new Set(["customer", "admin", "staff"].map((k) => lib.installedStorageKey(k as "customer")))).toHaveProperty("size", 3);
  });

  it("the staff screen: the button installs MISHKAT Staff (iPhone steps), in Arabic", async () => {
    locale = "ar";
    pathname = "/staff";
    setDevice(UA.iphone);
    const { InstallDialog, InstallAppLink } = await load();
    render(
      <>
        <InstallAppLink variant="staff" />
        <InstallDialog kind="staff" />
      </>
    );
    const link = await screen.findByText("تنزيل التطبيق");
    expect(link.closest("[data-install-link]")?.getAttribute("data-install-app")).toBe("staff");
    fireEvent.click(link);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("data-install-app")).toBe("staff");
    expect(dialog.getAttribute("data-install-dialog")).toBe("ios");
    expect(dialog.textContent).toContain("MISHKAT Staff");
    expect(dialog.textContent).toContain("شاشة الطاقم تُفتح مباشرة");
  });

  it("admin: a computer installs MISHKAT Admin through the browser's own window", async () => {
    locale = "en";
    pathname = "/admin";
    window.history.replaceState(null, "", "/admin");
    setDevice(UA.windows);
    const { InstallAppLink } = await load();
    const offer = fakeInstallOffer("accepted");
    render(<InstallAppLink variant="admin-menu" />);
    act(() => void window.dispatchEvent(offer));
    fireEvent.click(await screen.findByText("Download the app"));
    await waitFor(() => expect(offer.prompt).toHaveBeenCalled());
    await waitFor(() => expect(localStorage.getItem(lib.installedStorageKey("admin"))).toBe("1"));
    // The customer app is a different app: not marked as installed.
    expect(localStorage.getItem("mishkat-app-installed")).toBeNull();
  });

  it("hidden inside the installed admin / staff app; placed in the admin menu, sign-in page and staff screen", async () => {
    pathname = "/staff";
    setDevice(UA.android, { standalone: true });
    const { InstallAppLink } = await load();
    const view = render(<InstallAppLink variant="staff" />);
    await act(async () => undefined);
    expect(view.container.querySelector("[data-install-link]")).toBeNull();
    expect(read("src/features/admin/admin-header.tsx")).toMatch(/<InstallAppLink\s+variant="admin-menu"/);
    expect(read("src/features/auth/admin-login-form.tsx")).toContain('variant="login"');
    expect(read("src/features/staff/staff-screen.tsx")).toContain('variant="staff"');
  });
});
