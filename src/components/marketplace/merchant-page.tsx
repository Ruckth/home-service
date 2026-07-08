"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  ImagePlus,
  Repeat,
  ShieldCheck,
  Store,
  Zap,
} from "lucide-react";
import { useMutation } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { UploadThingImageField } from "@/components/marketplace/uploadthing-image-field";
import { ImageDescriptionCard } from "@/components/marketplace/image-description-card";
import { api } from "../../../convex/_generated/api";

type MerchantForm = {
  placeName: string;
  tagline: string;
  city: string;
  area: string;
  phone: string;
  lineUrl: string;
  facebookUrl: string;
  placeDescription: string;
  coverImageUrl: string;
  galleryImageUrls: string;
  itemTitle: string;
  category: string;
  priceLabel: string;
  itemDescription: string;
  itemImageUrl: string;
  bookingModel: string;
  pricePath: string;
  priceUnit: string;
  basePrice: string;
  durationMinutes: string;
  serviceIntervalMonths: string;
  warrantyLabel: string;
  checklistText: string;
};

const initialForm: MerchantForm = {
  placeName: "",
  tagline: "",
  city: "",
  area: "",
  phone: "",
  lineUrl: "",
  facebookUrl: "",
  placeDescription: "",
  coverImageUrl: "",
  galleryImageUrls: "",
  itemTitle: "",
  category: "",
  priceLabel: "",
  itemDescription: "",
  itemImageUrl: "",
  bookingModel: "quote",
  pricePath: "fixed_price",
  priceUnit: "flat",
  basePrice: "",
  durationMinutes: "",
  serviceIntervalMonths: "",
  warrantyLabel: "",
  checklistText: "",
};

const previewFallbackImage =
  "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=900&q=80";

const steps = [
  { id: "profile", title: "Profile", helper: "Who you are and how to reach you." },
  { id: "media", title: "Media", helper: "Cover and gallery images." },
  { id: "service", title: "Service", helper: "The first thing you sell." },
  { id: "booking", title: "Booking", helper: "How customers buy it." },
  { id: "ops", title: "Operations", helper: "Warranty, cycle, checklist." },
  { id: "preview", title: "Preview", helper: "Review and publish." },
] as const;

// Fields that must be present before publishing, mapped to the step that owns
// them so validation can jump the merchant back to the right section.
const requiredByStep: Record<number, Array<keyof MerchantForm>> = {
  0: ["placeName", "tagline", "city", "area", "placeDescription"],
  2: ["itemTitle", "category", "priceLabel", "itemDescription"],
};

export function MerchantPage() {
  const convexReady = useConvexReady();
  const createMerchantPost = useMutation(api.marketplace.createMerchantPost);
  const [form, setForm] = useState<MerchantForm>(initialForm);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [slug, setSlug] = useState<string | null>(null);

  const isBookable =
    form.bookingModel === "instant" || form.bookingModel === "request";

  function set<K extends keyof MerchantForm>(key: K, value: MerchantForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setStatus("idle");
  }

  function firstIncompleteStep(): number | null {
    for (const [stepIndex, keys] of Object.entries(requiredByStep)) {
      const missing = keys.some((key) => !form[key].trim());
      if (missing) return Number(stepIndex);
    }
    return null;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!convexReady) return;

    const incomplete = firstIncompleteStep();
    if (incomplete !== null) {
      setStep(incomplete);
      setStatus("error");
      setErrorMessage("Complete the required fields in this section first.");
      return;
    }

    const galleryImageUrls = form.galleryImageUrls
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);

    setStatus("saving");
    setErrorMessage(null);
    try {
      const result = await createMerchantPost({
        placeName: form.placeName,
        tagline: form.tagline,
        placeDescription: form.placeDescription,
        city: form.city,
        area: form.area,
        ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
        ...(form.lineUrl.trim() ? { lineUrl: form.lineUrl.trim() } : {}),
        ...(form.facebookUrl.trim() ? { facebookUrl: form.facebookUrl.trim() } : {}),
        ...(form.coverImageUrl.trim()
          ? { coverImageUrl: form.coverImageUrl.trim() }
          : {}),
        galleryImageUrls,
        itemTitle: form.itemTitle,
        itemDescription: form.itemDescription,
        category: form.category,
        priceLabel: form.priceLabel,
        ...(form.itemImageUrl.trim()
          ? { itemImageUrl: form.itemImageUrl.trim() }
          : {}),
        ...(isBookable
          ? {
              bookingModel: form.bookingModel as "instant" | "request",
              pricePath: form.pricePath as
                | "fixed_price"
                | "estimate_range"
                | "site_assessment_required"
                | "emergency_callout",
              priceUnit: form.priceUnit as
                | "flat"
                | "per_unit"
                | "per_room"
                | "per_sqft"
                | "per_hour",
              ...(optionalNumber(form.basePrice) !== undefined
                ? { basePrice: optionalNumber(form.basePrice) }
                : {}),
              ...(optionalNumber(form.durationMinutes) !== undefined
                ? { durationMinutes: optionalNumber(form.durationMinutes) }
                : {}),
              ...(optionalNumber(form.serviceIntervalMonths) !== undefined
                ? { serviceIntervalMonths: optionalNumber(form.serviceIntervalMonths) }
                : {}),
              ...(form.warrantyLabel.trim()
                ? { warrantyLabel: form.warrantyLabel.trim() }
                : {}),
              ...(form.checklistText.trim()
                ? { checklistText: form.checklistText.trim() }
                : {}),
            }
          : {}),
      });
      setSlug(result.slug);
      setStatus("saved");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not publish this post.";
      setErrorMessage(message);
      setStatus("error");
    }
  }

  const isLastStep = step === steps.length - 1;

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6">
        <nav className="mb-6 flex items-center justify-between">
          <Button asChild variant="ghost">
            <Link href="/">
              <ArrowLeft />
              Catalog
            </Link>
          </Button>
          <Badge variant="outline">Open merchant posting</Badge>
        </nav>

        <div className="mb-6">
          <Badge variant="secondary" className="mb-3 gap-1">
            <Store className="size-3" />
            Merchant setup
          </Badge>
          <h1 className="text-3xl font-semibold leading-tight sm:text-4xl">
            Set up your place in clear steps.
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            Each section feeds the public page, booking panel, technician
            checklist, and retention reminders. Preview the customer card before
            you publish.
          </p>
        </div>

        <Stepper current={step} onSelect={setStep} />

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <Card className="p-5">
            <form onSubmit={onSubmit} className="space-y-5">
              <StepSection active={step === 0} title="Merchant profile">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Place name"
                    value={form.placeName}
                    onChange={(v) => set("placeName", v)}
                    placeholder="Bangkok Home Fix"
                  />
                  <TextField
                    label="Tagline"
                    value={form.tagline}
                    onChange={(v) => set("tagline", v)}
                    placeholder="Fast condo repairs"
                  />
                  <TextField
                    label="City"
                    value={form.city}
                    onChange={(v) => set("city", v)}
                    placeholder="Bangkok"
                  />
                  <TextField
                    label="Service area"
                    value={form.area}
                    onChange={(v) => set("area", v)}
                    placeholder="Sukhumvit, Sathorn"
                  />
                  <TextField
                    label="Phone"
                    value={form.phone}
                    onChange={(v) => set("phone", v)}
                    placeholder="089-555-0101"
                  />
                  <TextField
                    label="LINE URL"
                    value={form.lineUrl}
                    onChange={(v) => set("lineUrl", v)}
                    placeholder="https://line.me/..."
                  />
                  <TextField
                    label="Facebook URL"
                    value={form.facebookUrl}
                    onChange={(v) => set("facebookUrl", v)}
                    placeholder="https://facebook.com/..."
                  />
                </div>
                <TextAreaField
                  label="Place description"
                  value={form.placeDescription}
                  onChange={(v) => set("placeDescription", v)}
                  placeholder="Explain what customers can buy, where you serve, and why they can trust you."
                />
              </StepSection>

              <StepSection active={step === 1} title="Images">
                <UploadThingImageField
                  name="coverImageUrl"
                  label="Cover image"
                  helpText="Used as the hero image for the place page."
                  onValueChange={(v) => set("coverImageUrl", v)}
                />
                <UploadThingImageField
                  name="galleryImageUrls"
                  label="Gallery images"
                  mode="multiple"
                  placeholder="Comma-separated image URLs"
                  onValueChange={(v) => set("galleryImageUrls", v)}
                />
              </StepSection>

              <StepSection active={step === 2} title="First service or item">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Service title"
                    value={form.itemTitle}
                    onChange={(v) => set("itemTitle", v)}
                    placeholder="AC deep clean"
                  />
                  <TextField
                    label="Category"
                    value={form.category}
                    onChange={(v) => set("category", v)}
                    placeholder="Air conditioning"
                  />
                  <TextField
                    label="Price label"
                    value={form.priceLabel}
                    onChange={(v) => set("priceLabel", v)}
                    placeholder="From THB 700"
                  />
                </div>
                <TextAreaField
                  label="Service description"
                  value={form.itemDescription}
                  onChange={(v) => set("itemDescription", v)}
                  placeholder="Describe the offer, what's included, and what the customer should send for a quote."
                />
                <UploadThingImageField
                  name="itemImageUrl"
                  label="Service image"
                  helpText="Used in the catalog card for this offer."
                  onValueChange={(v) => set("itemImageUrl", v)}
                />
              </StepSection>

              <StepSection active={step === 3} title="Sales and booking model">
                <div className="grid gap-4 sm:grid-cols-2">
                  <SelectField
                    label="Sales flow"
                    value={form.bookingModel}
                    onChange={(v) => set("bookingModel", v)}
                    options={[
                      ["quote", "Quote required"],
                      ["instant", "Instant booking"],
                      ["request", "Merchant approval"],
                    ]}
                  />
                  <SelectField
                    label="Price path"
                    value={form.pricePath}
                    onChange={(v) => set("pricePath", v)}
                    options={[
                      ["fixed_price", "Fixed price"],
                      ["estimate_range", "Estimate range"],
                      ["site_assessment_required", "Site assessment"],
                      ["emergency_callout", "Emergency callout"],
                    ]}
                  />
                  <SelectField
                    label="Price unit"
                    value={form.priceUnit}
                    onChange={(v) => set("priceUnit", v)}
                    options={[
                      ["flat", "Flat"],
                      ["per_unit", "Per unit"],
                      ["per_room", "Per room"],
                      ["per_sqft", "Per sqft"],
                      ["per_hour", "Per hour"],
                    ]}
                  />
                  <TextField
                    label="Base price"
                    value={form.basePrice}
                    onChange={(v) => set("basePrice", v)}
                    placeholder="700"
                    type="number"
                  />
                  <TextField
                    label="Duration minutes"
                    value={form.durationMinutes}
                    onChange={(v) => set("durationMinutes", v)}
                    placeholder="90"
                    type="number"
                  />
                </div>
                {!isBookable ? (
                  <p className="rounded-lg bg-muted/40 p-3 text-xs leading-5 text-muted-foreground">
                    Quote-required services skip instant/approval booking. Price
                    unit and base price are used once you switch to instant or
                    merchant approval.
                  </p>
                ) : null}
              </StepSection>

              <StepSection active={step === 4} title="Operations metadata">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Repeat cycle months"
                    value={form.serviceIntervalMonths}
                    onChange={(v) => set("serviceIntervalMonths", v)}
                    placeholder="6"
                    type="number"
                  />
                  <TextField
                    label="Warranty label"
                    value={form.warrantyLabel}
                    onChange={(v) => set("warrantyLabel", v)}
                    placeholder="14-day airflow follow-up"
                  />
                </div>
                <TextAreaField
                  label="Technician checklist"
                  value={form.checklistText}
                  onChange={(v) => set("checklistText", v)}
                  placeholder={"Protect floor and wall area\nTake before photos\nComplete work\nTake after photos"}
                />
              </StepSection>

              <StepSection active={step === 5} title="Review and publish">
                <p className="text-sm text-muted-foreground">
                  Check the live preview on the right. When it looks right,
                  publish to create the public place page and first service.
                </p>
                <div className="lg:hidden">
                  <PreviewCard form={form} />
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={!convexReady || status === "saving"}
                >
                  {status === "saving" ? "Publishing..." : "Publish place and service"}
                </Button>
                {!convexReady ? (
                  <p className="text-xs text-muted-foreground">
                    Convex is not configured yet. Run `pnpm exec convex dev` to
                    enable posting.
                  </p>
                ) : null}
                {status === "saved" && slug ? (
                  <p className="flex items-center gap-2 text-sm text-emerald-600">
                    <CheckCircle2 className="size-4" />
                    Published.{" "}
                    <Link href={`/places/${slug}`} className="underline">
                      Open page
                    </Link>
                  </p>
                ) : null}
                {status === "error" ? (
                  <p className="text-sm text-destructive">
                    {errorMessage || "Could not publish this post."}
                  </p>
                ) : null}
              </StepSection>

              <StepNav
                step={step}
                total={steps.length}
                onBack={() => setStep((s) => Math.max(0, s - 1))}
                onNext={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
                hideNext={isLastStep}
              />
              {status === "error" && !isLastStep ? (
                <p className="text-sm text-destructive">
                  {errorMessage || "Please review the highlighted section."}
                </p>
              ) : null}
            </form>
          </Card>

          <div className="hidden lg:block">
            <div className="sticky top-6 space-y-4">
              <div>
                <p className="text-sm font-medium">Live customer preview</p>
                <p className="text-xs text-muted-foreground">
                  This is how your first service card appears in the catalog.
                </p>
              </div>
              <PreviewCard form={form} />
              <SetupChecklist form={form} />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function Stepper({
  current,
  onSelect,
}: {
  current: number;
  onSelect: (index: number) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {steps.map((s, index) => {
        const state =
          index === current ? "current" : index < current ? "done" : "todo";
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onSelect(index)}
            className={`rounded-lg border p-2 text-left text-xs transition-colors ${
              state === "current"
                ? "border-primary bg-primary/5"
                : "border-border hover:bg-muted/50"
            }`}
          >
            <span className="flex items-center gap-2">
              <span
                className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                  state === "todo"
                    ? "bg-muted text-muted-foreground"
                    : "bg-primary text-primary-foreground"
                }`}
              >
                {state === "done" ? <CheckCircle2 className="size-3" /> : index + 1}
              </span>
              <span className="font-medium">{s.title}</span>
            </span>
            <span className="mt-1 hidden text-muted-foreground sm:block">
              {s.helper}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function StepSection({
  active,
  title,
  children,
}: {
  active: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className={active ? "space-y-4" : "hidden"} aria-hidden={!active}>
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </div>
  );
}

function StepNav({
  step,
  total,
  onBack,
  onNext,
  hideNext,
}: {
  step: number;
  total: number;
  onBack: () => void;
  onNext: () => void;
  hideNext: boolean;
}) {
  return (
    <div className="flex items-center justify-between border-t border-border pt-4">
      <Button type="button" variant="ghost" onClick={onBack} disabled={step === 0}>
        <ArrowLeft />
        Back
      </Button>
      <span className="text-xs text-muted-foreground">
        Step {step + 1} of {total}
      </span>
      {hideNext ? (
        <span className="w-20" />
      ) : (
        <Button type="button" variant="outline" onClick={onNext}>
          Next
          <ArrowRight />
        </Button>
      )}
    </div>
  );
}

function PreviewCard({ form }: { form: MerchantForm }) {
  const imageUrl =
    form.itemImageUrl.trim() ||
    form.coverImageUrl.trim() ||
    previewFallbackImage;
  const model = form.bookingModel;
  const modelBadge =
    model === "instant"
      ? { label: "Instant confirmed", icon: <Zap className="size-3" /> }
      : model === "request"
        ? { label: "Merchant confirms", icon: <Clock className="size-3" /> }
        : { label: "Quote required", icon: <Clock className="size-3" /> };

  return (
    <ImageDescriptionCard
      imageUrl={imageUrl}
      imageAlt={form.itemTitle || form.placeName || "Service preview"}
      title={form.itemTitle || form.placeName || "Your service"}
      description={
        form.itemDescription ||
        form.placeDescription ||
        form.tagline ||
        "Your service description will appear here as you type."
      }
      aspectClassName="min-h-[340px]"
      eyebrow={
        <Badge variant="secondary" className="bg-background/90">
          {form.category || "Category"}
        </Badge>
      }
      badges={
        <Badge variant="default" className="gap-1">
          {modelBadge.icon}
          {modelBadge.label}
        </Badge>
      }
      meta={
        <div className="space-y-2">
          <p>{form.priceLabel || "Price label"}</p>
          <div className="flex flex-wrap gap-2">
            {form.warrantyLabel ? (
              <Badge variant="secondary" className="bg-background/90">
                {form.warrantyLabel}
              </Badge>
            ) : null}
            {form.serviceIntervalMonths ? (
              <Badge variant="outline" className="border-white/50 text-white">
                Every {form.serviceIntervalMonths} months
              </Badge>
            ) : null}
          </div>
        </div>
      }
    />
  );
}

function SetupChecklist({ form }: { form: MerchantForm }) {
  const items: Array<{ label: string; done: boolean; icon: React.ReactNode }> = [
    {
      label: "Profile complete",
      done: Boolean(
        form.placeName && form.tagline && form.city && form.area && form.placeDescription
      ),
      icon: <Store />,
    },
    {
      label: "Cover or gallery image added",
      done: Boolean(form.coverImageUrl || form.galleryImageUrls),
      icon: <ImagePlus />,
    },
    {
      label: "First service described",
      done: Boolean(form.itemTitle && form.category && form.priceLabel && form.itemDescription),
      icon: <CalendarClock />,
    },
    {
      label: "Repeat cycle or warranty set",
      done: Boolean(form.serviceIntervalMonths || form.warrantyLabel),
      icon: form.serviceIntervalMonths ? <Repeat /> : <ShieldCheck />,
    },
  ];

  return (
    <Card className="p-4">
      <p className="text-sm font-medium">Setup checklist</p>
      <ul className="mt-3 space-y-2">
        {items.map((item) => (
          <li key={item.label} className="flex items-center gap-2 text-sm">
            <CheckCircle2
              className={
                item.done ? "size-4 text-emerald-600" : "size-4 text-muted-foreground"
              }
            />
            <span className={item.done ? "" : "text-muted-foreground"}>
              {item.label}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: string;
}) {
  const id = `field-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function TextAreaField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const id = `field-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        rows={4}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<[string, string]>;
}) {
  const id = `field-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {options.map(([optionValue, labelText]) => (
          <option key={optionValue} value={optionValue}>
            {labelText}
          </option>
        ))}
      </select>
    </div>
  );
}

function optionalNumber(value: string) {
  const text = value.trim();
  if (!text) return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}
