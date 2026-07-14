"use client";

import { type FormEvent, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Bell,
  Minus,
  Plus,
  Repeat,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { useMutation, useQuery } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../convex/_generated/api";
import type { Attribution } from "@/lib/attribution";
import type { Place, ServiceItem } from "@/lib/demo-data";
import {
  CADENCE_LABELS,
  calculateBookingQuote,
  formatCurrency,
  formatDuration,
  generateDateOptions,
  serviceCycleLabel,
  type ArrivalWindow,
  type BookingInput,
  type Cadence,
} from "@/lib/booking";

type LeadChannel = "phone" | "line" | "facebook" | "email";

const DEFAULT_ARRIVAL_WINDOWS: ArrivalWindow[] = [
  { start: "09:00", end: "12:00", label: "Morning 09:00–12:00" },
  { start: "13:00", end: "16:00", label: "Afternoon 13:00–16:00" },
  { start: "16:00", end: "19:00", label: "Evening 16:00–19:00" },
];

const DEFAULT_AVAILABILITY = {
  weekdays: [1, 2, 3, 4, 5, 6],
  arrivalWindows: DEFAULT_ARRIVAL_WINDOWS,
  leadTimeDays: 1,
  horizonDays: 14,
};

type SubmitState = "idle" | "saving" | "confirmed" | "requested" | "error";

export function BookingPanel({
  place,
  bookableItems,
  convexReady,
  attribution,
  bookAgainToken,
}: {
  place: Place;
  bookableItems: ServiceItem[];
  convexReady: boolean;
  attribution?: Attribution;
  bookAgainToken?: string;
}) {
  const createBooking = useMutation(api.marketplace.createBooking);

  // Empty until the visitor picks a service; the effective selection below
  // falls back to the Book Again context or the first bookable item.
  const [pickedItemId, setPickedItemId] = useState("");

  // Book Again arrivals preselect the service the reminder was about, so the
  // conversion matches the care plan's original work by default. The customer
  // may still change time/address (or the service) freely.
  const bookAgainDetail = useQuery(
    api.marketplace.getBookAgainByToken,
    convexReady && bookAgainToken ? { token: bookAgainToken } : "skip"
  ) as { booking?: { itemId?: string } | null; item?: { _id?: string } | null } | null | undefined;
  const bookAgainItemId =
    (bookAgainDetail?.booking?.itemId as string | undefined) ??
    (bookAgainDetail?.item?._id as string | undefined);

  const selectedItemId =
    pickedItemId ||
    (bookAgainItemId && bookableItems.some((item) => item._id === bookAgainItemId)
      ? bookAgainItemId
      : (bookableItems[0]?._id ?? bookableItems[0]?.title ?? ""));

  const selectedItem = useMemo(() => {
    return (
      bookableItems.find(
        (item) => (item._id ?? item.title) === selectedItemId
      ) ?? bookableItems[0]
    );
  }, [bookableItems, selectedItemId]);

  const config = selectedItem?.booking;

  const [unitTypeKey, setUnitTypeKey] = useState(
    () => config?.unitTypes?.[0]?.key ?? ""
  );
  const [unitCount, setUnitCount] = useState(1);
  const [bedrooms, setBedrooms] = useState(1);
  const [bathrooms, setBathrooms] = useState(1);
  const [addOnKeys, setAddOnKeys] = useState<string[]>([]);
  const [channel, setChannel] = useState<LeadChannel>("line");
  const [cadence, setCadence] = useState<Cadence>("one_off");
  const [dateValue, setDateValue] = useState("");
  const [windowLabel, setWindowLabel] = useState("");
  const [status, setStatus] = useState<SubmitState>("idle");
  const [bookingRef, setBookingRef] = useState<string | null>(null);
  const formId = "booking-form";

  const availability = place.availability ?? DEFAULT_AVAILABILITY;
  const dateOptions = useMemo(
    () => generateDateOptions(availability),
    [availability]
  );

  const input: BookingInput = {
    unitTypeKey,
    unitCount,
    bedrooms,
    bathrooms,
    addOnKeys,
  };

  const quote = config
    ? calculateBookingQuote(config, input)
    : null;

  if (!selectedItem || !config || !quote) return null;

  const isInstant = config.bookingModel === "instant";
  const arrivalWindows =
    availability.arrivalWindows.length > 0
      ? availability.arrivalWindows
      : DEFAULT_ARRIVAL_WINDOWS;
  const selectedWindow =
    arrivalWindows.find((window) => window.label === windowLabel) ??
    arrivalWindows[0];

  function resetItem(nextId: string) {
    setPickedItemId(nextId);
    const next = bookableItems.find(
      (item) => (item._id ?? item.title) === nextId
    );
    setUnitTypeKey(next?.booking?.unitTypes?.[0]?.key ?? "");
    setUnitCount(1);
    setBedrooms(1);
    setBathrooms(1);
    setAddOnKeys([]);
    setCadence("one_off");
    setStatus("idle");
  }

  function toggleAddOn(key: string) {
    setAddOnKeys((keys) =>
      keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]
    );
    setStatus("idle");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config || !quote) return;

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    if (!dateValue) {
      setStatus("error");
      return;
    }

    // Demo mode: no Convex backend, so confirm locally without persistence.
    if (!convexReady || !place._id || !selectedItem._id) {
      setBookingRef(null);
      setStatus(isInstant ? "confirmed" : "requested");
      return;
    }

    setStatus("saving");
    try {
      const result = await createBooking({
        placeId: place._id as never,
        itemId: selectedItem._id as never,
        customerName: String(form.get("customerName") || ""),
        customerContact: String(form.get("customerContact") || ""),
        contactChannel: channel,
        addressNotes: String(form.get("addressNotes") || ""),
        scheduledDate: dateValue,
        arrivalWindowStart: selectedWindow.start,
        arrivalWindowEnd: selectedWindow.end,
        arrivalWindowLabel: selectedWindow.label,
        bookingInput: input,
        recurrence: cadence,
        ...(attribution ? { attribution } : {}),
        ...(bookAgainToken ? { bookAgainToken } : {}),
      });
      setBookingRef(result.bookingId as string);
      setStatus(result.status === "confirmed" ? "confirmed" : "requested");
    } catch {
      setStatus("error");
    }
  }

  return (
    <>
    <Card className="h-fit p-5">
      <div className="flex items-center gap-2">
        <CalendarClock className="size-5" />
        <h2 className="text-xl font-semibold">Book a visit</h2>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Badge variant={isInstant ? "default" : "secondary"} className="gap-1">
          {isInstant ? <Zap className="size-3" /> : <Clock className="size-3" />}
          {isInstant ? "Instant book" : "Request to book"}
        </Badge>
        {config.recurringEnabled ? (
          <Badge variant="outline" className="gap-1">
            <Repeat className="size-3" />
            {serviceCycleLabel(config.serviceIntervalMonths)}
          </Badge>
        ) : null}
        {config.warrantyLabel ? (
          <Badge variant="outline" className="gap-1">
            <ShieldCheck className="size-3" />
            {config.warrantyLabel}
          </Badge>
        ) : null}
      </div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        {isInstant
          ? "Pick your options and a slot — the booking is confirmed instantly, no waiting for a reply."
          : "Tell us your scope and preferred slot — the merchant confirms the price and time before it's locked."}
      </p>

      <form id={formId} onSubmit={onSubmit} className="mt-5 space-y-5 pb-2">
        <StepHeader
          step="1"
          title="Service and scope"
          description="Choose the work details that affect price and time."
        />
        {/* Service / tier selector */}
        {bookableItems.length > 1 ? (
          <div className="space-y-2">
            <Label>Service</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {bookableItems.map((item) => {
                const id = item._id ?? item.title;
                const active = id === (selectedItem._id ?? selectedItem.title);
                return (
                  <Button
                    key={id}
                    type="button"
                    variant={active ? "default" : "outline"}
                    className="h-auto justify-start px-3 py-2 text-left"
                    onClick={() => resetItem(id)}
                  >
                    <span className="flex flex-col">
                      <span className="font-medium">{item.title}</span>
                      <span className="text-xs opacity-80">
                        {item.priceLabel}
                      </span>
                    </span>
                  </Button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Per-unit inputs (AC cleaning) */}
        {config.priceUnit === "per_unit" ? (
          <div className="space-y-3">
            {config.unitTypes && config.unitTypes.length > 0 ? (
              <div className="space-y-2">
                <Label>Unit type</Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {config.unitTypes.map((type) => (
                    <Button
                      key={type.key}
                      type="button"
                      variant={unitTypeKey === type.key ? "default" : "outline"}
                      onClick={() => {
                        setUnitTypeKey(type.key);
                        setStatus("idle");
                      }}
                    >
                      {type.label}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
            <Stepper
              label="How many units?"
              value={unitCount}
              min={config.minUnits ?? 1}
              onChange={(next) => {
                setUnitCount(next);
                setStatus("idle");
              }}
            />
          </div>
        ) : null}

        {/* Per-room inputs (cleaning) */}
        {config.priceUnit === "per_room" ? (
          <div className="grid grid-cols-2 gap-3">
            <Stepper
              label="Bedrooms"
              value={bedrooms}
              min={0}
              onChange={(next) => {
                setBedrooms(next);
                setStatus("idle");
              }}
            />
            <Stepper
              label="Bathrooms"
              value={bathrooms}
              min={0}
              onChange={(next) => {
                setBathrooms(next);
                setStatus("idle");
              }}
            />
          </div>
        ) : null}

        {/* Add-ons */}
        {config.addOns && config.addOns.length > 0 ? (
          <div className="space-y-2">
            <Label>Add-ons</Label>
            <div className="flex flex-wrap gap-2">
              {config.addOns.map((addOn) => {
                const active = addOnKeys.includes(addOn.key);
                return (
                  <Button
                    key={addOn.key}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    onClick={() => toggleAddOn(addOn.key)}
                  >
                    {active ? <CheckCircle2 /> : <Plus />}
                    {addOn.label} +{formatCurrency(addOn.price, quote.currency)}
                  </Button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Live price + duration */}
        <div className="rounded-lg bg-muted/50 p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Sparkles className="size-4" />
            Estimate
          </div>
          <div className="mt-3 space-y-1.5">
            {quote.lines.map((line, index) => (
              <div
                key={`${line.label}-${index}`}
                className="flex items-center justify-between text-sm text-muted-foreground"
              >
                <span>{line.label}</span>
                <span>{formatCurrency(line.amount, quote.currency)}</span>
              </div>
            ))}
          </div>
          <Separator className="my-3" />
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              {isInstant ? "Total" : "Estimated total"}
            </span>
            <span className="text-lg font-semibold">
              {formatCurrency(quote.total, quote.currency)}
            </span>
          </div>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            <Clock className="size-3" />
            Approx. {formatDuration(quote.durationMinutes)} on site
            {!isInstant ? " · final price confirmed by merchant" : ""}
          </p>
        </div>

        <StepHeader
          step="2"
          title="Schedule"
          description="Pick a date and arrival window the merchant can honor."
        />

        {/* Date selection */}
        <div className="space-y-2">
          <Label>Pick a date</Label>
          {dateOptions.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {dateOptions.slice(0, 8).map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant={dateValue === option.value ? "default" : "outline"}
                  onClick={() => {
                    setDateValue(option.value);
                    setStatus("idle");
                  }}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No open dates in the current window.
            </p>
          )}
        </div>

        {/* Arrival window */}
        <div className="space-y-2">
          <Label>Arrival window</Label>
          <div className="grid gap-2">
            {arrivalWindows.map((window) => (
              <Button
                key={window.label}
                type="button"
                variant={
                  (windowLabel || arrivalWindows[0].label) === window.label
                    ? "default"
                    : "outline"
                }
                className="justify-start"
                onClick={() => {
                  setWindowLabel(window.label);
                  setStatus("idle");
                }}
              >
                {window.label}
              </Button>
            ))}
          </div>
        </div>

        {/* Recurring cadence */}
        {config.recurringEnabled ? (
          <div className="space-y-2">
            <Label>Frequency</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(CADENCE_LABELS) as Cadence[]).map((value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={cadence === value ? "default" : "outline"}
                  onClick={() => {
                    setCadence(value);
                    setStatus("idle");
                  }}
                >
                  {CADENCE_LABELS[value]}
                </Button>
              ))}
            </div>
          </div>
        ) : null}

        <Separator />

        <StepHeader
          step="3"
          title="Contact and access"
          description="Tell the team how to reach you and get into the property."
        />

        {/* Customer details */}
        <div className="space-y-2">
          <Label htmlFor="customerName">Name</Label>
          <Input id="customerName" name="customerName" placeholder="Your name" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="customerContact">Contact</Label>
          <Input
            id="customerContact"
            name="customerContact"
            placeholder="LINE ID, phone, or email"
            required
          />
        </div>
        <div className="space-y-2">
          <Label>Preferred channel</Label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(["line", "phone", "facebook", "email"] as LeadChannel[]).map(
              (value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={channel === value ? "default" : "outline"}
                  onClick={() => setChannel(value)}
                >
                  {value}
                </Button>
              )
            )}
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="addressNotes">Address & access notes</Label>
          <Textarea
            id="addressNotes"
            name="addressNotes"
            placeholder="Unit/floor, gate or parking, keys or reception, pets..."
            rows={3}
          />
        </div>

        <Button
          type="submit"
          className="w-full"
          disabled={status === "saving" || !dateValue}
        >
          {status === "saving"
            ? "Saving..."
            : isInstant
              ? `Confirm booking · ${formatCurrency(quote.total, quote.currency)}`
              : `Request booking · ${formatCurrency(quote.total, quote.currency)}`}
        </Button>

        <p className="rounded-lg bg-muted/40 p-3 text-xs leading-5 text-muted-foreground">
          {isInstant
            ? "This service confirms immediately. You will still receive reminders before the visit."
            : "This request needs merchant approval. The merchant may confirm, call, or propose another slot before dispatch."}
        </p>

        {!dateValue ? (
          <p className="text-xs text-muted-foreground">
            Pick a date to continue.
          </p>
        ) : null}

        {!convexReady ? (
          <p className="text-xs text-muted-foreground">
            Demo mode: Convex is not configured, so bookings are previewed but not
            saved. Run `pnpm exec convex dev --once` to enable real bookings.
          </p>
        ) : null}

        {status === "confirmed" || status === "requested" ? (
          <ConfirmationNextSteps
            status={status}
            dateValue={dateValue}
            windowLabel={selectedWindow.label}
            convexReady={convexReady}
            isInstant={isInstant}
            bookingRef={bookingRef}
            place={place}
            serviceTitle={selectedItem.title}
            total={formatCurrency(quote.total, quote.currency)}
          />
        ) : null}
        {status === "error" ? (
          <p className="text-sm text-destructive">
            Could not complete the booking. Please try again.
          </p>
        ) : null}
      </form>
    </Card>
    <StickyMobileSummary
      formId={formId}
      serviceTitle={selectedItem.title}
      dateValue={dateValue}
      windowLabel={selectedWindow.label}
      total={formatCurrency(quote.total, quote.currency)}
      isInstant={isInstant}
      status={status}
    />
    </>
  );
}

function StickyMobileSummary({
  formId,
  serviceTitle,
  dateValue,
  windowLabel,
  total,
  isInstant,
  status,
}: {
  formId: string;
  serviceTitle: string;
  dateValue: string;
  windowLabel: string;
  total: string;
  isInstant: boolean;
  status: SubmitState;
}) {
  // Only show once a date is picked and before a confirmation is shown, so the
  // long mobile form keeps the key decision info + CTA in view.
  if (!dateValue || status === "confirmed" || status === "requested") return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 p-3 shadow-[0_-2px_10px_rgba(0,0,0,0.06)] backdrop-blur lg:hidden">
      <div className="mx-auto flex max-w-3xl items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{serviceTitle}</p>
          <p className="truncate text-xs text-muted-foreground">
            {dateValue} · {windowLabel} · {total}
          </p>
        </div>
        <Button type="submit" form={formId} disabled={status === "saving"}>
          {status === "saving"
            ? "Saving..."
            : isInstant
              ? "Confirm"
              : "Request"}
        </Button>
      </div>
    </div>
  );
}

function ConfirmationNextSteps({
  status,
  dateValue,
  windowLabel,
  convexReady,
  isInstant,
  bookingRef,
  place,
  serviceTitle,
  total,
}: {
  status: "confirmed" | "requested";
  dateValue: string;
  windowLabel: string;
  convexReady: boolean;
  isInstant: boolean;
  bookingRef: string | null;
  place: Place;
  serviceTitle: string;
  total: string;
}) {
  const tone =
    status === "confirmed"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : "border-amber-200 bg-amber-50 text-amber-700";
  const shortRef = bookingRef ? bookingRef.slice(-6).toUpperCase() : "PREVIEW";

  return (
    <div className={`rounded-lg border p-4 text-sm ${tone}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-medium">
          {status === "confirmed" ? (
            <CheckCircle2 className="size-4" />
          ) : (
            <Clock className="size-4" />
          )}
          {status === "confirmed" ? "Booking confirmed" : "Request sent"}
        </p>
        <Badge variant="secondary">#{shortRef}</Badge>
      </div>
      <p className="mt-2 leading-6">
        {serviceTitle} · {total}
      </p>
      <p className="leading-6">
        {dateValue} · {windowLabel}
        {convexReady ? " · saved" : " · demo preview"}
      </p>
      <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
        <span className="rounded-md bg-background/70 px-2 py-1">
          {isInstant ? "Confirmed now" : "Merchant approval"}
        </span>
        <span className="rounded-md bg-background/70 px-2 py-1">
          T-24h reminder
        </span>
        <span className="rounded-md bg-background/70 px-2 py-1">
          <Bell className="mr-1 inline size-3" />
          Final reminder
        </span>
      </div>
      <p className="mt-3 text-xs">
        Save reference <strong>#{shortRef}</strong>
        {isInstant
          ? ". You'll get reminders before the visit."
          : `. ${place.name} will confirm the final price and time.`}
      </p>
    </div>
  );
}

function StepHeader({
  step,
  title,
  description,
}: {
  step: string;
  title: string;
  description: string;
}) {
  return (
    <div className="flex gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
        {step}
      </span>
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {description}
        </p>
      </div>
    </div>
  );
}

function Stepper({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`Decrease ${label}`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
        >
          <Minus />
        </Button>
        <Input
          type="number"
          inputMode="numeric"
          className="w-16 text-center"
          value={value}
          min={min}
          aria-label={label}
          onChange={(event) => {
            const next = Number(event.target.value);
            onChange(Number.isFinite(next) ? Math.max(min, Math.floor(next)) : min);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`Increase ${label}`}
          onClick={() => onChange(value + 1)}
        >
          <Plus />
        </Button>
      </div>
    </div>
  );
}
