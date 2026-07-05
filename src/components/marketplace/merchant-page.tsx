"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ImagePlus,
  Repeat,
  ShieldCheck,
  Store,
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
import { api } from "../../../convex/_generated/api";

export function MerchantPage() {
  const convexReady = useConvexReady();
  const createMerchantPost = useMutation(api.marketplace.createMerchantPost);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [slug, setSlug] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!convexReady) return;

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const galleryImageUrls = String(form.get("galleryImageUrls") || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const bookingModel = String(form.get("bookingModel") || "quote");
    const basePrice = optionalNumber(form.get("basePrice"));
    const durationMinutes = optionalNumber(form.get("durationMinutes"));
    const serviceIntervalMonths = optionalNumber(form.get("serviceIntervalMonths"));
    const warrantyLabel = optionalString(form.get("warrantyLabel"));
    const checklistText = optionalString(form.get("checklistText"));

    setStatus("saving");
    setErrorMessage(null);
    try {
      const phone = optionalString(form.get("phone"));
      const lineUrl = optionalString(form.get("lineUrl"));
      const facebookUrl = optionalString(form.get("facebookUrl"));
      const coverImageUrl = optionalString(form.get("coverImageUrl"));
      const itemImageUrl = optionalString(form.get("itemImageUrl"));

      const result = await createMerchantPost({
        placeName: String(form.get("placeName") || ""),
        tagline: String(form.get("tagline") || ""),
        placeDescription: String(form.get("placeDescription") || ""),
        city: String(form.get("city") || ""),
        area: String(form.get("area") || ""),
        ...(phone ? { phone } : {}),
        ...(lineUrl ? { lineUrl } : {}),
        ...(facebookUrl ? { facebookUrl } : {}),
        ...(coverImageUrl ? { coverImageUrl } : {}),
        galleryImageUrls,
        itemTitle: String(form.get("itemTitle") || ""),
        itemDescription: String(form.get("itemDescription") || ""),
        category: String(form.get("category") || ""),
        priceLabel: String(form.get("priceLabel") || ""),
        ...(itemImageUrl ? { itemImageUrl } : {}),
        ...(bookingModel === "instant" || bookingModel === "request"
          ? {
              bookingModel: bookingModel as "instant" | "request",
              pricePath: String(form.get("pricePath") || "fixed_price") as
                | "fixed_price"
                | "estimate_range"
                | "site_assessment_required"
                | "emergency_callout",
              priceUnit: String(form.get("priceUnit") || "flat") as
                | "flat"
                | "per_unit"
                | "per_room"
                | "per_sqft"
                | "per_hour",
              ...(basePrice !== undefined ? { basePrice } : {}),
              ...(durationMinutes !== undefined ? { durationMinutes } : {}),
              ...(serviceIntervalMonths !== undefined
                ? { serviceIntervalMonths }
                : {}),
              ...(warrantyLabel ? { warrantyLabel } : {}),
              ...(checklistText ? { checklistText } : {}),
            }
          : {}),
      });
      setSlug(result.slug);
      setStatus("saved");
      formElement.reset();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not publish this post.";
      setErrorMessage(message);
      setStatus("error");
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6">
        <nav className="mb-6 flex items-center justify-between">
          <Button asChild variant="ghost">
            <Link href="/">
              <ArrowLeft />
              Catalog
            </Link>
          </Button>
          <Badge variant="outline">Open merchant posting</Badge>
        </nav>

        <section className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <Badge variant="secondary" className="mb-4 gap-1">
              <Store className="size-3" />
              Merchant setup
            </Badge>
            <h1 className="text-4xl font-semibold leading-[1.08]">
              Create a place page and post the first thing you sell.
            </h1>
            <p className="mt-4 leading-7 text-muted-foreground">
              Set up the merchant profile, first service, sales flow, warranty,
              repeat cycle, and technician checklist so the public page and ops
              dashboard have useful data from day one.
            </p>
            <div className="mt-6 grid gap-3">
              <SetupNote
                icon={<ImagePlus />}
                title="Images"
                body="Upload merchant images to UploadThing or paste hosted URLs."
              />
              <SetupNote
                icon={<CalendarClock />}
                title="Booking model"
                body="Choose quote-only, instant confirmation, or merchant approval."
              />
              <SetupNote
                icon={<Repeat />}
                title="Repeat sales"
                body="Add a service cycle so paid jobs can create callback reminders."
              />
              <SetupNote
                icon={<ShieldCheck />}
                title="Proof of work"
                body="Checklist and warranty data carry into technician and customer flows."
              />
            </div>
          </div>

          <Card className="p-5">
            <form onSubmit={onSubmit} className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold">Place details</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  The place becomes the public sell page.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="placeName" label="Place name" placeholder="Bangkok Home Fix" />
                <Field name="tagline" label="Tagline" placeholder="Fast condo repairs" />
                <Field name="city" label="City" placeholder="Bangkok" />
                <Field name="area" label="Service area" placeholder="Sukhumvit, Sathorn" />
                <Field name="phone" label="Phone" placeholder="089-555-0101" required={false} />
                <Field name="lineUrl" label="LINE URL" placeholder="https://line.me/..." required={false} />
                <Field name="facebookUrl" label="Facebook URL" placeholder="https://facebook.com/..." required={false} />
              </div>
              <UploadThingImageField
                name="coverImageUrl"
                label="Cover image"
                helpText="Used as the hero image for the place page."
              />
              <div className="space-y-2">
                <Label htmlFor="placeDescription">Place description</Label>
                <Textarea
                  id="placeDescription"
                  name="placeDescription"
                  required
                  rows={4}
                  placeholder="Explain what customers can buy, where you serve, and why they can trust you."
                />
              </div>
              <UploadThingImageField
                name="galleryImageUrls"
                label="Gallery images"
                mode="multiple"
                placeholder="Comma-separated image URLs"
              />

              <div>
                <h2 className="text-xl font-semibold">First service or item</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  This appears on the place page and catalog search.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field name="itemTitle" label="Service title" placeholder="AC deep clean" />
                <Field name="category" label="Category" placeholder="Air conditioning" />
                <Field name="priceLabel" label="Price label" placeholder="From THB 700" />
              </div>
              <div>
                <h2 className="text-xl font-semibold">Sales and booking setup</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  These fields make the service usable in booking, dispatch,
                  reminders, and retention.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField
                  name="bookingModel"
                  label="Sales flow"
                  options={[
                    ["quote", "Quote required"],
                    ["instant", "Instant booking"],
                    ["request", "Merchant approval"],
                  ]}
                />
                <SelectField
                  name="pricePath"
                  label="Price path"
                  options={[
                    ["fixed_price", "Fixed price"],
                    ["estimate_range", "Estimate range"],
                    ["site_assessment_required", "Site assessment"],
                    ["emergency_callout", "Emergency callout"],
                  ]}
                />
                <SelectField
                  name="priceUnit"
                  label="Price unit"
                  options={[
                    ["flat", "Flat"],
                    ["per_unit", "Per unit"],
                    ["per_room", "Per room"],
                    ["per_sqft", "Per sqft"],
                    ["per_hour", "Per hour"],
                  ]}
                />
                <Field
                  name="basePrice"
                  label="Base price"
                  placeholder="700"
                  type="number"
                  required={false}
                />
                <Field
                  name="durationMinutes"
                  label="Duration minutes"
                  placeholder="90"
                  type="number"
                  required={false}
                />
                <Field
                  name="serviceIntervalMonths"
                  label="Repeat cycle months"
                  placeholder="6"
                  type="number"
                  required={false}
                />
                <Field
                  name="warrantyLabel"
                  label="Warranty label"
                  placeholder="14-day airflow follow-up"
                  required={false}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="checklistText">Technician checklist</Label>
                <Textarea
                  id="checklistText"
                  name="checklistText"
                  rows={4}
                  placeholder={"Protect floor and wall area\nTake before photos\nComplete work\nTake after photos"}
                />
              </div>
              <UploadThingImageField
                name="itemImageUrl"
                label="Service image"
                helpText="Used in the catalog card for this offer."
              />
              <div className="space-y-2">
                <Label htmlFor="itemDescription">Service description</Label>
                <Textarea
                  id="itemDescription"
                  name="itemDescription"
                  required
                  rows={4}
                  placeholder="Describe the offer, what's included, and what the customer should send for a quote."
                />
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
                  Convex is not configured yet. Run `pnpm exec convex dev --once`
                  to enable posting.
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
            </form>
          </Card>
        </section>
      </div>
    </main>
  );
}

function Field({
  name,
  label,
  placeholder,
  type = "text",
  required = true,
}: {
  name: string;
  label: string;
  placeholder: string;
  type?: string;
  required?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        type={type}
        placeholder={placeholder}
        required={required}
      />
    </div>
  );
}

function SelectField({
  name,
  label,
  options,
}: {
  name: string;
  label: string;
  options: Array<[string, string]>;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <select
        id={name}
        name={name}
        className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {options.map(([value, labelText]) => (
          <option key={value} value={value}>
            {labelText}
          </option>
        ))}
      </select>
    </div>
  );
}

function SetupNote({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <span className="mt-1 text-muted-foreground [&_svg]:size-5">{icon}</span>
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{body}</p>
        </div>
      </div>
    </Card>
  );
}

function optionalString(value: FormDataEntryValue | null) {
  const text = String(value || "").trim();
  return text.length > 0 ? text : undefined;
}

function optionalNumber(value: FormDataEntryValue | null) {
  const text = String(value || "").trim();
  if (!text) return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}
