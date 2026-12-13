// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { createFakeFirestore } from "./helpers/fake-firestore";

const fake = createFakeFirestore();
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => fake.db }));

const devices = await import("@/lib/staff/admin/devices");
const store = await import("@/lib/staff/admin/store");
const { signStaffSession, readStaffSession, STAFF_COOKIE_NAME, STAFF_SESSION_TTL_SECONDS } = await import("@/lib/staff/session");
const { DEVICE_COOKIE_NAME, DEVICE_SESSION_TTL_SECONDS, readDeviceSession } = await import("@/lib/staff/device");
const { shouldRenewSignIn, STAFF_RENEW_AFTER_MS, STAFF_STAY_SIGNED_IN_DAYS } = await import("@/lib/staff/renewal");
const owner = await import("@/lib/staff/device-owner");
const { chooseStaffScreen } = await import("@/lib/staff/screen-choice");
const { joinKeyFromScan } = await import("@/lib/staff/join-link");
const { parseStaffAdminRequest } = await import("@/lib/staff/admin-input");
const meRoute = await import("@/app/api/staff/me/route");
const ownerRoute = await import("@/app/api/staff/device/owner/route");

const db = fake.db as unknown as Parameters<typeof devices.joinWaiterDevice>[0];
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date("2026-12-13T08:00:00Z");

function request(path: string, cookies: Record<string, string>, init?: { method?: string; body?: unknown }) {
  return new NextRequest(`http://localhost${path}`, {
    method: init?.method ?? "GET",
    headers: {
      cookie: Object.entries(cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join("; "),
      ...(init?.body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

async function joinedDevice(now = T0) {
  const { key } = await devices.getOrCreateWaiterJoinKey(db, { actor: "admin", now });
  const joined = await devices.joinWaiterDevice(db, { key, now });
  if (!joined.ok) throw new Error("join failed");
  return joined;
}

beforeEach(() => {
  fake.reset();
  vi.useRealTimers();
});

describe("90 days with no use, renewed on each day of use", () => {
  it("couriers and devices: 90 days", () => {
    expect(STAFF_STAY_SIGNED_IN_DAYS).toBe(90);
    expect(STAFF_SESSION_TTL_SECONDS).toBe(90 * 24 * 60 * 60);
    expect(DEVICE_SESSION_TTL_SECONDS).toBe(90 * 24 * 60 * 60);
  });

  it("renews only a sign-in more than a day old (not on every 10-second check), never an ended one", () => {
    const ttl = STAFF_SESSION_TTL_SECONDS;
    const now = T0.getTime();
    const fresh = now + ttl * 1000; // just signed in
    expect(shouldRenewSignIn(fresh, ttl, now)).toBe(false);
    expect(shouldRenewSignIn(fresh, ttl, now + STAFF_RENEW_AFTER_MS - 1000)).toBe(false);
    expect(shouldRenewSignIn(fresh, ttl, now + STAFF_RENEW_AFTER_MS + 1000)).toBe(true);
    expect(shouldRenewSignIn(fresh, ttl, now + 89 * DAY)).toBe(true);
    expect(shouldRenewSignIn(fresh, ttl, fresh + 1)).toBe(false);
    expect(shouldRenewSignIn(Number.NaN, ttl, now)).toBe(false);
  });

  it("the cookies carry their end date (to know when to renew)", () => {
    const courier = signStaffSession({ staffId: "Courier0001", sessionVersion: 2, now: T0.getTime() });
    expect(readStaffSession(courier.value, T0.getTime())?.expiresAt).toBe(T0.getTime() + 90 * DAY);
  });
});

describe("/api/staff/me renews the sign-in", () => {
  it("device used on day 30: new cookie and end date = day 30 + 90 days; same day again: nothing new", async () => {
    const joined = await joinedDevice();
    const day30 = new Date(T0.getTime() + 30 * DAY);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(day30);
    const res = await meRoute.GET(request("/api/staff/me", { [DEVICE_COOKIE_NAME]: joined.cookie.value }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, device: { name: "מכשיר צוות 1", ownerName: null, ownerSet: false } });
    const renewed = res.cookies.get(DEVICE_COOKIE_NAME)!;
    expect(renewed.value).not.toBe(joined.cookie.value);
    expect(renewed.maxAge).toBe(DEVICE_SESSION_TTL_SECONDS);
    expect(readDeviceSession(renewed.value, day30.getTime())?.expiresAt).toBe(day30.getTime() + 90 * DAY);
    const stored = fake.get("staffDevices", joined.device.id)!;
    expect(stored.expiresAt).toBe(new Date(day30.getTime() + 90 * DAY).toISOString());

    // An hour later with the new cookie: still signed in, no new cookie, no new end date.
    vi.setSystemTime(new Date(day30.getTime() + 3600 * 1000));
    const again = await meRoute.GET(request("/api/staff/me", { [DEVICE_COOKIE_NAME]: renewed.value }));
    expect(again.status).toBe(200);
    expect(again.cookies.get(DEVICE_COOKIE_NAME)).toBeUndefined();
    expect(fake.get("staffDevices", joined.device.id)!.expiresAt).toBe(stored.expiresAt);
  });

  it("a device not used for 90 days is signed out (and its cookie cleared)", async () => {
    const joined = await joinedDevice();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(T0.getTime() + 90 * DAY + 1000));
    const res = await meRoute.GET(request("/api/staff/me", { [DEVICE_COOKIE_NAME]: joined.cookie.value }));
    expect(res.status).toBe(401);
    expect(res.cookies.get(DEVICE_COOKIE_NAME)?.value).toBe("");
  });

  it("courier: the code once; used on day 50 → 90 days from day 50; a new code or disabling still ends it", async () => {
    const created = await store.createStaff(db, { name: "Sami", phone: "0501234567", role: "courier", pin: "4827", actor: "admin" });
    if (!created.ok) throw new Error("create failed");
    const cookie = signStaffSession({ staffId: created.member.id, sessionVersion: 1, now: T0.getTime() });
    const day50 = new Date(T0.getTime() + 50 * DAY);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(day50);
    const res = await meRoute.GET(request("/api/staff/me", { [STAFF_COOKIE_NAME]: cookie.value }));
    expect(await res.json()).toMatchObject({ ok: true, member: { name: "Sami", role: "courier" } });
    const renewed = res.cookies.get(STAFF_COOKIE_NAME)!;
    expect(readStaffSession(renewed.value, day50.getTime())).toMatchObject({ staffId: created.member.id, sessionVersion: 1, expiresAt: day50.getTime() + 90 * DAY });

    // "Disconnect from all devices": the old and the renewed cookie both end; the code still works.
    await store.signOutStaffEverywhere(db, { id: created.member.id, actor: "admin" });
    for (const value of [cookie.value, renewed.value]) {
      const after = await meRoute.GET(request("/api/staff/me", { [STAFF_COOKIE_NAME]: value }));
      expect(after.status).toBe(401);
    }
    expect(fake.get("staffMembers", created.member.id)!.pinHash).toBeTruthy();
  });

  it("both a courier and a device on one phone: both answered", async () => {
    const joined = await joinedDevice();
    const created = await store.createStaff(db, { name: "Sami", phone: "0501234567", role: "courier", pin: "4827", actor: "admin" });
    if (!created.ok) throw new Error("create failed");
    const cookie = signStaffSession({ staffId: created.member.id, sessionVersion: 1, now: Date.now() });
    const res = await meRoute.GET(request("/api/staff/me", { [STAFF_COOKIE_NAME]: cookie.value, [DEVICE_COOKIE_NAME]: joined.cookie.value }));
    expect(await res.json()).toMatchObject({ member: { name: "Sami" }, device: { name: "מכשיר צוות 1" } });
  });

  it("the staff screens keep asking while open (6 h) and when seen again", () => {
    const hook = read("src/features/staff/use-staff-keep-alive.ts");
    expect(hook).toContain('fetch("/api/staff/me", { cache: "no-store" })');
    expect(hook).toContain("window.setInterval(() => void check(), STAFF_KEEP_ALIVE_MS)");
    expect(hook).toContain('document.addEventListener("visibilitychange", onVisible)');
    expect(read("src/features/staff/staff-screen.tsx")).toContain("<KeepSignedIn onSignedOut={signedOut} />");
  });
});

describe("whose phone is this?", () => {
  it("names: cleaned, compared without case / spaces, \"<name> 2\" for a second phone", () => {
    expect(owner.cleanOwnerName("  Samah   K ")).toBe("Samah K");
    expect(owner.cleanOwnerName("")).toBeNull();
    expect(owner.cleanOwnerName("x".repeat(41))).toBeNull();
    expect(owner.cleanOwnerName(5)).toBeNull();
    expect(owner.sameOwner("samah", " Samah ")).toBe(true);
    expect(owner.sameOwner("סמאח", null)).toBe(false);
    expect(owner.deviceNameForOwner("סמאח", ["מכשיר צוות 1"])).toBe("סמאח");
    expect(owner.deviceNameForOwner("סמאח", ["סמאח"])).toBe("סמאח 2");
    expect(owner.deviceNameForOwner("סמאח", ["סמאח", "סמאח 2"])).toBe("סמאח 3");
    expect(owner.distinctOwners(["b", null, "a", "A ", undefined])).toEqual(["a", "b"]);
  });

  it("a joined device asks once; a name → the device takes it; shared → back to 'מכשיר צוות N'", async () => {
    const one = await joinedDevice();
    const two = await joinedDevice();
    expect(one.device.ownerSet).toBe(false);
    const named = await devices.setDeviceOwner(db, { deviceId: one.device.id, ownerName: "סמאח", now: T0 });
    expect(named).toMatchObject({ ok: true, device: { name: "סמאח", ownerName: "סמאח", ownerSet: true } });
    // The same worker's second phone.
    expect(await devices.setDeviceOwner(db, { deviceId: two.device.id, ownerName: "סמאח " })).toMatchObject({ ok: true, device: { name: "סמאח 2" } });
    expect(await devices.listDeviceOwners(db)).toEqual(["סמאח"]);
    // Shared cafe device: a staff-device name again, answered (not asked again).
    const shared = await devices.setDeviceOwner(db, { deviceId: two.device.id, ownerName: null });
    expect(shared).toMatchObject({ ok: true, device: { ownerName: null, ownerSet: true } });
    if (shared.ok) expect(shared.device.name).toMatch(/^מכשיר צוות \d$/);
  });

  it("route: only a joined device; a bad name is refused", async () => {
    const joined = await joinedDevice();
    expect((await ownerRoute.GET(request("/api/staff/device/owner", {}))).status).toBe(401);
    const bad = await ownerRoute.POST(request("/api/staff/device/owner", { [DEVICE_COOKIE_NAME]: joined.cookie.value }, { method: "POST", body: { ownerName: "  " } }));
    expect(bad.status).toBe(400);
    const ok = await ownerRoute.POST(request("/api/staff/device/owner", { [DEVICE_COOKIE_NAME]: joined.cookie.value }, { method: "POST", body: { ownerName: "Rana" } }));
    expect(await ok.json()).toMatchObject({ ok: true, device: { name: "Rana", ownerSet: true } });
    const list = await ownerRoute.GET(request("/api/staff/device/owner", { [DEVICE_COOKIE_NAME]: joined.cookie.value }));
    expect(await list.json()).toMatchObject({ ok: true, owners: ["Rana"], current: { ownerName: "Rana" } });
    const shared = await ownerRoute.POST(request("/api/staff/device/owner", { [DEVICE_COOKIE_NAME]: joined.cookie.value }, { method: "POST", body: { ownerName: null } }));
    expect(await shared.json()).toMatchObject({ ok: true, device: { ownerName: null, ownerSet: true } });
  });

  it("disconnect from all devices by name: that worker's phones only", async () => {
    const a = await joinedDevice();
    const b = await joinedDevice();
    const c = await joinedDevice();
    await devices.setDeviceOwner(db, { deviceId: a.device.id, ownerName: "Rana" });
    await devices.setDeviceOwner(db, { deviceId: b.device.id, ownerName: "rana" });
    await devices.setDeviceOwner(db, { deviceId: c.device.id, ownerName: "Samah" });
    expect(await devices.revokeOwnerDevices(db, "RANA")).toBe(2);
    expect(await devices.readStaffDevice(db, a.cookie.value)).toBeNull();
    expect(await devices.readStaffDevice(db, b.cookie.value)).toBeNull();
    expect((await devices.readStaffDevice(db, c.cookie.value))?.name).toBe("Samah");
  });
});

describe("admin requests", () => {
  it("sign-out-everywhere and revoke-owner-devices are checked", () => {
    expect(parseStaffAdminRequest({ action: "sign-out-everywhere", id: "Courier0001" })).toEqual({ ok: true, request: { action: "sign-out-everywhere", id: "Courier0001" } });
    expect(parseStaffAdminRequest({ action: "sign-out-everywhere", id: "x" })).toEqual({ ok: false, error: "ID" });
    expect(parseStaffAdminRequest({ action: "revoke-owner-devices", ownerName: " Rana " })).toEqual({ ok: true, request: { action: "revoke-owner-devices", ownerName: "Rana" } });
    expect(parseStaffAdminRequest({ action: "revoke-owner-devices", ownerName: "" })).toEqual({ ok: false, error: "NAME" });
    const route = read("src/app/api/admin/staff/route.ts");
    expect(route).toContain('req.action === "sign-out-everywhere"');
    expect(route).toContain('req.action === "revoke-owner-devices"');
    // Admin only, as the rest of the staff page.
    expect(route).toContain("requireAdminOnly(request)");
  });
});

describe("the staff screen: which screen, and scanning the QR inside the app", () => {
  it("/staff (where the installed app opens) shows whoever is signed in on this device", () => {
    expect(chooseStaffScreen({ forParam: null, memberRole: null, hasDevice: true })).toBe("device");
    expect(chooseStaffScreen({ forParam: null, memberRole: "courier", hasDevice: true })).toBe("courier");
    expect(chooseStaffScreen({ forParam: null, memberRole: null, hasDevice: false })).toBe("pin");
    expect(chooseStaffScreen({ forParam: "waiter", memberRole: "courier", hasDevice: false })).toBe("scan");
    expect(chooseStaffScreen({ forParam: "waiter", memberRole: null, hasDevice: true })).toBe("device");
    expect(chooseStaffScreen({ forParam: "courier", memberRole: null, hasDevice: true })).toBe("pin");
    expect(chooseStaffScreen({ forParam: "courier", memberRole: "courier", hasDevice: false })).toBe("courier");
  });

  it("reads only the staff join link from a scanned code", () => {
    const key = "A".repeat(16) + "b_-9".repeat(4);
    expect(joinKeyFromScan(`https://mishkatcafe.dev/staff/join?k=${key}`)).toBe(key);
    expect(joinKeyFromScan(`  https://preview.vercel.app/staff/join/?k=${key} `)).toBe(key);
    for (const other of [
      "https://mishkatcafe.dev/t/inside-4",
      "https://mishkatcafe.dev/catalog",
      `https://mishkatcafe.dev/staff/join?k=short`,
      `javascript:alert(1)//staff/join?k=${key}`,
      "MKH-CLUB-12345",
      "",
    ]) {
      expect(joinKeyFromScan(other), other).toBeNull();
    }
  });
});
