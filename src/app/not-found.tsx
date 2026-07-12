import Link from "next/link";
import { SearchX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function NotFound() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen w-full max-w-4xl items-center justify-center px-4">
        <Card className="w-full p-6 text-center">
          <SearchX className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 text-lg font-semibold">Page not found</p>
          <p className="mt-2 text-sm text-muted-foreground">
            The page you&apos;re looking for doesn&apos;t exist or may have moved.
          </p>
          <Button asChild className="mt-5">
            <Link href="/">Back to catalog</Link>
          </Button>
        </Card>
      </div>
    </main>
  );
}
