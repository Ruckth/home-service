import { Suspense } from "react";
import type { Metadata } from "next";
import { fetchQuery, preloadQuery } from "convex/nextjs";

import { PlacePage, PlacePageSkeleton } from "@/components/marketplace/place-page";
import { isConvexConfigured, isProduction } from "@/lib/env";
import { findDemoPlace, type Place } from "@/lib/demo-data";
import { api } from "../../../../convex/_generated/api";

// Per-place metadata. Uses the live place when Convex is configured and the slug
// resolves, otherwise falls back to built-in demo data so titles/descriptions
// stay meaningful without a backend. No binary images are generated; the
// existing remote cover URL is reused for social cards when available.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;

  let place: Place | null = null;
  if (isConvexConfigured) {
    try {
      place = (await fetchQuery(api.marketplace.getPlaceBySlug, {
        slug,
      })) as Place | null;
    } catch {
      place = null;
    }
  }
  if (!place && !isProduction) {
    const demo = findDemoPlace(slug);
    place = demo.slug === slug ? demo : null;
  }

  if (!place) {
    return {
      title: "Place not found",
      robots: { index: false, follow: false },
    };
  }

  const description = place.tagline || place.description;
  const canonical = `/places/${place.slug}`;
  return {
    title: place.name,
    description,
    alternates: { canonical },
    openGraph: {
      type: "profile",
      title: place.name,
      description,
      url: canonical,
      ...(place.coverImageUrl ? { images: [place.coverImageUrl] } : {}),
    },
    twitter: {
      card: place.coverImageUrl ? "summary_large_image" : "summary",
      title: place.name,
      description,
      ...(place.coverImageUrl ? { images: [place.coverImageUrl] } : {}),
    },
  };
}

export default function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={<PlacePageSkeleton />}>
      <PlaceLoader paramsPromise={params} />
    </Suspense>
  );
}

// Convex-owned, no-store: reading the dynamic `slug` param and calling
// preloadQuery both keep this component dynamic under cacheComponents, while
// the generic PlacePageSkeleton fallback above is what prerenders statically.
async function PlaceLoader({
  paramsPromise,
}: {
  paramsPromise: Promise<{ slug: string }>;
}) {
  const { slug } = await paramsPromise;

  if (!isConvexConfigured) {
    return <PlacePage slug={slug} />;
  }

  const preloaded = await preloadQuery(api.marketplace.getPlaceBySlug, { slug });
  return (
    <PlacePage
      slug={slug}
      preloaded={preloaded}
      allowDemoFallback={!isProduction}
    />
  );
}
