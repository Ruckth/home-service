"use client";

import Link from "next/link";
import { useState } from "react";
import {
  CheckCircle2,
  Database,
  ExternalLink,
  Loader2,
  NotebookTabs,
  Wrench,
} from "lucide-react";
import { useMutation, useQuery } from "convex/react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "../../../../convex/_generated/api";

export function DemoSeedBar({ convexReady }: { convexReady: boolean }) {
  const seedInfo = useQuery(api.seed.getSeedInfo, convexReady ? {} : "skip");
  const seedDemoWorkflow = useMutation(api.seed.seedDemoWorkflow);
  const [state, setState] = useState<"idle" | "seeding" | "done" | "error">(
    "idle"
  );
  const seeded = Boolean(
    seedInfo && "seeded" in seedInfo && seedInfo.seeded
  );
  const placeSlug =
    seedInfo && "placeSlug" in seedInfo ? seedInfo.placeSlug : undefined;
  const passportContactId =
    seedInfo && "passportContactId" in seedInfo
      ? seedInfo.passportContactId
      : undefined;

  async function runSeed() {
    if (!convexReady) return;
    setState("seeding");
    try {
      await seedDemoWorkflow({ reset: seeded });
      setState("done");
    } catch {
      setState("error");
    }
  }

  return (
    <Card className="mb-5 border-dashed p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 text-muted-foreground">
            <Database className="size-5" />
          </span>
          <div>
            <p className="font-medium">Demo / QA workflow data</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Seed a deterministic place, lead, quote, booking, assigned job,
              paid job, review, and retention reminder so the technician route
              and full funnel are reviewable without manual setup.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!convexReady || state === "seeding"}
            onClick={runSeed}
          >
            {state === "seeding" ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Database />
            )}
            {seeded ? "Re-seed demo workflow" : "Seed demo workflow"}
          </Button>
          <Button asChild size="sm" variant={seeded ? "default" : "secondary"}>
            <Link href="/tech/jobs/demo">
              <Wrench />
              Open technician job
            </Link>
          </Button>
          {seeded && placeSlug ? (
            <Button asChild size="sm" variant="ghost">
              <Link href={`/places/${placeSlug}`}>
                Demo place
                <ExternalLink />
              </Link>
            </Button>
          ) : null}
          {seeded && passportContactId ? (
            <Button asChild size="sm" variant="ghost">
              <Link href={`/admin/customers/${passportContactId}`}>
                <NotebookTabs />
                Customer Passport
              </Link>
            </Button>
          ) : null}
        </div>
      </div>
      {state === "done" ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-emerald-600">
          <CheckCircle2 className="size-4" />
          Seeded. Open the technician job to run the status/photo/completion
          flow.
        </p>
      ) : null}
      {state === "error" ? (
        <p className="mt-3 text-sm text-destructive">
          Could not seed demo workflow. Check that Convex is running.
        </p>
      ) : null}
      {!convexReady ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Convex is not configured. Run `pnpm exec convex dev` to enable
          seeding.
        </p>
      ) : null}
    </Card>
  );
}
