"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  History,
  MapPin,
  Navigation,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  Wrench,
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

const ASSET_CATEGORIES = [
  { value: "hvac_ac_unit", label: "AC unit" },
  { value: "plumbing_fixture", label: "Plumbing fixture" },
  { value: "plumbing_system", label: "Plumbing system" },
] as const;

type AssetCategory = (typeof ASSET_CATEGORIES)[number]["value"];
type NextCareChoice = "default" | "custom_date" | "no_follow_up";

type PassportContext = {
  enabled: boolean;
  contact: { id: string } | null;
  properties: Array<{
    id: string;
    label: string;
    propertyType: string;
    area: string | null;
    accessNotes: string | null;
    assets: Array<{
      id: string;
      category: AssetCategory;
      displayName: string;
      location: string;
      warrantyEndsAt: number | null;
      history: Array<{
        id: string;
        serviceType: string;
        workPerformed: string;
        diagnosis: string | null;
        recommendation: string | null;
        occurredAt: number;
      }>;
    }>;
  }>;
} | null;

// "" means the technician has not chosen yet — completion is blocked until
// every closeout entry carries an explicit choice (contract requirement).
type NextCareState = NextCareChoice | "";

type ExistingCloseoutState = {
  selected: boolean;
  serviceType: string;
  nextCare: NextCareState;
  customDate: string;
};

type NewAssetState = {
  category: AssetCategory;
  displayName: string;
  location: string;
  serviceType: string;
  nextCare: NextCareState;
  customDate: string;
};

function formatEventDate(value: number) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "Asia/Bangkok",
  }).format(value);
}

function toCloseoutPayload(
  serviceType: string,
  nextCare: NextCareState,
  customDate: string
) {
  const trimmed = serviceType.trim();
  if (!trimmed || nextCare === "") return null;
  if (nextCare === "custom_date") {
    const dueAt = Date.parse(customDate);
    if (!Number.isFinite(dueAt)) return null;
    return { serviceType: trimmed, nextCare: { choice: "custom_date" as const, dueAt } };
  }
  return { serviceType: trimmed, nextCare: { choice: nextCare } };
}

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
  const passportContext = useQuery(
    api.passportCloseout.getDemoJobPassportContext,
    convexReady && resolvedJobId ? { jobId: resolvedJobId as never } : "skip"
  ) as PassportContext | undefined;
  const updateJobStatus = useMutation(api.marketplace.updateJobStatus);
  const [beforeUrl, setBeforeUrl] = useState("");
  const [afterUrl, setAfterUrl] = useState("");
  const [existingCloseouts, setExistingCloseouts] = useState<
    Record<string, ExistingCloseoutState>
  >({});
  const [newAssets, setNewAssets] = useState<NewAssetState[]>([]);
  const [closeoutSummary, setCloseoutSummary] = useState("");
  const detail = data as JobDetail | null | undefined;

  const passportEnabled = Boolean(passportContext?.enabled);
  const knownAssets =
    passportContext?.properties.flatMap((property) =>
      property.assets.map((asset) => ({ ...asset, propertyLabel: property.label }))
    ) ?? [];

  // Every closeout entry the technician has opened must be fully specified
  // before completion: service type + an explicit next-care choice.
  const activeEntries = [
    ...knownAssets
      .filter((asset) => existingCloseouts[asset.id]?.selected)
      .map((asset) => existingCloseouts[asset.id]!),
    ...newAssets,
  ];
  const closeoutIncomplete = activeEntries.some(
    (entry) =>
      !toCloseoutPayload(entry.serviceType, entry.nextCare, entry.customDate) ||
      ("displayName" in entry &&
        (!(entry as NewAssetState).displayName.trim() ||
          !(entry as NewAssetState).location.trim()))
  );
  const closeoutNeedsSummary =
    activeEntries.length > 0 && !closeoutSummary.trim();
  const closeoutBlocked =
    passportEnabled && (closeoutIncomplete || closeoutNeedsSummary);

  function buildCloseoutPayloads() {
    const payloads: Array<Record<string, unknown>> = [];
    for (const asset of knownAssets) {
      const state = existingCloseouts[asset.id];
      if (!state?.selected) continue;
      const base = toCloseoutPayload(state.serviceType, state.nextCare, state.customDate);
      if (base) payloads.push({ assetId: asset.id, ...base });
    }
    for (const draft of newAssets) {
      if (!draft.displayName.trim() || !draft.location.trim()) continue;
      const base = toCloseoutPayload(draft.serviceType, draft.nextCare, draft.customDate);
      if (!base) continue;
      payloads.push({
        newAsset: {
          category: draft.category,
          displayName: draft.displayName.trim(),
          location: draft.location.trim(),
        },
        ...base,
      });
    }
    return payloads;
  }

  async function setStatus(status: "accepted" | "on_the_way" | "arrived" | "working" | "completed") {
    if (!convexReady || !resolvedJobId) return;
    if (status === "completed" && passportEnabled) {
      if (closeoutBlocked) return;
      const assetCloseouts = buildCloseoutPayloads();
      await updateJobStatus({
        jobId: resolvedJobId as never,
        status,
        ...(assetCloseouts.length > 0
          ? {
              assetCloseouts: assetCloseouts as never,
              completionSummary: closeoutSummary.trim(),
            }
          : {}),
      });
      return;
    }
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
                const isBlockedComplete =
                  action.status === "completed" && (!photoReady || closeoutBlocked);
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

          {passportEnabled && passportContext ? (
            <Card className="p-5">
              <div className="flex items-center gap-2">
                <History className="size-5" />
                <h2 className="text-xl font-semibold">Property & asset history</h2>
              </div>
              {passportContext.properties.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  No confirmed property yet. Recording a serviced asset below
                  will start this customer&apos;s history.
                </p>
              ) : (
                <div className="mt-4 space-y-4">
                  {passportContext.properties.map((property) => (
                    <div key={property.id} className="rounded-lg border border-border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <MapPin className="size-4 text-muted-foreground" />
                        <p className="font-medium">{property.label}</p>
                        <Badge variant="outline">{property.propertyType}</Badge>
                      </div>
                      {property.accessNotes ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Access: {property.accessNotes}
                        </p>
                      ) : null}
                      <div className="mt-3 space-y-2">
                        {property.assets.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            No assets recorded at this property yet.
                          </p>
                        ) : null}
                        {property.assets.map((asset) => (
                          <div key={asset.id} className="rounded-md bg-muted/40 p-2 text-sm">
                            <div className="flex flex-wrap items-center gap-2">
                              <Wrench className="size-3.5 text-muted-foreground" />
                              <span className="font-medium">{asset.displayName}</span>
                              <span className="text-xs text-muted-foreground">
                                {asset.location}
                              </span>
                              {asset.warrantyEndsAt ? (
                                <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                                  <ShieldCheck className="size-3" />
                                  Warranty to {formatEventDate(asset.warrantyEndsAt)}
                                </span>
                              ) : null}
                            </div>
                            {asset.history[0] ? (
                              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                Last: {asset.history[0].serviceType} ·{" "}
                                {formatEventDate(asset.history[0].occurredAt)}
                                {asset.history[0].diagnosis
                                  ? ` — ${asset.history[0].diagnosis}`
                                  : ""}
                                {asset.history[0].recommendation
                                  ? ` · Next: ${asset.history[0].recommendation}`
                                  : ""}
                              </p>
                            ) : (
                              <p className="mt-1 text-xs text-muted-foreground">
                                No service history yet.
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          {passportEnabled && job.status !== "completed" && job.status !== "cancelled" ? (
            <Card className="p-5">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="size-5" />
                <h2 className="text-xl font-semibold">Serviced assets</h2>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick what you worked on before completing. Every entry needs a
                service type and an explicit next-care choice.
              </p>
              <div className="mt-4 space-y-3">
                {knownAssets.map((asset) => {
                  const state = existingCloseouts[asset.id];
                  const selected = Boolean(state?.selected);
                  return (
                    <div key={asset.id} className="rounded-lg border border-border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">{asset.displayName}</p>
                          <p className="text-xs text-muted-foreground">
                            {asset.propertyLabel} · {asset.location}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={selected ? "default" : "outline"}
                          onClick={() =>
                            setExistingCloseouts((prev) => ({
                              ...prev,
                              [asset.id]: {
                                selected: !selected,
                                serviceType:
                                  prev[asset.id]?.serviceType ??
                                  (item?.title || booking?.inputSummary || ""),
                                nextCare: prev[asset.id]?.nextCare ?? "",
                                customDate: prev[asset.id]?.customDate ?? "",
                              },
                            }))
                          }
                        >
                          {selected ? "Serviced" : "Mark serviced"}
                        </Button>
                      </div>
                      {selected && state ? (
                        <CloseoutFields
                          idPrefix={`existing-${asset.id}`}
                          serviceType={state.serviceType}
                          nextCare={state.nextCare}
                          customDate={state.customDate}
                          onChange={(patch) =>
                            setExistingCloseouts((prev) => ({
                              ...prev,
                              [asset.id]: { ...prev[asset.id]!, ...patch },
                            }))
                          }
                        />
                      ) : null}
                    </div>
                  );
                })}

                {newAssets.map((draft, index) => (
                  <div key={index} className="rounded-lg border border-dashed border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">New asset</p>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setNewAssets((prev) => prev.filter((_, i) => i !== index))
                        }
                      >
                        <Trash2 className="size-4" />
                        Remove
                      </Button>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      <select
                        aria-label="Asset category"
                        className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
                        value={draft.category}
                        onChange={(event) =>
                          setNewAssets((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? { ...row, category: event.target.value as AssetCategory }
                                : row
                            )
                          )
                        }
                      >
                        {ASSET_CATEGORIES.map((category) => (
                          <option key={category.value} value={category.value}>
                            {category.label}
                          </option>
                        ))}
                      </select>
                      <Input
                        aria-label="Asset name"
                        placeholder="e.g. Master bedroom AC"
                        value={draft.displayName}
                        onChange={(event) =>
                          setNewAssets((prev) =>
                            prev.map((row, i) =>
                              i === index ? { ...row, displayName: event.target.value } : row
                            )
                          )
                        }
                      />
                      <Input
                        aria-label="Asset location"
                        placeholder="Room / location"
                        value={draft.location}
                        onChange={(event) =>
                          setNewAssets((prev) =>
                            prev.map((row, i) =>
                              i === index ? { ...row, location: event.target.value } : row
                            )
                          )
                        }
                      />
                    </div>
                    <CloseoutFields
                      idPrefix={`new-${index}`}
                      serviceType={draft.serviceType}
                      nextCare={draft.nextCare}
                      customDate={draft.customDate}
                      onChange={(patch) =>
                        setNewAssets((prev) =>
                          prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
                        )
                      }
                    />
                  </div>
                ))}

                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setNewAssets((prev) => [
                      ...prev,
                      {
                        category: "hvac_ac_unit",
                        displayName: "",
                        location: "",
                        serviceType: item?.title || booking?.inputSummary || "",
                        nextCare: "",
                        customDate: "",
                      },
                    ])
                  }
                >
                  <Plus />
                  Add asset
                </Button>

                {activeEntries.length > 0 ? (
                  <div className="space-y-2">
                    <Label htmlFor="closeout-summary" className="text-xs">
                      Completion summary (kept as service evidence)
                    </Label>
                    <Textarea
                      id="closeout-summary"
                      value={closeoutSummary}
                      onChange={(event) => setCloseoutSummary(event.target.value)}
                      placeholder="What was done, condition found, parts used…"
                    />
                  </div>
                ) : null}
                {closeoutBlocked ? (
                  <p className="rounded-lg bg-muted/40 p-3 text-xs leading-5 text-muted-foreground">
                    Before completing: every serviced asset needs a service
                    type and an explicit next-care choice (default cadence,
                    custom date, or no follow-up)
                    {closeoutNeedsSummary ? ", plus a completion summary" : ""}.
                  </p>
                ) : null}
              </div>
            </Card>
          ) : null}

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

function CloseoutFields({
  idPrefix,
  serviceType,
  nextCare,
  customDate,
  onChange,
}: {
  idPrefix: string;
  serviceType: string;
  nextCare: NextCareState;
  customDate: string;
  onChange: (patch: Partial<Pick<ExistingCloseoutState, "serviceType" | "nextCare" | "customDate">>) => void;
}) {
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-3">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-service`} className="text-xs">
          Service performed
        </Label>
        <Input
          id={`${idPrefix}-service`}
          value={serviceType}
          onChange={(event) => onChange({ serviceType: event.target.value })}
          placeholder="e.g. AC deep clean"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-care`} className="text-xs">
          Next care
        </Label>
        <select
          id={`${idPrefix}-care`}
          className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
          value={nextCare}
          onChange={(event) => onChange({ nextCare: event.target.value as NextCareState })}
        >
          <option value="" disabled>
            Choose next care…
          </option>
          <option value="default">Default cadence</option>
          <option value="custom_date">Custom date</option>
          <option value="no_follow_up">No follow-up</option>
        </select>
      </div>
      {nextCare === "custom_date" ? (
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-date`} className="text-xs">
            Due date
          </Label>
          <Input
            id={`${idPrefix}-date`}
            type="date"
            value={customDate}
            onChange={(event) => onChange({ customDate: event.target.value })}
          />
        </div>
      ) : null}
    </div>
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
