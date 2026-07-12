"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

// The lower stage grid (bookings, jobs, payments, reviews, retention, cases) is
// dense and long on mobile. Collapse it behind a toggle on small screens so the
// admin reaches needs-action and dispatch without endless scrolling; on lg+ it
// always renders as the full multi-column grid.
export function CollapsibleStages({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section id="stages" className="mt-6 scroll-mt-16">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="stages-panels"
        className="mb-3 flex w-full items-center justify-between rounded-lg border border-border p-3 text-left lg:hidden"
      >
        <span className="text-sm font-medium">
          Stage panels · bookings, jobs, payments, reviews, retention, cases
        </span>
        <ChevronDown
          className={`size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div
        id="stages-panels"
        className={
          open
            ? "grid gap-6 lg:grid-cols-2 xl:grid-cols-3"
            : "hidden gap-6 lg:grid lg:grid-cols-2 xl:grid-cols-3"
        }
      >
        {children}
      </div>
    </section>
  );
}
