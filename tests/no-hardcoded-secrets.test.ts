// @vitest-environment node
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Admin sign-in settings must come from .env only: no built-in email or password in any tracked code file.
const codeFiles = execSync("git ls-files", { encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.(m?ts|tsx|m?js)$/.test(f) && !f.startsWith("node_modules/"));

const FALLBACK = /ADMIN_BOOTSTRAP_(EMAIL|PASSWORD)["')\]]*\s*\)?\s*(\?\?|\|\|)\s*["'`]/;

describe("no hard-coded admin sign-in", () => {
  it("no code file gives ADMIN_BOOTSTRAP_EMAIL / _PASSWORD a written-in fallback", () => {
    const offenders = codeFiles.filter((f) =>
      readFileSync(f, "utf8").split(/\r?\n/).some((line) => FALLBACK.test(line))
    );
    expect(offenders).toEqual([]);
  });

  it("the bootstrap script stops with a clear message when a setting is missing", () => {
    const text = readFileSync("scripts/bootstrap-admin-sdk.ts", "utf8");
    expect(text).toContain('requireEnv("ADMIN_BOOTSTRAP_EMAIL")');
    expect(text).toContain('requireEnv("ADMIN_BOOTSTRAP_PASSWORD")');
    expect(text).toContain("is not set. Put it in .env");
  });

  it("the script that opened the Firestore rules to everyone is gone", () => {
    expect(codeFiles).not.toContain("scripts/auto-bootstrap-admin.ts");
  });
});
