"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import "./globals.css";

export default function GlobalError({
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
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <main className="min-h-screen">
          <div className="mx-auto flex min-h-screen w-full max-w-4xl items-center justify-center px-4">
            <Card className="w-full p-6 text-center" role="alert">
              <AlertTriangle className="mx-auto size-6 text-destructive" aria-hidden="true" />
              <p className="mt-3 text-lg font-semibold">Application error</p>
              <p className="mt-2 text-sm text-muted-foreground">
                Something went wrong loading the app. You can try again.
              </p>
              <div className="mt-5 flex items-center justify-center">
                <Button type="button" onClick={reset}>
                  Try again
                </Button>
              </div>
            </Card>
          </div>
        </main>
      </body>
    </html>
  );
}
