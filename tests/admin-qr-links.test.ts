import { describe, expect, it } from "vitest";
import { getAdminQrLinks } from "@/lib/admin-qr-links";
import { createQrPngDataUrl } from "@/lib/admin-qr-image";

describe("admin QR links", () => {
  it("exposes the public links (menu, join the club) and the staff sign-in links from a single config", () => {
    const links = getAdminQrLinks();
    // The waiters' QR carries a secret: drawn by its own admin-only card, not from this list.
    expect(links.map((l) => l.id)).toEqual(["menu", "club", "app", "couriers"]);
    const [menu, club, app, couriers] = links;
    // "Download the app": the store home with the install window open.
    expect(app?.url).toBe(menu?.url.replace(/\/catalog$/, "/?install=1"));
    expect(app?.nameKey).toBe("admin.qr.appName");
    expect(app?.filename).toBe("mishkah-qr-app.png");
    expect(couriers?.url).toBe(menu?.url.replace(/\/catalog$/, "/staff?for=courier"));
    expect(couriers?.nameKey).toBe("admin.qr.couriersName");
    expect(menu?.nameKey).toBe("admin.qr.menuPageName");
    expect(menu?.filename).toBe("mishkah-qr-menu.png");
    expect(club?.filename).toBe("mishkah-qr-club.png");
    // Menu QR → the storefront's one-page menu, never the view-only menu domain.
    expect(menu?.url).toMatch(/^https:\/\/[^/]+\/catalog$/);
    expect(menu?.url).not.toMatch(/\/\/menu\./);
    expect(club?.url).toBe(menu?.url.replace(/\/catalog$/, "/club"));
  });

  it("builds a PNG from the live URL", async () => {
    const [menu] = getAdminQrLinks();
    const png = await createQrPngDataUrl(menu!.url, 256);
    expect(png.startsWith("data:image/png;base64,")).toBe(true);
    expect(png.length).toBeGreaterThan(500);
  }, 15000);
});
