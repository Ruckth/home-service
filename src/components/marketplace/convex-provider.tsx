"use client";

import { ConvexProvider, ConvexReactClient } from "convex/react";
import {
  createContext,
  type ReactNode,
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
