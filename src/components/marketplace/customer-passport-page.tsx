"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Home,
  MapPin,
  PackageSearch,
  Phone,
  ReceiptText,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import Link from "next/link";

import type { Id } from "../../../convex/_generated/dataModel";
import { api } from "../../../convex/_generated/api";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const categoryLabels = {
  hvac_ac_unit: "HVAC / AC unit",
  plumbing_fixture: "Plumbing fixture",
  plumbing_system: "Plumbing system",
} as const;

function formatMoney(value: number, currency: string) {
  return new Intl.NumberFormat("en-TH", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDate(value: number) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Bangkok",
  }).format(value);
}

export function CustomerPassportPage({ contactId }: { contactId: string }) {
  const typedContactId = contactId as Id<"contacts">;
  const passport = useQuery(api.customerPassport.getDemoCustomerPassport, {
    contactId: typedContactId,
  });
  const assets = usePaginatedQuery(
    api.customerPassport.listDemoCustomerPassportAssets,
    { contactId: typedContactId },
    { initialNumItems: 1 }
  );
  const timeline = usePaginatedQuery(
    api.customerPassport.listDemoCustomerPassportTimeline,
    { contactId: typedContactId },
    { initialNumItems: 1 }
  );

  if (!passport) return <PassportSkeleton />;

  const initials = passport.contact.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <main className="min-h-screen bg-muted/30 text-foreground">
      <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
        <nav className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Button asChild variant="ghost">
            <Link href="/admin">
              <ArrowLeft />
              Operations
            </Link>
          </Button>
          <Badge variant="outline">
            <ShieldCheck />
            Seed-only read adapter
          </Badge>
        </nav>

        <Card className="overflow-hidden border-border/80 p-0">
          <div className="bg-primary px-5 py-6 text-primary-foreground sm:px-7">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-4">
                <Avatar className="size-14 border border-primary-foreground/25">
                  <AvatarFallback className="bg-primary-foreground/10 text-primary-foreground">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="text-xs font-medium tracking-[0.18em] text-primary-foreground/70 uppercase">
                    Customer Care Passport
                  </p>
                  <h1 className="mt-1 truncate text-2xl font-semibold sm:text-3xl">
                    {passport.contact.name}
                  </h1>
                  <p className="mt-1 flex items-center gap-2 text-sm text-primary-foreground/75">
                    <Phone className="size-4" />
                    {passport.contact.phone ?? passport.contact.email ?? "No contact channel"}
                  </p>
                </div>
              </div>
              <div className="text-sm text-primary-foreground/75 sm:text-right">
                <p>{passport.place.name}</p>
                <p className="mt-1">
                  {passport.summary.dataComplete
                    ? "Complete bounded summary"
                    : `Summary capped at ${passport.summary.calculationCap}`}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-x divide-y sm:grid-cols-4 sm:divide-y-0">
            <Metric
              icon={<CheckCircle2 />}
              label="Completed jobs"
              value={String(passport.summary.completedJobCount)}
            />
            <Metric
              icon={<ReceiptText />}
              label="Lifetime paid"
              value={formatMoney(
                passport.summary.lifetimePaidSpend,
                passport.summary.currency
              )}
            />
            <Metric
              icon={<CalendarClock />}
              label="Next action"
              value={
                passport.summary.nextDueAction
                  ? formatDate(passport.summary.nextDueAction.dueAt)
                  : "None scheduled"
              }
            />
            <Metric
              icon={
                passport.summary.recoveryRisk ? <AlertTriangle /> : <ShieldCheck />
              }
              label="Recovery risk"
              value={
                passport.summary.recoveryRisk
                  ? passport.summary.recoveryRisk.level
                  : "No open case"
              }
            />
          </div>

          {passport.summary.recovery ? (
            <div className="border-t bg-muted/30 px-5 py-3 text-sm">
              <p className="font-medium">
                {passport.summary.recovery.status === "open"
                  ? "Open recovery case"
                  : "Latest recovery case"}
                <span className="ml-2 font-normal text-muted-foreground">
                  {passport.summary.recovery.summary}
                </span>
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {[
                  passport.summary.recovery.ownerName
                    ? `Owner: ${passport.summary.recovery.ownerName}`
                    : "Unassigned",
                  passport.summary.recovery.status === "open" &&
                  passport.summary.recovery.responseDueAt
                    ? passport.summary.recovery.firstRespondedAt
                      ? `first response ${formatDate(passport.summary.recovery.firstRespondedAt)}`
                      : `respond by ${formatDate(passport.summary.recovery.responseDueAt)}`
                    : null,
                  passport.summary.recovery.resolutionCode
                    ? `resolution: ${passport.summary.recovery.resolutionCode.replaceAll("_", " ")}`
                    : null,
                  passport.summary.recovery.outcome
                    ? `7-day outcome: ${passport.summary.recovery.outcome.replaceAll("_", " ")}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {passport.summary.recovery.followUpNote ? (
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Told the customer: {passport.summary.recovery.followUpNote}
                </p>
              ) : null}
            </div>
          ) : null}
        </Card>

        <Tabs defaultValue="assets" className="mt-6">
          <TabsList className="grid w-full grid-cols-2 sm:w-[420px]">
            <TabsTrigger value="assets">Properties & assets</TabsTrigger>
            <TabsTrigger value="timeline">Timeline</TabsTrigger>
          </TabsList>

          <TabsContent value="assets" className="mt-4 space-y-5">
            <section aria-labelledby="properties-heading">
              <div className="mb-3 flex items-center gap-2">
                <Home className="size-4 text-muted-foreground" />
                <h2 id="properties-heading" className="font-semibold">
                  Confirmed properties
                </h2>
              </div>
              {passport.properties.length === 0 ? (
                <EmptyState
                  icon={<Home />}
                  title="No confirmed property"
                  detail="Office staff must confirm an address before adding assets."
                />
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {passport.properties.map((property) => (
                    <Card
                      key={property._id}
                      className={property.archivedAt ? "border-dashed opacity-70" : ""}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-medium">{property.label}</h3>
                          <p className="mt-2 flex gap-2 text-sm leading-6 text-muted-foreground">
                            <MapPin className="mt-1 size-4 shrink-0" />
                            {property.confirmedAddress}
                          </p>
                        </div>
                        <Badge variant={property.archivedAt ? "secondary" : "outline"}>
                          {property.archivedAt ? "Archived" : property.propertyType}
                        </Badge>
                      </div>
                      {property.accessNotes ? (
                        <p className="mt-3 rounded-md bg-muted p-3 text-sm">
                          Access: {property.accessNotes}
                        </p>
                      ) : null}
                    </Card>
                  ))}
                </div>
              )}
            </section>

            <section aria-labelledby="assets-heading">
              <div className="mb-3 flex items-center gap-2">
                <Wrench className="size-4 text-muted-foreground" />
                <h2 id="assets-heading" className="font-semibold">
                  Service assets
                </h2>
              </div>
              {assets.status === "LoadingFirstPage" ? (
                <div className="grid gap-3 md:grid-cols-2">
                  <Skeleton className="h-36" />
                  <Skeleton className="h-36" />
                </div>
              ) : assets.results.length === 0 ? (
                <EmptyState
                  icon={<PackageSearch />}
                  title="No assets recorded"
                  detail="Add an asset to build reusable service history."
                />
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {assets.results.map((asset) => (
                    <Card
                      key={asset._id}
                      className={asset.archivedAt ? "border-dashed opacity-70" : ""}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-medium">{asset.displayName}</h3>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {asset.location}
                          </p>
                        </div>
                        <Badge variant={asset.archivedAt ? "secondary" : "outline"}>
                          {asset.archivedAt ? "Archived" : asset.status}
                        </Badge>
                      </div>
                      <p className="mt-4 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        {categoryLabels[asset.category]}
                      </p>
                      <p className="mt-1 text-sm">
                        {[asset.manufacturer, asset.model].filter(Boolean).join(" · ") ||
                          "Equipment details optional"}
                      </p>
                    </Card>
                  ))}
                </div>
              )}
              <LoadMore
                status={assets.status}
                onLoadMore={() => assets.loadMore(1)}
                label="Load more assets"
              />
            </section>
          </TabsContent>

          <TabsContent value="timeline" className="mt-4">
            <Card>
              <div className="flex items-center gap-2">
                <Clock3 className="size-4 text-muted-foreground" />
                <h2 className="font-semibold">Customer timeline</h2>
              </div>
              {timeline.status === "LoadingFirstPage" ? (
                <div className="mt-5 space-y-4">
                  <Skeleton className="h-20" />
                  <Skeleton className="h-20" />
                </div>
              ) : timeline.results.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    icon={<Clock3 />}
                    title="No timeline evidence"
                    detail="Imported legacy records and Passport changes appear here."
                  />
                </div>
              ) : (
                <ol className="mt-5 space-y-0">
                  {timeline.results.map((event, index) => (
                    <li key={event._id} className="relative grid grid-cols-[20px_1fr] gap-3 pb-6 last:pb-0">
                      {index < timeline.results.length - 1 ? (
                        <span className="absolute top-5 bottom-0 left-[9px] w-px bg-border" />
                      ) : null}
                      <span className="relative mt-1 size-5 rounded-full border-4 border-background bg-primary" />
                      <div>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p className="font-medium">{event.summary}</p>
                          <time className="text-xs text-muted-foreground">
                            {formatDate(event.createdAt)}
                          </time>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {event.action}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              <LoadMore
                status={timeline.status}
                onLoadMore={() => timeline.loadMore(1)}
                label="Load more timeline"
              />
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </main>
  );
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 p-4 sm:p-5">
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="[&_svg]:size-4">{icon}</span>
        {label}
      </p>
      <p className="mt-2 truncate text-sm font-semibold sm:text-base" title={value}>
        {value}
      </p>
    </div>
  );
}

function EmptyState({
  icon,
  title,
  detail,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <Card className="items-center border-dashed py-10 text-center">
      <span className="text-muted-foreground [&_svg]:mx-auto [&_svg]:size-6">
        {icon}
      </span>
      <h3 className="mt-3 font-medium">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">{detail}</p>
    </Card>
  );
}

function LoadMore({
  status,
  onLoadMore,
  label,
}: {
  status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
  onLoadMore: () => void;
  label: string;
}) {
  if (status !== "CanLoadMore" && status !== "LoadingMore") return null;
  return (
    <div className="mt-4 flex justify-center">
      <Button
        variant="outline"
        disabled={status === "LoadingMore"}
        onClick={onLoadMore}
      >
        {status === "LoadingMore" ? "Loading…" : label}
      </Button>
    </div>
  );
}

function PassportSkeleton() {
  return (
    <main className="min-h-screen bg-muted/30">
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-8 sm:px-6">
        <Skeleton className="h-9 w-32" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-10 w-full max-w-md" />
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      </div>
    </main>
  );
}
