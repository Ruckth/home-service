import { Card } from "@/components/ui/card";

export default function Loading() {
  return (
    <div
      className="min-h-screen bg-background text-foreground"
      role="status"
      aria-busy="true"
    >
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
        <div className="space-y-3">
          <div className="h-8 w-52 animate-pulse rounded-md bg-muted" />
          <div className="h-4 w-full max-w-xl animate-pulse rounded-md bg-muted" />
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => (
            <Card key={index} className="min-h-80 animate-pulse bg-muted/50" />
          ))}
        </div>
        <span className="sr-only">Loading page</span>
      </div>
    </div>
  );
}
