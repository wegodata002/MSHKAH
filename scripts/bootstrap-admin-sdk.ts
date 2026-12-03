import { config } from "dotenv";
config({ path: ".env" });

import { getAdminAuth, getAdminDb } from "../src/lib/firebase/admin";
import { COLLECTIONS } from "../src/lib/firebase/collections";
import { FieldValue } from "firebase-admin/firestore";

/** Stops the script with a clear message when a required setting is missing (no built-in fallback). */
function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`${name} is not set. Put it in .env (never in the code) and run again.`);
    process.exit(1);
  }
  return value;
}

const EMAIL = requireEnv("ADMIN_BOOTSTRAP_EMAIL");
const PASSWORD = requireEnv("ADMIN_BOOTSTRAP_PASSWORD");
const NAME = process.env.ADMIN_BOOTSTRAP_NAME ?? "MISHKAT Admin";

async function main() {
  const auth = getAdminAuth();
  const db = getAdminDb();

  let uid: string;
  try {
    const existing = await auth.getUserByEmail(EMAIL);
    uid = existing.uid;
    await auth.updateUser(uid, { password: PASSWORD, displayName: NAME, emailVerified: true });
    console.log("Updated existing auth user:", EMAIL);
  } catch {
    const created = await auth.createUser({
      email: EMAIL,
      password: PASSWORD,
      displayName: NAME,
      emailVerified: true,
    });
    uid = created.uid;
    console.log("Created auth user:", EMAIL);
  }

  await db.collection(COLLECTIONS.users).doc(uid).set(
    {
      email: EMAIL,
      displayName: NAME,
      role: "Admin",
      active: true,
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  console.log("Admin profile saved. UID:", uid);
  console.log("Login:", EMAIL, "/", PASSWORD);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
