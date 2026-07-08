"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  MapPin,
  Navigation,
  Phone,
} from "lucide-react";
import { useMutation, useQuery } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { api } from "../../../convex/_generated/api";
import { formatCurrency } from "@/lib/booking";

type JobDetail = {
  job: {
    _id: string;
    status: string;
    technicianName?: string;
    checklist: string[];
    beforePhotos: string[];
    afterPhotos: string[];
  };
  booking: {
    _id: string;
    customerName: string;
    customerContact: string;
    addressNotes?: string;
    scheduledDate: string;
    arrivalWindowLabel: string;
    inputSummary: string;
    priceTotal: number;
    currency: string;
  } | null;
  place: { name: string; phone?: string; area: string } | null;
  item: { title: string; category: string } | null;
};

export function TechJobPage({ jobId }: { jobId: string }) {
  const convexReady = useConvexReady();
  // Stable QA entry point: /tech/jobs/demo resolves to the seeded technician
  // job so the workflow is reviewable without knowing a live job id.
  const isDemoAlias = jobId === "demo";
  const demoJob = useQuery(
    api.seed.getDemoJob,
    convexReady && isDemoAlias ? {} : "skip"
  );
  const resolvedJobId = isDemoAlias
    ? (demoJob?.jobId as string | undefined)
    : jobId;
  const data = useQuery(
    api.marketplace.getJobDetail,
    convexReady && resolvedJobId ? { jobId: resolvedJobId as never } : "skip"
  );
  const updateJobStatus = useMutation(api.marketplace.updateJobStatus);
  const [beforeUrl, setBeforeUrl] = useState("");
  const [afterUrl, setAfterUrl] = useState("");
  const detail = data as JobDetail | null | undefined;

  async function setStatus(status: "accepted" | "on_the_way" | "arrived" | "working" | "completed") {
    if (!convexReady || !resolvedJobId) return;
    await updateJobStatus({ jobId: resolvedJobId as never, status });
  }

  async function addPhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!convexReady || !resolvedJobId) return;
    if (beforeUrl) {
      await updateJobStatus({
        jobId: resolvedJobId as never,
        status: "working",
        beforePhotoUrl: beforeUrl,
      });
      setBeforeUrl("");
    }
    if (afterUrl) {
      await updateJobStatus({
        jobId: resolvedJobId as never,
        status: "working",
        afterPhotoUrl: afterUrl,
      });
      setAfterUrl("");
    }
  }

  if (!convexReady) {
    return <Shell message="Convex is not configured. Technician jobs need live data." />;
  }

  if (isDemoAlias && demoJob === null) {
    return (
      <Shell message="No seeded demo job yet. Open /admin and run Seed demo workflow to create one." />
    );
  }
  if (detail === undefined) return <Shell message="Loading job..." />;
  if (detail === null) return <Shell message="Job not found." />;

  const { job, booking, item, place } = detail;
  const photoReady = job.beforePhotos.length > 0 && job.afterPhotos.length > 0;
  const checklistDone = job.status === "completed" ? job.checklist.length : 0;
  const statusActions = [
    { label: "Accept", status: "accepted" as const, icon: <CheckCircle2 /> },
    { label: "On the way", status: "on_the_way" as const, icon: <Navigation /> },
    { label: "Arrived", status: "arrived" as const, icon: <MapPin /> },
    { label: "Working", status: "working" as const, icon: <Clock /> },
    { label: "Complete", status: "completed" as const, icon: <CheckCircle2 /> },
  ];
  const currentStatusIndex = statusActions.findIndex(
    (action) => action.status === job.status
  );
  const nextAction = statusActions[currentStatusIndex + 1];

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6">
        <nav className="mb-6 flex items-center justify-between">
          <Button asChild variant="ghost">
            <Link href="/admin">
              <ArrowLeft />
              Admin
            </Link>
          </Button>
          <Badge variant="outline">{job.status}</Badge>
        </nav>

        <div className="space-y-5">
          <Card className="p-5">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="size-5" />
              <h1 className="text-2xl font-semibold">
                {item?.title ?? "Service job"}
              </h1>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {place?.name} · {place?.area}
            </p>
            {booking ? (
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <Info label="Customer" value={booking.customerName} />
                <Info
                  label="Contact"
                  value={booking.customerContact}
                  href={`tel:${booking.customerContact}`}
                />
                <Info
                  label="Schedule"
                  value={`${booking.scheduledDate} · ${booking.arrivalWindowLabel}`}
                />
                <Info
                  label="Total"
                  value={formatCurrency(booking.priceTotal, booking.currency)}
                />
                <Info label="Scope" value={booking.inputSummary || "Standard visit"} />
                <Info
                  label="Access"
                  value={booking.addressNotes || "No access notes"}
                />
              </div>
            ) : null}
            <Separator className="my-5" />
            <div className="grid gap-2 sm:grid-cols-5">
              {statusActions.map((action, index) => {
                const isCurrent = action.status === job.status;
                const isNext = index === currentStatusIndex + 1;
                const isBlockedComplete = action.status === "completed" && !photoReady;
                return (
                  <Button
                    key={action.status}
                    size="lg"
                    variant={isCurrent ? "default" : "outline"}
                    disabled={isCurrent || !isNext || isBlockedComplete}
                    className="h-12"
                    onClick={() => setStatus(action.status)}
                  >
                    {action.icon}
                    {action.label}
                  </Button>
                );
              })}
            </div>
            {nextAction && job.status !== "completed" ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Next action: {nextAction.label}
              </p>
            ) : null}
            {!photoReady ? (
              <p className="mt-3 rounded-lg bg-muted/40 p-3 text-xs leading-5 text-muted-foreground">
                Add at least one before photo and one after photo before marking
                the job complete. This keeps proof of work tied to the receipt
                and review flow.
              </p>
            ) : null}
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2">
              <Camera className="size-5" />
              <h2 className="text-xl font-semibold">Before / after photos</h2>
            </div>
            <form onSubmit={addPhoto} className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="beforeUrl">Before photo URL</Label>
                <Input
                  id="beforeUrl"
                  value={beforeUrl}
                  onChange={(event) => setBeforeUrl(event.target.value)}
                  placeholder="https://..."
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="afterUrl">After photo URL</Label>
                <Input
                  id="afterUrl"
                  value={afterUrl}
                  onChange={(event) => setAfterUrl(event.target.value)}
                  placeholder="https://..."
                />
              </div>
              <Button type="submit" className="sm:col-span-2">
                Save photos
              </Button>
            </form>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <PhotoList title="Before" urls={job.beforePhotos} />
              <PhotoList title="After" urls={job.afterPhotos} />
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">Checklist and notes</h2>
              <Badge variant={job.status === "completed" ? "default" : "outline"}>
                {checklistDone}/{job.checklist.length} complete
              </Badge>
            </div>
            <ul className="mt-4 space-y-2 text-sm">
              {job.checklist.map((item) => (
                <li
                  key={item}
                  className="flex items-center gap-2 rounded-lg border border-border p-2"
                >
                  <CheckCircle2
                    className={
                      job.status === "completed"
                        ? "size-4 text-emerald-600"
                        : "size-4 text-muted-foreground"
                    }
                  />
                  {item}
                </li>
              ))}
            </ul>
            <Textarea
              className="mt-4"
              readOnly
              value={booking?.addressNotes ?? "No access notes."}
            />
          </Card>
        </div>
      </div>
    </main>
  );
}

function Shell({ message }: { message: string }) {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen w-full max-w-xl items-center px-4">
        <Card className="w-full p-5 text-center">{message}</Card>
      </div>
    </main>
  );
}

function Info({
  label,
  value,
  href,
}: {
  label: string;
  value: string;
  href?: string;
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      {href ? (
        <a href={href} className="mt-1 flex items-center gap-1 font-medium underline">
          <Phone className="size-3" />
          {value}
        </a>
      ) : (
        <p className="mt-1 font-medium">{value}</p>
      )}
    </div>
  );
}

function PhotoList({ title, urls }: { title: string; urls: string[] }) {
  return (
    <div>
      <p className="text-sm font-medium">{title}</p>
      <div className="mt-2 grid gap-2">
        {urls.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
            No photos yet.
          </div>
        ) : null}
        {urls.map((url) => (
          <a
            key={url}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="group grid grid-cols-[72px_1fr] overflow-hidden rounded-lg border border-border text-xs"
          >
            <span
              className="block aspect-square bg-muted bg-cover bg-center"
              style={{ backgroundImage: `url(${url})` }}
              aria-label={`${title} job photo`}
            />
            <span className="flex min-w-0 items-center px-3 text-muted-foreground">
              <span className="truncate underline group-hover:text-foreground">
                {url}
              </span>
            </span>
          </a>
        ))}
      </div>
    </div>
  );
}
