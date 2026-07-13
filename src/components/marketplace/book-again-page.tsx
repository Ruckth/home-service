"use client";

import Link from "next/link";
import { type ReactNode } from "react";
import { ArrowLeft, CalendarClock, CheckCircle2, Repeat } from "lucide-react";
import { useQuery } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { api } from "../../../convex/_generated/api";

type Reminder = {
  _id: string;
  serviceLabel: string;
  dueAt: number;
  status: string;
};

type BookAgainDetail = {
  kind?: "care_plan" | "generic";
  reminder: Reminder;
  carePlan: {
    id: string;
    asset: { displayName: string; location: string; category: string } | null;
    property: { label: string; confirmedAddress: string } | null;
    lastService: { serviceType: string; occurredAt: number } | null;
  } | null;
  place: { name: string; slug: string } | null;
  item: { title: string; category: string } | null;
  booking: { scheduledDate: string; arrivalWindowLabel: string } | null;
};

export function BookAgainPage({ token }: { token: string }) {
  const convexReady = useConvexReady();
  const detail = useQuery(
    api.marketplace.getBookAgainByToken,
    convexReady ? { token } : "skip"
  ) as BookAgainDetail | null | undefined;
  const reminder = detail?.reminder;
  const carePlan = detail?.carePlan;
  // The booking form marks this care plan converted when the customer books.
  const placeHref = detail?.place
    ? `/places/${detail.place.slug}?again=${encodeURIComponent(token)}#book`
    : "/";
  const dueState = reminder ? dueStatus(reminder.dueAt) : "Reminder pending";

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen w-full max-w-xl items-center px-4 py-6">
        <Card className="w-full p-5">
          <div className="mb-5 flex items-center justify-between">
            <Button asChild variant="ghost">
              <Link href="/">
                <ArrowLeft />
                Home
              </Link>
            </Button>
            <Badge variant="outline">{reminder?.status ?? "book again"}</Badge>
          </div>
          <div className="flex items-center gap-2">
            <Repeat className="size-5" />
            <h1 className="text-2xl font-semibold">Book again</h1>
          </div>
          {detail?.place ? (
            <p className="mt-2 text-sm font-medium">{detail.place.name}</p>
          ) : null}
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            {reminder
              ? `${reminder.serviceLabel} is due around ${new Date(reminder.dueAt).toLocaleDateString("en-GB")}.`
              : "This reminder link will prefill the previous service when live data is available."}
          </p>
          <div className="mt-4 rounded-lg bg-muted/40 p-3 text-sm">
            <p className="font-medium">{dueState}</p>
            <p className="mt-1 leading-6 text-muted-foreground">
              {detail?.booking
                ? `Last visit: ${detail.booking.scheduledDate} · ${detail.booking.arrivalWindowLabel}.`
                : "Service-cycle reminders are created after paid jobs so the merchant can call back at the right time."}
            </p>
          </div>
          {carePlan?.asset ? (
            <div className="mt-3 rounded-lg border border-border p-3 text-sm">
              <p className="font-medium">
                {carePlan.asset.displayName}
                <span className="ml-1 font-normal text-muted-foreground">
                  · {carePlan.asset.location}
                </span>
              </p>
              {carePlan.property ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {carePlan.property.label} — {carePlan.property.confirmedAddress}
                </p>
              ) : null}
              {carePlan.lastService ? (
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Last service: {carePlan.lastService.serviceType} (
                  {new Date(carePlan.lastService.occurredAt).toLocaleDateString("en-GB")}
                  ). Booking again keeps this unit&apos;s history.
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="mt-5 grid gap-3">
            <Step
              icon={<Repeat />}
              title="Same service"
              description={
                detail?.item?.title ??
                reminder?.serviceLabel ??
                "The previous service will be reused when the reminder is live."
              }
            />
            <Step
              icon={<CalendarClock />}
              title="Pick a fresh slot"
              description="Choose a new visit window from the merchant catalog."
            />
            <Step
              icon={<CheckCircle2 />}
              title="Merchant confirms"
              description="You receive confirmation and reminders before the team visits."
            />
          </div>
          <Button asChild className="mt-5 w-full">
            <Link href={placeHref}>
              <CalendarClock />
              Choose a new slot
            </Link>
          </Button>
          <Button asChild variant="outline" className="mt-2 w-full">
            <Link href="/">Browse services</Link>
          </Button>
        </Card>
      </div>
    </main>
  );
}

function dueStatus(dueAt: number) {
  const now = Date.now();
  const days = Math.ceil((dueAt - now) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "Due now";
  if (days <= 14) return `Due in ${days} days`;
  if (days <= 45) return "Coming up this month";
  return "Scheduled for later";
}

function Step({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex gap-3 rounded-lg border border-border p-3">
      <span className="[&_svg]:size-4">{icon}</span>
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          {description}
        </p>
      </div>
    </div>
  );
}
