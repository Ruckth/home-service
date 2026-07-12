import Link from "next/link";
import { type ReactNode } from "react";
import { Activity, AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/booking";
import type { OpsEvent, RowActionState } from "@/lib/ops-actions";
import { formatResponseTime, funnelStages } from "./dashboard-data";
import type { DashboardData, Row } from "./types";

export function ActionFeedback({ state }: { state: RowActionState | undefined }) {
  if (state === "saving") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        Saving
      </span>
    );
  }
  if (state === "success") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-emerald-600">
        <CheckCircle2 className="size-3" />
        Done
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-destructive">
        <AlertCircle className="size-3" />
        Failed
      </span>
    );
  }
  return null;
}

export function SectionTitle({
  icon,
  title,
  count,
}: {
  icon: ReactNode;
  title: string;
  count?: number;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <span className="[&_svg]:size-5">{icon}</span>
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      {typeof count === "number" ? <Badge variant="outline">{count}</Badge> : null}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const urgent = ["new", "requested", "sent", "viewed", "open", "pending"];
  return (
    <Badge variant={urgent.includes(status) ? "default" : "outline"}>
      {status.replaceAll("_", " ")}
    </Badge>
  );
}

export function PriorityBadge({ priority }: { priority: "high" | "normal" | "low" }) {
  if (priority === "low") return <Badge variant="outline">low</Badge>;
  if (priority === "high") return <Badge variant="destructive">needs action</Badge>;
  return <Badge variant="secondary">normal</Badge>;
}

export function EmptyState({ title, action }: { title: string; action: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border p-4 text-sm">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-muted-foreground">{action}</p>
    </div>
  );
}

export function Pressure({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <p className="text-xl font-semibold">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

export function Field({
  id,
  label,
  value,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

export function ActionBlock({
  title,
  description,
  disabled,
  onClick,
  feedback,
}: {
  title: string;
  description: string;
  disabled: boolean;
  onClick: () => void;
  feedback?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          {feedback ? <div className="mt-2">{feedback}</div> : null}
        </div>
        <Button size="sm" disabled={disabled} onClick={onClick}>
          Run
        </Button>
      </div>
    </div>
  );
}

export function StagePanel({
  icon,
  title,
  empty,
  nextAction,
  rows,
  compact,
}: {
  icon: ReactNode;
  title: string;
  empty: string;
  nextAction: string;
  rows: Row[];
  compact?: boolean;
}) {
  const content = (
    <>
      <SectionTitle icon={icon} title={title} count={rows.length} />
      <div className="mt-4 space-y-2">
        {rows.length === 0 ? (
          <EmptyState title={empty} action={nextAction} />
        ) : null}
        {rows.map((row) => (
          <div key={row.id} className="rounded-lg border border-border p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {row.href ? <Link href={row.href}>{row.title}</Link> : row.title}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">{row.meta}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <StatusBadge status={row.status} />
                <PriorityBadge priority={row.priority ?? "normal"} />
              </div>
            </div>
            {row.action ? <div className="mt-3">{row.action}</div> : null}
          </div>
        ))}
      </div>
    </>
  );
  if (compact) return <div>{content}</div>;
  return <Card className="p-5">{content}</Card>;
}

// Mobile-only quick navigation. On a 390px viewport the operator can jump
// straight to needs-action, leads, dispatch, or the stage panels instead of
// scrolling the full command center. Hidden on lg+ where everything fits.
export function MobileSectionNav() {
  const links: Array<[string, string]> = [
    ["Needs action", "#needs-action"],
    ["Activity", "#activity"],
    ["Leads", "#leads"],
    ["Dispatch", "#dispatch"],
    ["Stages", "#stages"],
  ];
  return (
    <nav className="sticky top-0 z-30 -mx-4 mt-6 border-y border-border bg-background/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden">
      <div className="flex gap-2 overflow-x-auto">
        {links.map(([label, href]) => (
          <a
            key={href}
            href={href}
            className="whitespace-nowrap rounded-full border border-border px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}

export function FunnelStrip({ dashboard }: { dashboard: DashboardData }) {
  const values = [
    dashboard.metrics.leads,
    dashboard.metrics.quotes,
    dashboard.metrics.booked,
    dashboard.metrics.assigned,
    dashboard.metrics.completed,
    dashboard.metrics.paid,
    dashboard.metrics.reviews,
    dashboard.metrics.repeatCustomers,
  ];
  return (
    <Card className="mb-4 p-3">
      <div className="grid gap-2 md:grid-cols-8">
        {funnelStages.map((stage, index) => (
          <div key={stage} className="rounded-lg bg-muted/40 p-3">
            <p className="text-xs text-muted-foreground">{stage}</p>
            <p className="mt-1 text-xl font-semibold">{values[index]}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function KpiGrid({ dashboard }: { dashboard: DashboardData }) {
  const metrics = [
    ["Revenue", formatCurrency(dashboard.metrics.revenue)],
    ["Avg job", formatCurrency(dashboard.metrics.avgJobValue)],
    ["Avg response", formatResponseTime(dashboard.metrics.avgResponseTimeSec)],
    ["Quote win", `${dashboard.metrics.quoteAcceptanceRate}%`],
    ["Completion", `${dashboard.metrics.completionRate}%`],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {metrics.map(([label, value]) => (
        <Card key={label} className="p-4">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-2 text-2xl font-semibold">{value}</p>
        </Card>
      ))}
    </div>
  );
}

export function EventLogPanel({ events }: { events: OpsEvent[] }) {
  return (
    <Card className="p-5">
      <SectionTitle
        icon={<Activity />}
        title="Activity log"
        count={events.length}
      />
      <div className="mt-4 space-y-2">
        {events.length === 0 ? (
          <EmptyState
            title="No actions yet this session."
            action="Qualify a lead, send a quote, accept a booking, assign, collect payment, or resolve a case to see it logged here."
          />
        ) : null}
        {events.map((event) => (
          <div
            key={event.id}
            className="flex items-start justify-between gap-3 rounded-lg border border-border p-2.5"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium">{event.label}</p>
              {event.detail ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {event.detail}
                </p>
              ) : null}
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">
              {new Date(event.at).toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}
