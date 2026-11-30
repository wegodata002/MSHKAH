import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AdminPageHeader } from "@/features/admin/components/admin-page-header";
import { DRAG_HANDLE_CLASS } from "@/components/admin/sortable-list";
import { displayIls, formatIls } from "@/lib/costing/money";
import { displayPrice } from "@/lib/utils";
import { ADMIN_TRANSLATIONS } from "@/data/admin-translations";

/**
 * fix/admin-polish-look: admin dark mode readable on every page, ✕ in the reading-end corner,
 * one scrollbar style, a wide drag handle, one full-screen icon, start/end alignment, the products
 * title above its filters, prices in the site's format ("3219.50 ₪").
 */

const ROOT = process.cwd();
const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

const ADMIN_FILES = ["src/features/admin", "src/app/admin", "src/components/admin"].flatMap((dir) => walk(resolve(ROOT, dir)));
const rel = (path: string) => path.slice(ROOT.length + 1).replace(/\\/g, "/");

afterEach(cleanup);

describe("dark mode: no double flip, no fixed white surfaces", () => {
  it("no dark:text-warm-white in the admin (warm-white already turns dark in .dark → dark text on dark)", () => {
    const hits = ADMIN_FILES.filter((f) => /dark:(?:hover:|group-hover:|focus:)?text-warm-white/.test(read(f))).map(rel);
    expect(hits).toEqual([]);
  });

  it("opaque bg-white stays only where white is the content (QR, menu page, documents, switch knob)", () => {
    const allowed = new Set([
      "src/features/admin/menu-builder/page-preview.tsx",
      "src/features/admin/waiter-qr-card.tsx",
      "src/features/admin/table-qr-section.tsx",
      "src/features/admin/offers-hub/toggle-switch.tsx",
      "src/features/admin/inventory/invoice-archive-panel.tsx",
      "src/features/admin/inventory/invoice-pdf-viewer.tsx",
      "src/features/admin/inventory/invoice-source-preview.tsx",
    ]);
    const hits = ADMIN_FILES.filter((f) => /(?<![\w/:-])bg-white(?![\w/-])/.test(read(f))).map(rel).filter((f) => !allowed.has(f));
    expect(hits).toEqual([]);
    // In the document files white is only behind the <iframe>.
    for (const f of ["src/features/admin/inventory/invoice-archive-panel.tsx", "src/features/admin/inventory/invoice-pdf-viewer.tsx", "src/features/admin/inventory/invoice-source-preview.tsx"]) {
      const lines = read(f).split(/\r?\n/).filter((line) => /(?<![\w/:-])bg-white(?![\w/-])/.test(line));
      expect(lines.every((line) => line.includes("<iframe"))).toBe(true);
    }
  });

  it("the window panels have no inline white; they use the theme surface", () => {
    for (const f of ["src/features/admin/components/admin-modal.tsx", "src/features/admin/components/admin-dialog.tsx"]) {
      const src = read(f);
      expect(src).not.toMatch(/#FFFFFF/i);
      expect(src).toContain("bg-warm-white");
    }
  });

  it("dark surfaces under fixed white text use espresso (never a flipping coffee / dark-brown)", () => {
    const hits = ADMIN_FILES.flatMap((f) =>
      read(f)
        .split(/\r?\n/)
        .filter((line) => /bg-(?:coffee|dark-brown)(?:\/\d+)?\b[^"]*\btext-(?:white|ivory)\b/.test(line) && !/dark:bg-/.test(line))
        .map((line) => `${rel(f)}: ${line.trim().slice(0, 80)}`)
    );
    expect(hits).toEqual([]);
  });

  it("the admin table rules in the global CSS follow the theme", () => {
    const css = read("src/app/globals.css");
    const head = css.slice(css.indexOf("[data-admin] main table thead th"));
    expect(head.slice(0, 400)).toContain("color: var(--color-dark-brown)");
    expect(css).not.toMatch(/thead th \{[^}]*color: #3d2b24/);
    expect(css).toMatch(/tr:nth-child\(even\) \{\s*background: color-mix\(in srgb, var\(--color-beige\)/);
  });

  it("semantic colours (red / amber / emerald …) are mapped once for the admin dark theme, with valid selectors", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("html.dark:has([data-admin]) .text-red-700,");
    expect(css).toMatch(/\.text-red-700, [^{]*\{ color: var\(--color-red-300\); \}/);
    expect(css).toMatch(/html\.dark:has\(\[data-admin\]\) \.bg-amber-50,[^{]*\{ background-color: color-mix\(in srgb, var\(--color-amber-500\) 14%, transparent\); \}/);
    // Opacity variants must be escaped (.text-red-700\/60); an unescaped "/" drops the whole rule.
    expect(css).toContain(".text-red-700\\/60");
    const mappingLines = css.split(/\r?\n/).filter((line) => line.startsWith("html.dark:has([data-admin]) ."));
    expect(mappingLines.length).toBeGreaterThan(50);
    expect(mappingLines.filter((line) => /\.(?:text|bg|border)-[a-z]+-\d+\/\d/.test(line))).toEqual([]);
  });

  it("the printed-menu wizard is a light island in both themes", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/\.theme-light-island \{[^}]*--color-dark-brown: #3D2B24;[^}]*--color-warm-white: #FFFEFB|\.theme-light-island \{[^}]*--color-warm-white: #FFFEFB;[^}]*--color-dark-brown: #3D2B24;/);
    expect(read("src/features/admin/menu-builder/wizard/wizard-admin.tsx")).toContain("theme-light-island");
    // White on the peach buttons was 2:1; dark text instead.
    const wizard = walk(resolve(ROOT, "src/features/admin/menu-builder/wizard")).map(read).join("\n");
    expect(wizard).not.toMatch(/bg-\[#E8A87C\][^"]*text-white/);
  });

  it("the active side-menu item uses fixed colours (readable in both themes)", () => {
    const sidebar = read("src/features/admin/admin-sidebar.tsx");
    expect(sidebar).toContain('"bg-espresso text-ivory shadow-soft dark:bg-turquoise"');
  });
});

describe("✕ in the reading-end corner", () => {
  it("AdminModalHeader always uses end-4 (left in Hebrew / Arabic, right in English)", () => {
    const src = read("src/features/admin/components/admin-modal.tsx");
    expect(src).not.toMatch(/dir === "rtl" \? "start-4"/);
    expect(src).toContain('aria-label={t("common.close")}');
  });

  it("AdminDialog keeps the base dialog's end-4 (no physical left/right override)", () => {
    expect(read("src/features/admin/components/admin-dialog.tsx")).not.toContain("[&>button]:left-4");
    expect(read("src/components/ui/dialog.tsx")).toContain("absolute end-4 top-4");
  });

  it("every positioned ✕ in the admin is on the end side", () => {
    const hits = ADMIN_FILES.flatMap((f) => {
      const lines = read(f).split(/\r?\n/);
      return lines.flatMap((line, i) => {
        if (!line.includes("<X className")) return [];
        // The ✕'s own button: the nearest className above it (an icon at the field's start, like 🔍,
        // may sit just before it and is not the ✕).
        const own = lines.slice(Math.max(0, i - 8), i).reverse().find((l) => l.includes("className="));
        return own && /absolute[^"]*\b(?:start-|left-|right-)\d/.test(own) ? [`${rel(f)}:${i + 1}`] : [];
      });
    });
    expect(hits).toEqual([]);
  });

  it("the printed-menu preview: ✕ after the controls (end), dark surface fixed", () => {
    const src = read("src/features/admin/menu-builder/preview-modal.tsx");
    expect(src).toContain("bg-espresso/95");
    expect(src.indexOf("onClick={onClose}")).toBeGreaterThan(src.indexOf("تصدير PDF"));
  });
});

describe("one scrollbar style for the site and the admin", () => {
  it("globals.css styles it once: opaque, clearly visible in light and dark, changes on hover", () => {
    const css = read("src/app/globals.css");
    // Light: dark brown-grey on cream; dark: light grey on near-black (was 32% / 26% see-through).
    expect(css).toMatch(/:root \{\s*--scrollbar-thumb: #8c7b70;\s*--scrollbar-thumb-hover: #5a4038;/);
    expect(css).toMatch(/\.dark \{\s*--scrollbar-thumb: #b8aea6;\s*--scrollbar-thumb-hover: #e5ded8;/);
    // The standard properties only where ::-webkit-scrollbar doesn't exist (Firefox): in Chrome they
    // would switch the webkit rules off, and with them the hover colour and the 10px width.
    expect(css).toMatch(/@supports not selector\(::-webkit-scrollbar\) \{\s*\* \{\s*scrollbar-width: thin;\s*scrollbar-color: var\(--scrollbar-thumb\) var\(--scrollbar-track\);/);
    expect(css).toMatch(/::-webkit-scrollbar \{\s*width: 10px;\s*height: 10px;/);
    expect(css).toMatch(/::-webkit-scrollbar-thumb:hover,\s*::-webkit-scrollbar-thumb:active \{[^}]*background-color: var\(--scrollbar-thumb-hover\);/);
    // One global rule (".hide-scrollbar::-webkit-scrollbar" hides it on purpose and is not counted).
    expect(css.match(/^\s*::-webkit-scrollbar \{/gm)?.length).toBe(1);
  });

  it("no second scrollbar colour elsewhere", () => {
    expect(read("src/app/accessibility.css")).not.toMatch(/scrollbar-color/);
    expect(read("src/features/admin/assistant-manager/quick-action-dialog.tsx")).toContain("scrollbar-color:var(--scrollbar-thumb)_transparent");
  });
});

describe("drag handle ⠿", () => {
  it("wide grab area, clear icon colour, hand cursor", () => {
    for (const token of ["h-10", "w-10", "max-sm:h-11", "max-sm:w-11", "cursor-grab", "active:cursor-grabbing", "touch-none", "text-coffee/60"]) {
      expect(DRAG_HANDLE_CLASS.split(" ")).toContain(token);
    }
  });

  it("the shared sortable list and the printed-menu categories use it", () => {
    expect(read("src/components/admin/sortable-list.tsx")).toContain("className={DRAG_HANDLE_CLASS}");
    expect(read("src/features/admin/menu-builder/categories-panel.tsx")).toContain("DRAG_HANDLE_CLASS");
  });
});

describe("full screen: one icon", () => {
  it("one toggle (expand ↔ shrink) replaces “Enter full screen” + “Full screen”", () => {
    const src = read("src/features/admin/inventory/inventory-sheet.tsx");
    expect(src).toContain("data-inventory-fullscreen-toggle");
    expect(src).toMatch(/full \? <Minimize2[^:]*: <Maximize2/);
    expect(src).not.toContain('t("admin.inventory.view.full")');
    expect(src.match(/view\.setMode\(full \? "normal" : "full"\)/g)?.length).toBe(1);
  });

  it("its label has no glyph (the icon is the picture), in three languages", () => {
    for (const locale of ["he", "ar", "en"] as const) {
      expect(ADMIN_TRANSLATIONS[locale]["admin.inventory.view.enter"]).not.toContain("⛶");
      expect(ADMIN_TRANSLATIONS[locale]["admin.inventory.view.exit"]).toBeTruthy();
    }
  });
});

describe("alignment: start / end", () => {
  it("no physical left / right classes in the admin (except the language-aware member drawer)", () => {
    const hits = ADMIN_FILES.flatMap((f) =>
      read(f)
        .split(/\r?\n/)
        .flatMap((line, i) => (/\b(?:text-left|text-right|ml-\d+|mr-\d+|pl-\d+|pr-\d+|left-\d+|right-\d+)\b/.test(line) ? [`${rel(f)}:${i + 1}`] : []))
    ).filter((hit) => !hit.startsWith("src/features/admin/club-members.tsx"));
    expect(hits).toEqual([]);
  });

  it("the window's error message is translated (no Hebrew-only text)", () => {
    expect(read("src/features/admin/components/admin-modal.tsx")).not.toContain("לא הצלחנו לטעון את הטופס");
    for (const locale of ["he", "ar", "en"] as const) {
      expect(ADMIN_TRANSLATIONS[locale]["admin.modal.loadError"]).toBeTruthy();
      expect(ADMIN_TRANSLATIONS[locale]["admin.modal.retry"]).toBeTruthy();
    }
  });
});

describe("page header: the title stays above wrapped actions", () => {
  it("the title never shrinks; the actions wrap to their own line", () => {
    const { container } = render(<AdminPageHeader title="מוצרים" subtitle="ניהול תפריט ומחירים" actions={<button type="button">x</button>} />);
    const root = container.querySelector("[data-admin-page-header]")!;
    expect(root.className).toContain("sm:flex-wrap");
    expect(container.querySelector("[data-admin-page-title]")!.className).toContain("sm:shrink-0");
    const actions = container.querySelector("[data-admin-page-actions]")!;
    expect(actions.className).not.toContain("shrink-0");
    expect(actions.className).toContain("flex-wrap");
  });
});

describe("prices in the site's format", () => {
  it("displayIls: “3219.50 ₪”, kept in order in RTL; formatIls unchanged for emails / documents", () => {
    expect(displayIls(3219.5)).toBe("⁦3219.50 ₪⁩");
    expect(displayIls(0)).toBe("⁦0.00 ₪⁩");
    expect(displayIls(1.23456, 4)).toBe("⁦1.2346 ₪⁩");
    expect(displayIls(Number.NaN)).toBe("⁦0.00 ₪⁩");
    expect(formatIls(3219.5)).toBe("₪3219.50");
    expect(displayIls(3219.5).replace(/[⁦⁩]/g, "")).toBe(displayPrice(3219.5).replace(/[⁦⁩]/g, ""));
  });

  it("admin screens use displayPrice / displayIls (no formatPrice, formatIls or hand-built “₪12”)", () => {
    const hits = ADMIN_FILES.flatMap((f) =>
      read(f)
        .split(/\r?\n/)
        .flatMap((line, i) => (/\bformatPrice\(|\bformatIls\(|₪\{/.test(line) ? [`${rel(f)}:${i + 1}`] : []))
    );
    expect(hits).toEqual([]);
  });
});
