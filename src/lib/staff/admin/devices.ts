import type { Firestore } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/firebase/collections";
import {
  DEVICE_SESSION_TTL_SECONDS,
  readDeviceSession,
  signDeviceSession,
  toDeviceView,
  type StaffDeviceDoc,
  type StaffDeviceView,
} from "@/lib/staff/device";
import {
  joinKeyHash,
  joinKeyMatches,
  newJoinKey,
  nextWaiterDeviceName,
  WAITER_JOIN_KEY_DOC,
  type WaiterJoinKeyDoc,
} from "@/lib/staff/waiter-join";
import { cleanOwnerName, deviceNameForOwner, distinctOwners, sameOwner } from "@/lib/staff/device-owner";
import { shouldRenewSignIn } from "@/lib/staff/renewal";

/** Server-only (Admin SDK) waiter devices: the QR secret, joining, list, rename, disconnect. */

const LAST_SEEN_EVERY_MS = 5 * 60 * 1000;

function keyRef(db: Firestore) {
  return db.collection(COLLECTIONS.staffJoinKeys).doc(WAITER_JOIN_KEY_DOC);
}

/** The current waiters' QR secret; made the first time the admin opens it. */
export async function getOrCreateWaiterJoinKey(db: Firestore, input: { actor: string; now?: Date }): Promise<{ key: string; version: number; createdAt: string }> {
  const now = input.now ?? new Date();
  return db.runTransaction(async (tx) => {
    const existing = (await tx.get(keyRef(db))).data() as WaiterJoinKeyDoc | undefined;
    if (existing?.key) return { key: existing.key, version: existing.version, createdAt: existing.createdAt };
    const key = newJoinKey();
    const doc: WaiterJoinKeyDoc = { key, keyHash: joinKeyHash(key), version: 1, createdAt: now.toISOString(), createdBy: input.actor };
    tx.set(keyRef(db), doc);
    return { key, version: 1, createdAt: doc.createdAt };
  });
}

/**
 * "Replace QR": a new secret (the printed one stops working) and every device that joined with a
 * QR is disconnected at once. Devices linked earlier with a 6-digit code are not touched.
 */
export async function rotateWaiterJoinKey(
  db: Firestore,
  input: { actor: string; now?: Date }
): Promise<{ key: string; version: number; createdAt: string; disconnected: number }> {
  const now = input.now ?? new Date();
  const next = await db.runTransaction(async (tx) => {
    const existing = (await tx.get(keyRef(db))).data() as WaiterJoinKeyDoc | undefined;
    const key = newJoinKey();
    const doc: WaiterJoinKeyDoc = {
      key,
      keyHash: joinKeyHash(key),
      version: (existing?.version ?? 0) + 1,
      createdAt: now.toISOString(),
      createdBy: input.actor,
    };
    tx.set(keyRef(db), doc);
    return doc;
  });
  const devices = await db.collection(COLLECTIONS.staffDevices).where("source", "==", "qr").get();
  const active = devices.docs.filter((d) => (d.data() as StaffDeviceDoc).active);
  for (let i = 0; i < active.length; i += 400) {
    const batch = db.batch();
    for (const d of active.slice(i, i + 400)) {
      const data = d.data() as StaffDeviceDoc;
      batch.update(d.ref, { active: false, sessionVersion: (data.sessionVersion ?? 1) + 1 });
    }
    await batch.commit();
  }
  return { key: next.key, version: next.version, createdAt: next.createdAt, disconnected: active.length };
}

export type JoinResult =
  | { ok: true; renewed: boolean; cookie: { value: string; maxAgeSeconds: number }; device: StaffDeviceView }
  | { ok: false; code: "INVALID_KEY" };

/**
 * A device scanned the waiters' QR. A device already joined with the current QR gets 90 more days
 * (same name); any other device is added as "מכשיר צוות N".
 */
export async function joinWaiterDevice(
  db: Firestore,
  input: { key: unknown; deviceCookie?: string | null; now?: Date }
): Promise<JoinResult> {
  const now = input.now ?? new Date();
  const session = readDeviceSession(input.deviceCookie, now.getTime());
  return db.runTransaction(async (tx) => {
    const keyDoc = (await tx.get(keyRef(db))).data() as WaiterJoinKeyDoc | undefined;
    if (!joinKeyMatches(input.key, keyDoc)) return { ok: false as const, code: "INVALID_KEY" as const };

    // Scanned again on a device that is still connected with this QR: renew it.
    if (session) {
      const ref = db.collection(COLLECTIONS.staffDevices).doc(session.deviceId);
      const doc = (await tx.get(ref)).data() as StaffDeviceDoc | undefined;
      if (
        doc &&
        doc.active &&
        doc.source === "qr" &&
        doc.joinVersion === keyDoc!.version &&
        doc.sessionVersion === session.sessionVersion &&
        Date.parse(doc.expiresAt) > now.getTime()
      ) {
        const cookie = signDeviceSession({ deviceId: ref.id, sessionVersion: doc.sessionVersion, now: now.getTime() });
        tx.update(ref, { expiresAt: cookie.expiresAt, lastSeenAt: now.toISOString() });
        return {
          ok: true as const,
          renewed: true,
          cookie: { value: cookie.value, maxAgeSeconds: cookie.maxAgeSeconds },
          device: toDeviceView(ref.id, { ...doc, expiresAt: cookie.expiresAt, lastSeenAt: now.toISOString() }),
        };
      }
    }

    const connected = await tx.get(db.collection(COLLECTIONS.staffDevices).where("active", "==", true));
    const name = nextWaiterDeviceName(connected.docs.map((d) => String((d.data() as StaffDeviceDoc).name ?? "")));
    const ref = db.collection(COLLECTIONS.staffDevices).doc();
    const cookie = signDeviceSession({ deviceId: ref.id, sessionVersion: 1, now: now.getTime() });
    const doc: StaffDeviceDoc = {
      name,
      role: "waiter",
      active: true,
      sessionVersion: 1,
      createdAt: now.toISOString(),
      createdBy: "waiter-qr",
      expiresAt: cookie.expiresAt,
      lastSeenAt: now.toISOString(),
      source: "qr",
      joinVersion: keyDoc!.version,
    };
    tx.set(ref, doc);
    return { ok: true as const, renewed: false, cookie: { value: cookie.value, maxAgeSeconds: cookie.maxAgeSeconds }, device: toDeviceView(ref.id, doc) };
  });
}

export type StaffDeviceRead = StaffDeviceView & {
  /** With { renew: true }: a fresh cookie (90 days from now) when the current one is a day old. */
  renewal: { value: string; maxAgeSeconds: number } | null;
};

/**
 * The device behind the cookie: still connected (not disconnected, not expired). With
 * { renew: true } (only /api/staff/me, which sets the cookie it gets back) a sign-in made more than
 * a day ago is renewed to 90 days from now: a new cookie and the new end date on the device.
 */
export async function readStaffDevice(
  db: Firestore,
  cookieValue: string | null | undefined,
  now = new Date(),
  opts: { renew?: boolean } = {}
): Promise<StaffDeviceRead | null> {
  const session = readDeviceSession(cookieValue, now.getTime());
  if (!session) return null;
  const ref = db.collection(COLLECTIONS.staffDevices).doc(session.deviceId);
  const snap = await ref.get();
  const doc = snap.data() as StaffDeviceDoc | undefined;
  if (!doc || !doc.active || doc.sessionVersion !== session.sessionVersion || Date.parse(doc.expiresAt) <= now.getTime()) return null;
  const patch: Partial<StaffDeviceDoc> = {};
  let renewal: StaffDeviceRead["renewal"] = null;
  if (opts.renew && shouldRenewSignIn(session.expiresAt, DEVICE_SESSION_TTL_SECONDS, now.getTime())) {
    const cookie = signDeviceSession({ deviceId: ref.id, sessionVersion: doc.sessionVersion, now: now.getTime() });
    renewal = { value: cookie.value, maxAgeSeconds: cookie.maxAgeSeconds };
    patch.expiresAt = cookie.expiresAt;
    patch.lastSeenAt = now.toISOString();
  } else if (!doc.lastSeenAt || now.getTime() - Date.parse(doc.lastSeenAt) > LAST_SEEN_EVERY_MS) {
    // "Last seen" for the admin list, at most every 5 minutes.
    patch.lastSeenAt = now.toISOString();
  }
  if (Object.keys(patch).length > 0) {
    const saved = await ref.update(patch).then(
      () => true,
      () => false
    );
    // The end date could not be moved: keep the old cookie (it still matches the device).
    if (!saved) renewal = null;
  }
  return { ...toDeviceView(snap.id, renewal ? { ...doc, ...patch } : doc), renewal };
}

export type SetOwnerResult = { ok: true; device: StaffDeviceView } | { ok: false; code: "NOT_FOUND" | "NAME" };

/**
 * "Whose phone is this?": the worker's name (the device takes it, "<name> 2" when another connected
 * device has it), or null = a shared cafe device (keeps / gets back "מכשיר צוות N"). Asked once;
 * the device can change it later.
 */
export async function setDeviceOwner(
  db: Firestore,
  input: { deviceId: string; ownerName: string | null; now?: Date }
): Promise<SetOwnerResult> {
  const now = input.now ?? new Date();
  const ownerName = input.ownerName === null ? null : cleanOwnerName(input.ownerName);
  if (input.ownerName !== null && !ownerName) return { ok: false, code: "NAME" };
  const ref = db.collection(COLLECTIONS.staffDevices).doc(input.deviceId);
  return db.runTransaction(async (tx) => {
    const doc = (await tx.get(ref)).data() as StaffDeviceDoc | undefined;
    if (!doc || !doc.active) return { ok: false as const, code: "NOT_FOUND" as const };
    const connected = await tx.get(db.collection(COLLECTIONS.staffDevices).where("active", "==", true));
    const others = connected.docs.filter((d) => d.id !== ref.id).map((d) => String((d.data() as StaffDeviceDoc).name ?? ""));
    let name = doc.name;
    if (ownerName) {
      // Same worker as before: keep the name (it may be "<name> 2").
      if (!sameOwner(doc.ownerName, ownerName)) name = deviceNameForOwner(ownerName, others);
    } else if (doc.ownerName) {
      // Was a worker's phone, now shared: back to "מכשיר צוות N".
      name = nextWaiterDeviceName(others);
    }
    const patch: Partial<StaffDeviceDoc> = { ownerName, ownerSetAt: now.toISOString(), name };
    tx.update(ref, patch);
    return { ok: true as const, device: toDeviceView(ref.id, { ...doc, ...patch }) };
  });
}

/** Worker names already on connected devices (suggestions for "Whose phone is this?"). */
export async function listDeviceOwners(db: Firestore, now = new Date()): Promise<string[]> {
  return distinctOwners((await listDevices(db, now)).map((d) => d.ownerName));
}

/** "Disconnect from all devices" for a worker (by the name given on their phones). Answers how many. */
export async function revokeOwnerDevices(db: Firestore, ownerName: string): Promise<number> {
  const snap = await db.collection(COLLECTIONS.staffDevices).where("active", "==", true).get();
  const mine = snap.docs.filter((d) => sameOwner((d.data() as StaffDeviceDoc).ownerName, ownerName));
  for (let i = 0; i < mine.length; i += 400) {
    const batch = db.batch();
    for (const d of mine.slice(i, i + 400)) {
      const data = d.data() as StaffDeviceDoc;
      batch.update(d.ref, { active: false, sessionVersion: (data.sessionVersion ?? 1) + 1 });
    }
    await batch.commit();
  }
  return mine.length;
}

/** Connected devices (not disconnected, not past their end date), newest first. */
export async function listDevices(db: Firestore, now = new Date()): Promise<StaffDeviceView[]> {
  const snap = await db.collection(COLLECTIONS.staffDevices).where("active", "==", true).get();
  return snap.docs
    .map((d) => toDeviceView(d.id, d.data() as StaffDeviceDoc))
    .filter((d) => Date.parse(d.expiresAt) > now.getTime())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Rename a connected device (its actions from now on carry the new name). */
export async function renameDevice(db: Firestore, deviceId: string, name: string): Promise<boolean> {
  const ref = db.collection(COLLECTIONS.staffDevices).doc(deviceId);
  return db.runTransaction(async (tx) => {
    const doc = (await tx.get(ref)).data() as StaffDeviceDoc | undefined;
    if (!doc || !doc.active) return false;
    tx.update(ref, { name });
    return true;
  });
}

/** Disconnect: the device is signed out on its next request. */
export async function revokeDevice(db: Firestore, deviceId: string): Promise<boolean> {
  const ref = db.collection(COLLECTIONS.staffDevices).doc(deviceId);
  return db.runTransaction(async (tx) => {
    const doc = (await tx.get(ref)).data() as StaffDeviceDoc | undefined;
    if (!doc) return false;
    tx.update(ref, { active: false, sessionVersion: (doc.sessionVersion ?? 1) + 1 });
    return true;
  });
}
