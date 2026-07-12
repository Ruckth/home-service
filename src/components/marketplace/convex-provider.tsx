"use client";

import { ConvexProvider, ConvexReactClient } from "convex/react";
import {
  createContext,
  type ReactNode,
  Suspense,
  useContext,
  useMemo,
} from "react";

const ConvexReadyContext = createContext(false);

export function useConvexReady() {
  return useContext(ConvexReadyContext);
}

// Falls back to an unreachable local URL when NEXT_PUBLIC_CONVEX_URL is unset
// (e.g. during build-time prerendering) so ConvexProvider can always mount —
// descendants still call useQuery/useMutation (with skip) and those hooks
// require provider context regardless of whether the backend is configured.
const FALLBACK_CONVEX_URL = "http://127.0.0.1:3210";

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
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  const client = useMemo(
    () => new ConvexReactClient(convexUrl ?? FALLBACK_CONVEX_URL),
    [convexUrl]
  );

  return (
    <ConvexReadyContext.Provider value={Boolean(convexUrl)}>
      <ConvexProvider client={client}>{children}</ConvexProvider>
    </ConvexReadyContext.Provider>
  );
}
