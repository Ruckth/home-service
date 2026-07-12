import { Suspense } from "react";
import { connection } from "next/server";
import { preloadQuery } from "convex/nextjs";

import { CatalogPage } from "@/components/marketplace/catalog-page";
import { api } from "../../convex/_generated/api";

export default function Home() {
  return (
    <Suspense fallback={<CatalogPage />}>
      <CatalogLoader />
    </Suspense>
  );
}

// Convex-owned, no-store: preloadQuery always hits the live deployment, so
// this component stays dynamic while the Suspense fallback above (the same
// demo/useQuery CatalogPage) is what cacheComponents prerenders as the shell.
async function CatalogLoader() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) {
    return <CatalogPage />;
  }

  // Explicitly opt into dynamic rendering before preloadQuery's internal
  // session-id generation touches Math.random(), which cacheComponents
  // otherwise rejects as an un-attributed random value during prerendering.
  await connection();
  const preloaded = await preloadQuery(api.marketplace.listPlaces);
  return <CatalogPage preloaded={preloaded} />;
}
