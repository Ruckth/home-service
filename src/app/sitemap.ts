import type { MetadataRoute } from "next";
import { fetchQuery } from "convex/nextjs";
import { connection } from "next/server";

import { isConvexConfigured, isProduction, siteUrl } from "@/lib/env";
import { demoPlaces } from "@/lib/demo-data";
import { api } from "../../convex/_generated/api";

// Collects place slugs for the sitemap. Prefers the live catalog when Convex is
// configured, but falls back to built-in demo slugs so the sitemap is always
// valid (and the build never depends on a reachable backend).
async function placeSlugs(): Promise<string[]> {
  if (isConvexConfigured) {
    try {
      await connection();
      const places = await fetchQuery(api.marketplace.listPlaces, {});
      const slugs = places
        .map((place) => place.slug)
        .filter((slug): slug is string => Boolean(slug));
      if (slugs.length > 0) return slugs;
    } catch {
      // Backend unreachable at build/request time — fall through to demo slugs.
    }
  }
  return isProduction ? [] : demoPlaces.map((place) => place.slug);
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl.replace(/\/$/, "");
  const slugs = await placeSlugs();

  return [
    {
      url: `${base}/`,
      changeFrequency: "daily",
      priority: 1,
    },
    ...slugs.map((slug) => ({
      url: `${base}/places/${slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
  ];
}
