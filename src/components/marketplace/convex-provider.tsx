"use client";

import { ConvexProvider, ConvexReactClient } from "convex/react";
import {
  createContext,
  type ReactNode,
  Suspense,
  useContext,
  useMemo,
} from "react";

import { convexUrl, isConvexConfigured } from "@/lib/env";

const ConvexReadyContext = createContext(false);

export function useConvexReady() {
  return useContext(ConvexReadyContext);
}

export function ConvexClientProvider({ children }: { children: ReactNode }) {
  // ConvexReactClient generates a random session id (Math.random()) at
  // construction. This provider wraps the whole app in the root layout, so it
  // is present even on pages that prerender without their own Suspense loader
  // (e.g. /_not-found). Cache Components rejects an un-attributed random value
  // baked into the build-time static shell, so this boundary excludes the
  // client construction from that shell. It resolves per request with no
  // visible loading state.
  return (
    <Suspense fallback={null}>
      <ConvexClientProviderInner>{children}</ConvexClientProviderInner>
    </Suspense>
  );
}

function ConvexClientProviderInner({ children }: { children: ReactNode }) {
  // `convexUrl` resolves to the local dev server when unconfigured so the
  // provider can always mount (descendants call useQuery/useMutation with skip
  // and those hooks require provider context regardless of backend config).
  // `isConvexConfigured` is the source of truth for whether queries actually run.
  const client = useMemo(() => new ConvexReactClient(convexUrl), []);

  return (
    <ConvexReadyContext.Provider value={isConvexConfigured}>
      <ConvexProvider client={client}>{children}</ConvexProvider>
    </ConvexReadyContext.Provider>
  );
}
