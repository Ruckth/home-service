"use client";

import { AlertTriangle, ArrowLeft, RotateCcw } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/30 px-4">
      <Card className="w-full max-w-lg items-center py-10 text-center">
        <AlertTriangle className="size-7 text-destructive" />
        <h1 className="mt-3 text-xl font-semibold">Passport unavailable</h1>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">
          This customer is outside the enabled demo merchant, or the Passport
          data could not be loaded. No customer information was exposed.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={reset}>
            <RotateCcw />
            Try again
          </Button>
          <Button asChild>
            <Link href="/admin">
              <ArrowLeft />
              Operations
            </Link>
          </Button>
        </div>
      </Card>
    </main>
  );
}
