import { Suspense } from "react";
import { preloadQuery } from "convex/nextjs";

import { PlacePage, PlacePageSkeleton } from "@/components/marketplace/place-page";
import { api } from "../../../../convex/_generated/api";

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

  if (!process.env.NEXT_PUBLIC_CONVEX_URL) {
    return <PlacePage slug={slug} />;
  }

  const preloaded = await preloadQuery(api.marketplace.getPlaceBySlug, { slug });
  return (
    <PlacePage
      slug={slug}
      preloaded={preloaded}
      allowDemoFallback={process.env.NODE_ENV !== "production"}
    />
  );
}
