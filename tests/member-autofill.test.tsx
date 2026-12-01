import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * fix/member-autofill: a logged-in club member's checkout gets phone, area, address and link (not
 * only the name): the join form takes an optional phone, members with orders from before the
 * details were kept get them from their own past orders, "My account" shows and edits them, and
 * "📍 My location" turns the browser's location into a Waze link (no address lookup).
 */

let locale: "he" | "ar" | "en" = "he";
vi.mock("@/components/providers/locale-provider", async () => {
  const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  return {
    useT: () => (key: string) => UI_TRANSLATIONS_SEED[locale][key] ?? ADMIN_TRANSLATIONS[locale][key] ?? key,
    useLocale: () => ({ locale, dir: locale === "en" ? "ltr" : "rtl" }),
  };
});
const ZONES = [
  { id: "z1", name: { he: "מרכז", ar: "المركز", en: "Center" }, fee: 10, minOrder: 0 },
  { id: "z2", name: { he: "צפון", ar: "الشمال", en: "North" }, fee: 15, minOrder: 0 },
];
vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({ settings: { fulfillment: { delivery: { zones: ZONES } } }, loading: false }),
}));

const { wazeLinkFromCoords, requestMyLocation } = await import("@/lib/fulfillment/my-location");
const { parseLocationLink } = await import("@/lib/fulfillment/location-link");
const { cleanPhoneInput } = await import("@/lib/customers/checkout-details");
const { detailsFromPastOrders, hasSavedCheckoutDetails, memberCheckoutDetails, memberDetailsEdit, PAST_ORDERS_LIMIT } = await import(
  "@/lib/loyalty/admin/checkout-details"
);
const { MyLocationButton } = await import("@/features/checkout/my-location-button");
const { MemberOrderDetails } = await import("@/features/account/member-order-details");
const { rememberJoinPhone, readJoinPhone, forgetJoinPhone } = await import("@/lib/loyalty/join-phone");
const { UI_TRANSLATIONS_SEED } = await import("@/data/ui-translations-seed");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const isDelete = (value: unknown) => Boolean(value && typeof value === "object" && value.constructor?.name?.includes("Delete"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  locale = "he";
});

function fakeGeo(answer: { ok: true; lat: number; lng: number } | { ok: false; code: number }): Geolocation {
  return {
    getCurrentPosition: (ok: PositionCallback, fail?: PositionErrorCallback | null) => {
      if (answer.ok) ok({ coords: { latitude: answer.lat, longitude: answer.lng } } as GeolocationPosition);
      else fail?.({ code: answer.code } as GeolocationPositionError);
    },
  } as unknown as Geolocation;
}

describe("📍 My location → Waze link", () => {
  it("coordinates become a Waze link the checkout and the server accept", () => {
    const url = wazeLinkFromCoords(32.9171234, 35.3012346)!;
    expect(url).toBe("https://waze.com/ul?ll=32.917123,35.301235&navigate=yes");
    expect(parseLocationLink(url)?.kind).toBe("waze");
  });

  it("no link from impossible coordinates", () => {
    expect(wazeLinkFromCoords(Number.NaN, 35)).toBeNull();
    expect(wazeLinkFromCoords(91, 35)).toBeNull();
    expect(wazeLinkFromCoords(32, 181)).toBeNull();
  });

  it("allowed → link; refused → denied; no fix → unavailable; no geolocation → unsupported", async () => {
    expect(await requestMyLocation(fakeGeo({ ok: true, lat: 32.9, lng: 35.3 }))).toEqual({
      ok: true,
      url: "https://waze.com/ul?ll=32.900000,35.300000&navigate=yes",
    });
    expect(await requestMyLocation(fakeGeo({ ok: false, code: 1 }))).toEqual({ ok: false, reason: "denied" });
    expect(await requestMyLocation(fakeGeo({ ok: false, code: 2 }))).toEqual({ ok: false, reason: "unavailable" });
    expect(await requestMyLocation(fakeGeo({ ok: false, code: 3 }))).toEqual({ ok: false, reason: "unavailable" });
    expect(await requestMyLocation(undefined)).toEqual({ ok: false, reason: "unsupported" });
  });

  it("the button fills the field; a refusal shows a short note and leaves the field alone", async () => {
    const onLink = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, geolocation: fakeGeo({ ok: true, lat: 32.9, lng: 35.3 }) });
    const { unmount } = render(<MyLocationButton onLink={onLink} />);
    fireEvent.click(screen.getByRole("button", { name: /המיקום שלי/ }));
    await waitFor(() => expect(onLink).toHaveBeenCalledWith("https://waze.com/ul?ll=32.900000,35.300000&navigate=yes"));
    expect(screen.getByRole("status").getAttribute("data-my-location-state")).toBe("done");
    unmount();

    const onLink2 = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, geolocation: fakeGeo({ ok: false, code: 1 }) });
    render(<MyLocationButton onLink={onLink2} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(UI_TRANSLATIONS_SEED.he["checkout.myLocationDenied"]));
    expect(onLink2).not.toHaveBeenCalled();
  });

  it("is next to the location-link field in the checkout's delivery card", () => {
    const fulfillment = read("src/features/checkout/checkout-fulfillment.tsx");
    const field = fulfillment.indexOf("data-location-link");
    const button = fulfillment.indexOf("<MyLocationButton onLink={onLocationLinkChange} />");
    expect(field).toBeGreaterThan(0);
    expect(button).toBeGreaterThan(field);
    // no address lookup service anywhere
    expect(read("src/lib/fulfillment/my-location.ts")).not.toMatch(/geocod|nominatim|maps\.googleapis/i);
  });
});

describe("members with orders from before: their own past orders, read only", () => {
  const ts = (ms: number) => ({ toMillis: () => ms });
  it("phone from the newest order that has one, area/address/link from the newest delivery", () => {
    const details = detailsFromPastOrders([
      { createdAt: ts(1), orderType: "delivery", customerPhone: "0501111111", deliveryZoneId: "z1", deliveryAddress: "ישן 1" },
      { createdAt: ts(3), orderType: "pickup", customerPhone: "052-222-2222" },
      { createdAt: ts(2), orderType: "delivery", customerPhone: "0503333333", deliveryZoneId: "z2", deliveryAddress: "חדש 2", deliveryLocationUrl: "https://waze.com/ul?ll=1,2" },
      { createdAt: ts(4), orderType: "dine_in", customerPhone: "" },
    ]);
    expect(details).toEqual({ phone: "0522222222", zoneId: "z2", address: "חדש 2", locationUrl: "https://waze.com/ul?ll=1,2" });
  });

  it("no orders → nothing; a bad link is dropped", () => {
    expect(detailsFromPastOrders([])).toEqual({});
    expect(detailsFromPastOrders([{ createdAt: "2026-11-01", orderType: "delivery", deliveryAddress: "א 1", deliveryLocationUrl: "https://evil.example" }])).toEqual({
      address: "א 1",
    });
  });

  it("only when nothing is kept on the member; the read is one limited query, nothing written", () => {
    expect(hasSavedCheckoutDetails({})).toBe(false);
    expect(hasSavedCheckoutDetails({ checkoutDetails: { updatedAt: "x" } })).toBe(false);
    expect(hasSavedCheckoutDetails({ checkoutDetails: { phone: "0501234567" } })).toBe(true);
    const lib = read("src/lib/loyalty/admin/checkout-details.ts");
    const fn = lib.slice(lib.indexOf("export async function readPastOrderDetails"), lib.indexOf("export function hasSavedCheckoutDetails"));
    expect(fn).toContain('.where("loyalty.memberId", "==", memberId).limit(PAST_ORDERS_LIMIT)');
    expect(fn).not.toMatch(/orderBy|\.set\(|\.update\(|\.add\(/);
    expect(PAST_ORDERS_LIMIT).toBeLessThanOrEqual(30);
    const route = read("src/app/api/checkout/details/route.ts");
    expect(route).toMatch(/hasSavedCheckoutDetails\(member\)\s*\?\s*member\.checkoutDetails\s*:\s*await readPastOrderDetails/);
  });

  it("the checkout gets the name, the phone and the last delivery (not only the name)", () => {
    const past = detailsFromPastOrders([{ createdAt: ts(1), orderType: "delivery", customerPhone: "0501234567", deliveryZoneId: "z1", deliveryAddress: "הרצל 5" }]);
    expect(memberCheckoutDetails({ displayName: "דנה", checkoutDetails: past })).toEqual({
      name: "דנה",
      phone: "0501234567",
      zoneId: "z1",
      address: "הרצל 5",
    });
  });
});

describe("My account → Order details (server check)", () => {
  const zones = ["z1", "z2"];
  it("saves a clean phone (also as the profile phone), area, address and link", () => {
    const edit = memberDetailsEdit({ phone: "050-123-4567", zoneId: "z2", address: " הרצל 5 ", locationUrl: "https://waze.com/ul?ll=1,2" }, zones, new Date("2026-12-01T10:00:00Z"));
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    expect(edit.update).toMatchObject({
      "checkoutDetails.phone": "0501234567",
      phone: "0501234567",
      "checkoutDetails.zoneId": "z2",
      "checkoutDetails.address": "הרצל 5",
      "checkoutDetails.locationUrl": "https://waze.com/ul?ll=1,2",
      "checkoutDetails.updatedAt": "2026-12-01T10:00:00.000Z",
    });
  });

  it("an empty field is removed (the phone from the profile too, so no old phone comes back)", () => {
    const edit = memberDetailsEdit({ phone: "", zoneId: "", address: "", locationUrl: "" }, zones);
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    for (const key of ["checkoutDetails.phone", "phone", "checkoutDetails.zoneId", "checkoutDetails.address", "checkoutDetails.locationUrl"]) {
      expect(isDelete(edit.update[key])).toBe(true);
    }
  });

  it("refuses a bad phone, an unknown area, a long address and a non-Waze/Maps link", () => {
    expect(memberDetailsEdit({ phone: "12" }, zones)).toEqual({ ok: false, reason: "phone_invalid" });
    expect(memberDetailsEdit({ zoneId: "gone" }, zones)).toEqual({ ok: false, reason: "zone_unknown" });
    expect(memberDetailsEdit({ address: "x".repeat(301) }, zones)).toEqual({ ok: false, reason: "address_too_long" });
    expect(memberDetailsEdit({ locationUrl: "https://evil.example/x" }, zones)).toEqual({ ok: false, reason: "link_invalid" });
    expect(memberDetailsEdit(null, zones).ok).toBe(true);
  });

  it("the route finds the member by the signed club cookie only, limits saves, checks today's areas", () => {
    const route = read("src/app/api/club/me/checkout-details/route.ts");
    expect(route).toContain("export async function PUT");
    expect(route).toContain("readSessionMember(db, cookie)");
    expect(route).toContain("CLUB_COOKIE_NAME");
    expect(route).toContain("isClubMember(member.status)");
    expect(route).toContain("consumeRateLimit");
    expect(route).toContain("fulfillment.delivery.zones");
    expect(route).toContain(".doc(member.id)");
    expect(route).not.toMatch(/body\.(id|memberId|email)|body\?\.(id|memberId|email)/);
    expect(route).toContain("no-store");
  });
});

describe("My account card", () => {
  type FetchCall = [string, RequestInit | undefined];
  let calls: FetchCall[] = [];
  function stubFetch(details: unknown, member = true, saveAnswer: unknown = { ok: true, details: {} }) {
    calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push([url, init]);
        const body = url === "/api/checkout/details" ? { ok: true, member, details } : saveAnswer;
        return { ok: true, json: async () => body } as Response;
      })
    );
  }
  beforeEach(() => {
    calls = [];
  });

  it("not a club member here: nothing is shown", async () => {
    stubFetch({}, false);
    const { container } = render(<MemberOrderDetails />);
    await act(async () => undefined);
    expect(container.innerHTML).toBe("");
  });

  it("shows the saved phone, area, address and link; saves through the server", async () => {
    stubFetch(
      { name: "דנה", phone: "0501234567", zoneId: "z1", address: "הרצל 5", locationUrl: "https://waze.com/ul?ll=1,2" },
      true,
      { ok: true, details: { phone: "0529999999", zoneId: "z1", address: "הרצל 5", locationUrl: "https://waze.com/ul?ll=1,2" } }
    );
    const { container } = render(<MemberOrderDetails />);
    await screen.findByText(UI_TRANSLATIONS_SEED.he["account.details.title"]);
    const phone = container.querySelector<HTMLInputElement>("[data-details-phone]")!;
    expect(phone.value).toBe("0501234567");
    expect(phone.getAttribute("dir")).toBe("ltr");
    expect(container.querySelector<HTMLSelectElement>("[data-details-zone]")!.value).toBe("z1");
    expect(container.querySelector<HTMLInputElement>("[data-details-address]")!.value).toBe("הרצל 5");
    expect(container.querySelector<HTMLInputElement>("[data-details-link]")!.value).toBe("https://waze.com/ul?ll=1,2");
    expect(container.querySelector("[data-my-location]")).not.toBeNull();

    const save = container.querySelector<HTMLButtonElement>("[data-details-save]")!;
    expect(save.disabled).toBe(true); // nothing changed yet
    fireEvent.change(phone, { target: { value: "052-999-9999x" } });
    expect(phone.value).toBe("0529999999"); // digits only, at most 10
    fireEvent.click(save);
    await screen.findByText(UI_TRANSLATIONS_SEED.he["account.details.saved"]);
    const put = calls.find(([url]) => url === "/api/club/me/checkout-details")!;
    expect(put[1]?.method).toBe("PUT");
    expect(JSON.parse(String(put[1]?.body))).toEqual({ phone: "0529999999", zoneId: "z1", address: "הרצל 5", locationUrl: "https://waze.com/ul?ll=1,2" });
  });

  it("a bad link is caught before sending; an area no longer in the settings shows empty", async () => {
    stubFetch({ zoneId: "gone" });
    const { container } = render(<MemberOrderDetails />);
    await screen.findByText(UI_TRANSLATIONS_SEED.he["account.details.title"]);
    expect(container.querySelector<HTMLSelectElement>("[data-details-zone]")!.value).toBe("");
    fireEvent.change(container.querySelector("[data-details-link]")!, { target: { value: "https://evil.example" } });
    fireEvent.click(container.querySelector("[data-details-save]")!);
    await screen.findByText(UI_TRANSLATIONS_SEED.he["checkout.locationLinkInvalid"]);
    expect(calls.some(([url]) => url === "/api/club/me/checkout-details")).toBe(false);
  });

  it("Arabic and English: the card's texts in the page language", async () => {
    for (const l of ["ar", "en"] as const) {
      locale = l;
      stubFetch({});
      render(<MemberOrderDetails />);
      await screen.findByText(UI_TRANSLATIONS_SEED[l]["account.details.title"]);
      expect(screen.getByRole("button", { name: UI_TRANSLATIONS_SEED[l]["checkout.myLocation"] })).toBeTruthy();
      cleanup();
    }
  });

  it("on My account and on the club card page", () => {
    expect(read("src/features/account/account-screen.tsx")).toContain("<MemberOrderDetails />");
    expect(read("src/app/club/me/page.tsx")).toContain("<MemberOrderDetails />");
  });
});

describe("club sign-up: optional phone", () => {
  it("digits only, at most 10", () => {
    expect(cleanPhoneInput("050-123 45678")).toBe("0501234567");
    expect(cleanPhoneInput("abc")).toBe("");
  });

  it("carried to the code page in this tab only, never in the address", () => {
    rememberJoinPhone("0501234567");
    expect(readJoinPhone()).toBe("0501234567");
    forgetJoinPhone();
    expect(readJoinPhone()).toBe("");
    rememberJoinPhone("0501234567");
    rememberJoinPhone("");
    expect(readJoinPhone()).toBe("");
    const join = read("src/app/club/page.tsx");
    expect(join).not.toMatch(/target\.set\("phone"/);
    expect(join).toContain("data-club-phone");
    expect(join).toContain("maxLength={10}");
    expect(join).toContain("!phoneInvalid");
    const verify = read("src/app/club/verify/page.tsx");
    expect(verify).toContain("phone: name ? readJoinPhone() || undefined : undefined");
    expect(verify).toContain("forgetJoinPhone()");
  });

  it("the server refuses a bad phone before the one-time code is used, and keeps a clean one", () => {
    const route = read("src/app/api/club/enroll/verify/route.ts");
    const check = route.indexOf('reason: "phone_invalid"');
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(route.indexOf("verifyEnrollmentCode("));
    expect(route).toContain("const phone = normalizeIsraeliPhone(body?.phone) ?? undefined;");
  });

  it("the sign-up phone fills the checkout until a newer order or an edit", () => {
    expect(memberCheckoutDetails({ displayName: "דנה", phone: "0501234567" })).toEqual({ name: "דנה", phone: "0501234567" });
  });
});

describe("texts in three languages", () => {
  const customer = [
    "checkout.myLocation",
    "checkout.myLocationFinding",
    "checkout.myLocationDone",
    "checkout.myLocationDenied",
    "checkout.myLocationUnavailable",
    "account.details.title",
    "account.details.hint",
    "account.details.noZone",
    "account.details.save",
    "account.details.saved",
    "account.details.zoneUnknown",
    "account.details.error",
  ];
  const club = ["club2.form.phone", "club2.form.phoneHint", "club2.verify.err.phone_invalid"];
  it.each(["he", "ar", "en"] as const)("%s", (l) => {
    for (const key of customer) expect(UI_TRANSLATIONS_SEED[l][key], key).toBeTruthy();
    for (const key of club) expect(ADMIN_TRANSLATIONS[l][key], key).toBeTruthy();
    expect(UI_TRANSLATIONS_SEED[l]["account.details.title"]).not.toBe(l === "en" ? "" : UI_TRANSLATIONS_SEED.en["account.details.title"]);
  });
});
