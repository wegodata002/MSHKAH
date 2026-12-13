import { buildPwaManifest } from "@/lib/pwa/manifest";

export const dynamic = "force-static";

/** The staff screen's own app ("MISHKAT Staff"): opens /staff, separate from the store's app. */
export function GET() {
  return new Response(JSON.stringify(buildPwaManifest("staff")), {
    headers: {
      "content-type": "application/manifest+json; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
