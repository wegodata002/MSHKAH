import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { AdminLoginForm } from "@/features/auth/admin-login-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin/login",
}));
vi.mock("@/hooks/useAdminPath", () => ({ useAdminPath: () => (path: string) => path }));
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ login: vi.fn(), resetPassword: vi.fn(), user: null, loading: false }),
}));
vi.mock("@/hooks/useSettings", () => ({ useSettings: () => ({ settings: null }) }));
vi.mock("@/components/providers/locale-provider", () => ({ useT: () => (key: string, fallback?: string) => fallback ?? key }));
vi.mock("@/components/brand/store-image", () => ({ StoreImage: () => null }));
vi.mock("@/components/brand/logo", () => ({ Logo: () => null }));

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("admin login: the password field and its eye", () => {
  function renderForm() {
    document.body.innerHTML = "";
    render(createElement(AdminLoginForm));
    const input = document.querySelector("#password") as HTMLInputElement;
    const toggle = document.querySelector("[data-password-toggle]") as HTMLButtonElement;
    return { input, toggle };
  }

  it("keeps room for the eye on the end side (left in he/ar, right in en) and hides Edge's own eye", async () => {
    const { input } = renderForm();
    const classes = input.className.split(/\s+/);
    // Logical end padding follows the page direction; 44px leaves room for the 36px button.
    expect(classes).toContain("pe-11");
    expect(classes.some((c) => /^p[lr]-/.test(c))).toBe(false);
    expect(classes).toContain("[&::-ms-reveal]:hidden");
    expect(classes).toContain("[&::-ms-clear]:hidden");
  });

  it("the eye sits on the end side, inside that room, with a finger-sized tap area", async () => {
    const { toggle } = renderForm();
    const classes = toggle.className.split(/\s+/);
    expect(classes).toContain("end-1");
    expect(classes).toContain("h-9");
    expect(classes).toContain("w-9");
    // end-1 (4px) + h-9/w-9 (36px) = 40px, inside the field's 44px end padding (pe-11).
    expect(classes.some((c) => /^(left|right)-/.test(c))).toBe(false);
  });

  it("shows and hides the password", async () => {
    const { input, toggle } = renderForm();
    expect(input.type).toBe("password");
    fireEvent.click(toggle);
    expect(input.type).toBe("text");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(input.type).toBe("password");
  });

  it("the built CSS rule exists for the class (Tailwind arbitrary variant), not a no-op", () => {
    // The class must be a valid Tailwind v4 arbitrary variant: `[&::-ms-reveal]:hidden`.
    expect(read("src/features/auth/admin-login-form.tsx")).toContain('className="pe-11 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"');
  });

  it("the only other password field (new user in Admin → Users) has no eye of ours, so Edge's own eye stays there", () => {
    const users = read("src/features/admin/users-admin.tsx");
    expect(users).toContain('type="password"');
    expect(users).not.toContain("::-ms-reveal");
  });
});
