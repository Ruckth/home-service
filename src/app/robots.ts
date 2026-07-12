import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/env";

// Public catalog + place pages are indexable; the operational surfaces
// (admin/merchant/tech dashboards) and API routes are demo/unauthenticated and
// must never be indexed.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/merchant",
        "/tech/",
        "/api/",
        "/quote/",
        "/review/",
        "/book-again/",
      ],
    },
    sitemap: new URL("/sitemap.xml", siteUrl).toString(),
    host: siteUrl,
  };
}
