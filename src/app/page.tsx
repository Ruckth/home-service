import { Suspense } from "react";
import { connection } from "next/server";
import { preloadQuery } from "convex/nextjs";

import { CatalogPage, CatalogPageSkeleton } from "@/components/marketplace/catalog-page";
import { isConvexConfigured } from "@/lib/env";
import { api } from "../../convex/_generated/api";

export default function Home() {
  return (
    <Suspense fallback={<CatalogPageSkeleton />}>
      <CatalogLoader />
    </Suspense>
  );
}

// Convex-owned, no-store: preloadQuery always hits the live deployment, so this
// component stays dynamic while the Suspense fallback above (a backend-neutral
// loading skeleton) is what cacheComponents prerenders as the static shell.
async function CatalogLoader() {
  if (!isConvexConfigured) {
    return <CatalogPage />;
  }

  // Explicit dynamic boundary before the no-store Convex preload: under Cache
  // Components, preloadQuery must run per-request against the live deployment,
  // so connection() opts this subtree out of the build-time-cached static
  // shell instead of letting it be prerendered.
  await connection();
  const preloaded = await preloadQuery(api.marketplace.listPlaces);
  return <CatalogPage preloaded={preloaded} />;
}
