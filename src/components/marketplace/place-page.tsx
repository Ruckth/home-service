"use client";

import Link from "next/link";
import { FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  Image as ImageIcon,
  MapPin,
  MessageSquare,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
  Zap,
} from "lucide-react";
import { useMutation, useQuery } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ImageTextCarousel } from "@/components/marketplace/service-carousels";
import { BookingPanel } from "@/components/marketplace/booking-panel";
import { ImageDescriptionCard } from "@/components/marketplace/image-description-card";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { api } from "../../../convex/_generated/api";
import { serviceCycleLabel } from "@/lib/booking";
import {
  captureAttributionFromLocation,
  encodeAttributionRef,
  type Attribution,
} from "@/lib/attribution";
import { findDemoPlace, type Place, type ServiceItem } from "@/lib/demo-data";

type LeadChannel = "phone" | "line" | "facebook" | "email";

export function PlacePage({ slug }: { slug: string }) {
  const convexReady = useConvexReady();

  if (!convexReady) {
    return <PlaceView place={findDemoPlace(slug)} convexReady={false} />;
  }

  return <PlaceData slug={slug} />;
}

function PlaceData({ slug }: { slug: string }) {
  const data = useQuery(api.marketplace.getPlaceBySlug, { slug });
  const demoPlace = findDemoPlace(slug);

  if (data === undefined) {
    if (demoPlace.slug === slug) {
      return <PlaceView place={demoPlace} convexReady={false} />;
    }
    return <PlaceLoading />;
  }
  if (data === null) {
    if (demoPlace.slug === slug) {
      return <PlaceView place={demoPlace} convexReady={false} />;
    }
    return <PlaceMissing slug={slug} />;
  }

  const place = data as Place;
  return <PlaceView place={place} convexReady={Boolean(data)} />;
}

function PlaceLoading() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen w-full max-w-4xl items-center justify-center px-4">
        <Card className="w-full p-6 text-center">
          <p className="text-lg font-semibold">Loading place...</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Connecting to Convex and fetching the merchant page.
          </p>
        </Card>
      </div>
    </main>
  );
}

function PlaceMissing({ slug }: { slug: string }) {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen w-full max-w-4xl items-center justify-center px-4">
        <Card className="w-full p-6 text-center">
          <p className="text-lg font-semibold">Place not found</p>
          <p className="mt-2 text-sm text-muted-foreground">
            No active merchant page exists for `{slug}`.
          </p>
          <Button asChild className="mt-5">
            <Link href="/">Back to catalog</Link>
          </Button>
        </Card>
      </div>
    </main>
  );
}

function PlaceView({
  place,
  convexReady,
}: {
  place: Place;
  convexReady: boolean;
}) {
  const [attribution, setAttribution] = useState<Attribution>();
  const galleryItems = useMemo(
    () =>
      place.galleryImageUrls.map((imageUrl, index) => ({
        title: index === 0 ? place.name : `${place.name} work photo ${index + 1}`,
        description:
          index === 0 ? place.description : "Gallery image from this merchant.",
        imageUrl,
      })),
    [place]
  );

  const bookableItems = useMemo(
    () =>
      place.items.filter(
        (item) =>
          item.booking &&
          (item.booking.bookingModel === "instant" ||
            item.booking.bookingModel === "request")
      ),
    [place]
  );
  const reviewSummary = useMemo(() => summarizeReviews(place.reviews), [place.reviews]);
  const attributionRef = encodeAttributionRef(attribution);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setAttribution(captureAttributionFromLocation());
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6">
        <nav className="mb-6 flex items-center justify-between">
          <Button asChild variant="ghost">
            <Link href="/">
              <ArrowLeft />
              Catalog
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/merchant">Post service</Link>
          </Button>
        </nav>

        <section className="grid gap-8 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="min-w-0">
            <Badge variant="outline" className="mb-4">
              {place.city}
            </Badge>
            <h1 className="max-w-3xl text-4xl font-semibold leading-[1.08] sm:text-5xl">
              {place.name}
            </h1>
            <p className="mt-4 text-lg text-muted-foreground">{place.tagline}</p>
            <p className="mt-5 max-w-2xl leading-7 text-muted-foreground">
              {place.description}
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              <Badge variant="secondary" className="gap-1">
                <MapPin className="size-3" />
                {place.area}
              </Badge>
              {reviewSummary ? (
                <Badge variant="secondary" className="gap-1">
                  <Star className="size-3" />
                  {reviewSummary.average}/5 · {reviewSummary.count} reviews
                </Badge>
              ) : null}
              {place.phone ? <Badge variant="secondary">{place.phone}</Badge> : null}
              {place.lineUrl ? (
                <Button asChild variant="outline">
                  <a
                    href={withRef(place.lineUrl, attributionRef)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    LINE
                    <ExternalLink />
                  </a>
                </Button>
              ) : null}
              {place.facebookUrl ? (
                <Button asChild variant="outline">
                  <a href={place.facebookUrl} target="_blank" rel="noreferrer">
                    Facebook
                    <ExternalLink />
                  </a>
                </Button>
              ) : null}
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <TrustPill icon={<ShieldCheck />} label="Warranty-ready" />
              <TrustPill icon={<Sparkles />} label="Before/after photos" />
              <TrustPill icon={<Clock />} label="24h + 1h reminders" />
            </div>
          </div>
          <div className="min-w-0">
            <ImageTextCarousel items={galleryItems} />
          </div>
        </section>

        <ThailandCtaBar
          place={place}
          lineUrl={place.lineUrl ? withRef(place.lineUrl, attributionRef) : undefined}
        />

        <ServiceConfidence place={place} />

        <section id="book" className="grid gap-6 py-10 lg:grid-cols-[1fr_420px]">
          <div>
            <h2 className="text-2xl font-semibold">Posted services</h2>
            <ServiceComparison items={place.items} />
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {place.items.map((item) => (
                <ImageDescriptionCard
                  key={item.title}
                  imageUrl={item.imageUrl}
                  imageAlt={`${item.title} service`}
                  title={item.title}
                  description={item.description}
                  aspectClassName="min-h-[360px]"
                  eyebrow={
                    <Badge variant="secondary" className="bg-background/90">
                      {item.category}
                    </Badge>
                  }
                  badges={<BookingModelBadge item={item} />}
                  meta={
                    <div className="space-y-2">
                      <p>{item.priceLabel}</p>
                      <div className="flex flex-wrap gap-2">
                      {item.warrantyLabel || item.booking?.warrantyLabel ? (
                        <Badge variant="secondary" className="bg-background/90">
                          {item.warrantyLabel || item.booking?.warrantyLabel}
                        </Badge>
                      ) : null}
                      {item.booking?.serviceIntervalMonths ? (
                        <Badge variant="outline" className="border-white/50 text-white">
                          {serviceCycleLabel(item.booking.serviceIntervalMonths)}
                        </Badge>
                      ) : null}
                      </div>
                    </div>
                  }
                />
              ))}
            </div>
          </div>
          <div className="space-y-6">
            {bookableItems.length > 0 ? (
              <BookingPanel
                place={place}
                bookableItems={bookableItems}
                convexReady={convexReady}
                attribution={attribution}
              />
            ) : null}
            <LeadCard
              place={place}
              convexReady={convexReady}
              attribution={attribution}
              variant={bookableItems.length > 0 ? "secondary" : "primary"}
            />
          </div>
        </section>
      </div>
    </main>
  );
}

function withRef(url: string, ref?: string) {
  if (!ref) return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}ref=${encodeURIComponent(ref)}`;
}

function summarizeReviews(reviews: Place["reviews"]) {
  if (!reviews || reviews.length === 0) return null;
  const total = reviews.reduce((sum, review) => sum + review.rating, 0);
  return {
    average: (total / reviews.length).toFixed(1),
    count: reviews.length,
  };
}

function TrustPill({
  icon,
  label,
}: {
  icon: ReactNode;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
      <span className="[&_svg]:size-4">{icon}</span>
      {label}
    </div>
  );
}

function ThailandCtaBar({
  place,
  lineUrl,
}: {
  place: Place;
  lineUrl?: string;
}) {
  return (
    <div className="sticky top-3 z-20 mt-6 rounded-lg border border-border bg-background/95 p-2 shadow-sm backdrop-blur md:static md:shadow-none">
      <div className="grid gap-2 sm:grid-cols-3">
        {lineUrl ? (
          <Button asChild>
            <a href={lineUrl} target="_blank" rel="noreferrer">
              <MessageSquare />
              Add LINE
            </a>
          </Button>
        ) : null}
        {place.phone ? (
          <Button asChild variant="outline">
            <a href={`tel:${place.phone}`}>
              <Phone />
              Call now
            </a>
          </Button>
        ) : null}
        <Button asChild variant="secondary">
          <a href="#book">
            <CalendarClock />
            Book online
          </a>
        </Button>
      </div>
    </div>
  );
}

function BookingModelBadge({ item }: { item: ServiceItem }) {
  const model = item.booking?.bookingModel;
  if (model === "instant") {
    return (
      <Badge variant="default" className="gap-1">
        <Zap className="size-3" />
        Instant confirmed
      </Badge>
    );
  }
  if (model === "request") {
    return (
      <Badge variant="secondary" className="gap-1">
        <Clock className="size-3" />
        Merchant confirms
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1">
      <MessageSquare className="size-3" />
      Quote required
    </Badge>
  );
}

function ServiceComparison({ items }: { items: ServiceItem[] }) {
  return (
    <div className="mt-4 overflow-hidden rounded-lg border border-border">
      <div className="hidden grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr] gap-3 bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground md:grid">
        <span>Service</span>
        <span>Price</span>
        <span>Booking path</span>
        <span>Service cycle</span>
      </div>
      <div className="divide-y divide-border">
        {items.map((item) => (
          <div
            key={`${item.title}-comparison`}
            className="grid gap-3 px-4 py-3 text-sm md:grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr]"
          >
            <div>
              <p className="font-medium">{item.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">{item.category}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground md:hidden">Price</p>
              <p>{item.priceLabel}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground md:hidden">Booking path</p>
              <p>{servicePathLabel(item)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground md:hidden">Service cycle</p>
              <p>{serviceCycleLabel(item.booking?.serviceIntervalMonths)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function servicePathLabel(item: ServiceItem) {
  if (item.booking?.bookingModel === "instant") return "Instant booking";
  if (item.booking?.bookingModel === "request") return "Merchant approval";
  if (item.booking?.requiresSiteVisit) return "Site assessment";
  return "Quote first";
}

function ServiceConfidence({ place }: { place: Place }) {
  const faqs =
    place.faqs && place.faqs.length > 0
      ? place.faqs
      : [
          {
            question: "How fast do you confirm?",
            answer:
              "Instant services confirm immediately. Request and quote jobs are reviewed by the merchant first.",
          },
          {
            question: "What should I prepare?",
            answer:
              "Send access notes, property type, and photos if the problem is not a standard booking.",
          },
          {
            question: "How do reminders work?",
            answer:
              "Customers receive confirmation, a 24h reminder, and a final reminder before the visit.",
          },
        ];
  const reviews = place.reviews ?? [];

  return (
    <section className="py-8">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-border p-4">
          <div className="flex items-center gap-2">
            <MapPin className="size-5" />
            <h2 className="font-semibold">Service area</h2>
          </div>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            {place.area}. If the address is outside this area, send a quote
            request so the merchant can confirm travel time.
          </p>
        </div>
        <div className="rounded-lg border border-border p-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-5" />
            <h2 className="font-semibold">Warranty and proof</h2>
          </div>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            {place.warrantyLabel ??
              "Standard jobs keep before/after photos, checklist notes, payment receipt, and review follow-up connected to the booking."}
          </p>
        </div>
        <div className="rounded-lg border border-border p-4">
          <div className="flex items-center gap-2">
            <ImageIcon className="size-5" />
            <h2 className="font-semibold">Work photos</h2>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {place.galleryImageUrls.slice(0, 3).map((imageUrl, index) => (
              <div
                key={imageUrl}
                aria-label={`${place.name} work sample ${index + 1}`}
                className="aspect-square rounded-md bg-cover bg-center"
                style={{ backgroundImage: `url(${imageUrl})` }}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="mt-4 rounded-lg border border-border p-4">
        <div className="flex items-center gap-2">
          <HelpCircle className="size-5" />
          <h2 className="font-semibold">Common questions</h2>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {faqs.map((faq) => (
            <div key={faq.question} className="rounded-lg bg-muted/40 p-3">
              <p className="text-sm font-medium">{faq.question}</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {faq.answer}
              </p>
            </div>
          ))}
        </div>
      </div>
      {reviews.length > 0 ? (
        <div className="mt-4 rounded-lg border border-border p-4">
          <div className="flex items-center gap-2">
            <Star className="size-5" />
            <h2 className="font-semibold">Recent customer proof</h2>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {reviews.map((review) => (
              <div key={`${review.author}-${review.service}`} className="rounded-lg bg-muted/40 p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium">{review.author}</p>
                  <Badge variant="secondary">{review.rating}/5</Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{review.service}</p>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {review.comment}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function LeadCard({
  place,
  convexReady,
  attribution,
  variant = "primary",
}: {
  place: Place;
  convexReady: boolean;
  attribution?: Attribution;
  variant?: "primary" | "secondary";
}) {
  const createLead = useMutation(api.marketplace.createLead);
  const [channel, setChannel] = useState<LeadChannel>("line");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const isSecondary = variant === "secondary";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!convexReady || !place._id) return;

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setStatus("saving");
    try {
      await createLead({
        placeId: place._id as never,
        customerName: String(form.get("customerName") || ""),
        customerContact: String(form.get("customerContact") || ""),
        contactChannel: channel,
        problem: String(form.get("problem") || ""),
        preferredTime: String(form.get("preferredTime") || ""),
        ...(attribution ? { attribution } : {}),
      });
      formElement.reset();
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return (
    <Card className="h-fit p-5">
      <div className="flex items-center gap-2">
        <MessageSquare className="size-5" />
        <h2 className="text-xl font-semibold">
          {isSecondary ? "Or request a custom quote" : "Request a quote"}
        </h2>
      </div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        {isSecondary
          ? "Not a standard job? Send the details and the merchant will follow up with a tailored quote on LINE or Facebook."
          : "Capture the customer problem, contact channel, and preferred time before the conversation moves to LINE or Facebook."}
      </p>
      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        <Field label="Name" name="customerName" placeholder="Customer name" />
        <Field label="Contact" name="customerContact" placeholder="LINE ID, phone, or email" />
        <div className="space-y-2">
          <Label>Preferred channel</Label>
          <div className="grid grid-cols-2 gap-2">
            {(["line", "phone", "facebook", "email"] as LeadChannel[]).map((value) => (
              <Button
                key={value}
                type="button"
                variant={channel === value ? "default" : "outline"}
                onClick={() => setChannel(value)}
              >
                {value}
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="problem">Problem</Label>
          <Textarea
            id="problem"
            name="problem"
            required
            placeholder="Describe the job, location, urgency, and photos already available."
            rows={5}
          />
        </div>
        <Field
          label="Preferred time"
          name="preferredTime"
          placeholder="Tomorrow morning, weekend, after 6pm..."
        />
        <Button
          type="submit"
          className="w-full"
          disabled={!convexReady || status === "saving"}
        >
          {status === "saving" ? "Saving..." : "Send lead"}
        </Button>
        {!convexReady ? (
          <p className="text-xs text-muted-foreground">
            Convex is not configured yet. Run `pnpm exec convex dev --once` to
            enable real lead capture.
          </p>
        ) : null}
        {status === "saved" ? (
          <p className="flex items-center gap-2 text-sm text-emerald-600">
            <CheckCircle2 className="size-4" />
            Lead saved in Convex.
          </p>
        ) : null}
        {status === "error" ? (
          <p className="text-sm text-destructive">Could not save this lead.</p>
        ) : null}
      </form>
    </Card>
  );
}

function Field({
  label,
  name,
  placeholder,
}: {
  label: string;
  name: string;
  placeholder: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} placeholder={placeholder} required />
    </div>
  );
}
