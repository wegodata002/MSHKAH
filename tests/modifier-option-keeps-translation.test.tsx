import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/providers/locale-provider", async () => {
  const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
  const t = (key: string, fallback?: string) => ADMIN_TRANSLATIONS.he[key] ?? fallback ?? key;
  return { useT: () => t, useLocale: () => ({ locale: "he", dir: "rtl" }) };
});
vi.mock("@/hooks/useModifiers", () => ({
  useModifierOptions: () => ({
    loading: false,
    options: [
      { id: "o1", groupId: "g1", name_he: "סויה", name_ar: "صويا", name_en: "Soy", priceDelta: 2, sortOrder: 1, active: true, archived: false },
      { id: "o2", groupId: "g1", name_he: "שקדים", name_ar: "שקדים", name_en: "שקדים", priceDelta: 0, sortOrder: 2, active: true, archived: false },
    ],
  }),
}));
const updateModifierOption = vi.fn(async () => ({ success: true, data: {} }));
vi.mock("@/services/modifierService", () => ({
  createModifierOption: vi.fn(),
  deleteModifierOption: vi.fn(),
  updateModifierOption: (...a: unknown[]) => updateModifierOption(...(a as [])),
}));

const { GroupOptionsManager } = await import("@/features/admin/modifier-groups/group-options-manager");
const { ADMIN_TRANSLATIONS } = await import("@/data/admin-translations");
const he = (key: string) => ADMIN_TRANSLATIONS.he[key]!;

const group = { id: "g1", name_he: "חלב", name_ar: "حليب", name_en: "Milk" } as never;

afterEach(() => {
  cleanup();
  updateModifierOption.mockClear();
});

describe("editing an add-on option", () => {
  it("keeps its Arabic and English (they used to be replaced by the Hebrew)", async () => {
    render(<GroupOptionsManager group={group} onToast={() => {}} />);
    fireEvent.click(screen.getAllByTitle(he("admin.action.edit"))[0]);
    expect(screen.getByDisplayValue("صويا")).toBeTruthy();
    expect(screen.getByDisplayValue("Soy")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: he("admin.action.save") }));
    await waitFor(() => expect(updateModifierOption).toHaveBeenCalled());
    expect(updateModifierOption).toHaveBeenCalledWith(
      "o1",
      expect.objectContaining({ nameHe: "סויה", nameAr: "صويا", nameEn: "Soy" })
    );
  });

  it("a copy of the Hebrew shows as empty (no translation yet) and has 🔄 buttons", () => {
    render(<GroupOptionsManager group={group} onToast={() => {}} />);
    fireEvent.click(screen.getAllByTitle(he("admin.action.edit"))[1]);
    expect(screen.getAllByTitle(he("admin.productForm.retranslate"))).toHaveLength(2);
    expect(screen.getAllByPlaceholderText(he("admin.modifiers.optionalPlaceholder"))).toHaveLength(2);
    expect(screen.queryAllByDisplayValue("שקדים")).toHaveLength(1); // only the Hebrew field
  });
});
