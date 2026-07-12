"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen w-full max-w-4xl items-center justify-center px-4">
        <Card className="w-full p-6 text-center" role="alert">
          <AlertTriangle className="mx-auto size-6 text-destructive" aria-hidden="true" />
          <p className="mt-3 text-lg font-semibold">Something went wrong</p>
          <p className="mt-2 text-sm text-muted-foreground">
            This page hit an unexpected error. You can try again or head back
            to the catalog.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button type="button" onClick={reset}>
              Try again
            </Button>
            <Button asChild variant="outline">
              <Link href="/">Back to catalog</Link>
            </Button>
          </div>
        </Card>
      </div>
    </main>
  );
}
