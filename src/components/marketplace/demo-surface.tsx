import Link from "next/link";
import type { Metadata } from "next";
import { AlertTriangle, ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { isProduction } from "@/lib/env";

// The admin, merchant, and technician surfaces are UNAUTHENTICATED demo
// consoles: they call the legacy public `marketplace.*` mutations directly (see
// the hardening runbook). They must never be indexed and must never masquerade
// as a secured production console. Reuse this metadata on each such page.
export const demoOpsMetadata: Metadata = {
  robots: { index: false, follow: false },
};

// Whether the unauthenticated operational surfaces may render at all.
//   - development / demo (any non-production build): always allowed.
//   - production: fail closed unless an operator explicitly opts in with
//     ALLOW_UNAUTHENTICATED_OPS=1, acknowledging there is no authentication.
// This does NOT invent authentication; it prevents a production deployment from
// silently exposing an unauthenticated admin as if it were secure.
function opsAllowed() {
  return !isProduction || process.env.ALLOW_UNAUTHENTICATED_OPS === "1";
}

// Visible, always-on notice that this surface is an unauthenticated demo.
function DemoBanner() {
  return (
    <div
      role="note"
      className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-xs font-medium text-amber-700 dark:text-amber-300"
    >
      <span className="inline-flex items-center gap-1.5">
        <ShieldAlert className="size-3.5" aria-hidden="true" />
        Demo console · unauthenticated · not secured — do not use with real
        customer data.
      </span>
    </div>
  );
}

// Server component wrapper for the unauthenticated operational surfaces.
export function DemoSurfaceGuard({ children }: { children: React.ReactNode }) {
  if (!opsAllowed()) {
    return (
      <main className="min-h-screen bg-background text-foreground">
        <div className="mx-auto flex min-h-screen w-full max-w-2xl items-center justify-center px-4">
          <Card className="w-full p-6 text-center" role="alert">
            <AlertTriangle
              className="mx-auto size-6 text-destructive"
              aria-hidden="true"
            />
            <p className="mt-3 text-lg font-semibold">
              Operations console unavailable
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              This console has no authentication wired yet, so it is disabled in
              production. Wire an identity provider (see the hardening runbook)
              before enabling it, or set{" "}
              <code className="rounded bg-muted px-1">
                ALLOW_UNAUTHENTICATED_OPS=1
              </code>{" "}
              only for a private demo deployment.
            </p>
            <Button asChild className="mt-5">
              <Link href="/">Back to catalog</Link>
            </Button>
          </Card>
        </div>
      </main>
    );
  }

  return (
    <>
      <DemoBanner />
      {children}
    </>
  );
}
