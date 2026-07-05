"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  MapPin,
  Repeat,
  Search,
  ShieldCheck,
  Star,
  Store,
} from "lucide-react";
import { useQuery } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ImageCatalogCarousel } from "@/components/marketplace/service-carousels";
import { ImageDescriptionCard } from "@/components/marketplace/image-description-card";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { api } from "../../../convex/_generated/api";
import { demoPlaces, type Place } from "@/lib/demo-data";
import { serviceCycleLabel } from "@/lib/booking";

function normalizePlaces(value: unknown): Place[] {
  if (!Array.isArray(value) || value.length === 0) return demoPlaces;
  return value as Place[];
}

export function CatalogPage() {
  const convexReady = useConvexReady();

  if (!convexReady) {
    return <CatalogView places={demoPlaces} usingDemoData />;
  }

  return <CatalogData />;
}

function CatalogData() {
  const data = useQuery(api.marketplace.listPlaces);

  if (data === undefined) {
    return <CatalogView places={demoPlaces} usingDemoData isLoading />;
  }

  const places = normalizePlaces(data);
  return <CatalogView places={places} />;
}

function CatalogView({
  places,
  usingDemoData = false,
  isLoading = false,
}: {
  places: Place[];
  usingDemoData?: boolean;
  isLoading?: boolean;
}) {
  const [search, setSearch] = useState("");
  const filteredPlaces = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return places;

    return places.filter((place) => {
      const haystack = [
        place.name,
        place.tagline,
        place.description,
        place.city,
        place.area,
        ...place.items.map((item) => `${item.title} ${item.category}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [places, search]);
  const catalogMetrics = useMemo(() => buildCatalogMetrics(filteredPlaces), [filteredPlaces]);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="border-b border-border">
        <div className="mx-auto grid min-h-[92vh] w-full max-w-7xl gap-8 px-4 py-5 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:py-8">
          <div className="flex flex-col justify-between gap-8">
            <nav className="flex items-center justify-between">
              <Link href="/" className="flex items-center gap-2 text-sm font-semibold">
                <Store className="size-4" />
                Home Service
              </Link>
              <Button asChild variant="outline">
                <Link href="/merchant">Post service</Link>
              </Button>
            </nav>

            <div className="max-w-xl">
              <Badge variant="outline" className="mb-4">
                Merchant pages and customer leads
              </Badge>
              <h1 className="text-4xl font-semibold leading-[1.08] sm:text-5xl">
                Find local service sellers without losing the customer thread.
              </h1>
              <p className="mt-5 text-base leading-7 text-muted-foreground">
                Customers can search, compare, request a quote, and return later.
                Merchants get a simple place page and a fast posting flow.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search plumbing, AC, moving..."
                    className="h-11 pl-9"
                  />
                </div>
                <Button asChild className="h-11">
                  <Link href="/merchant">
                    Sell a service
                    <ArrowRight />
                  </Link>
                </Button>
              </div>
              {usingDemoData ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  Showing sample data until Convex is configured.
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-3 gap-3 text-sm">
              <Metric value={filteredPlaces.length.toString()} label="places" />
              <Metric
                value={catalogMetrics.bookable.toString()}
                label="bookable"
              />
              <Metric value={catalogMetrics.reviewLabel} label="review avg" />
            </div>
          </div>

          <div className="flex items-end">
            {filteredPlaces.length > 0 ? (
              <ImageCatalogCarousel places={filteredPlaces} />
            ) : (
              <Card className="flex min-h-96 w-full items-center justify-center p-6 text-center">
                <div>
                  <p className="text-lg font-semibold">
                    {isLoading ? "Loading catalog..." : "No places found"}
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {isLoading
                      ? "Connecting to Convex and fetching merchant pages."
                      : "Try a different search or post the first service."}
                  </p>
                </div>
              </Card>
            )}
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold">Service places</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Each place gets a sell page with images, items, contact channels,
              and a lead form.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/merchant">Add place</Link>
          </Button>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredPlaces.map((place) => (
            <ImageDescriptionCard
              key={place.slug}
              imageUrl={place.coverImageUrl}
              imageAlt={`${place.name} service work`}
              title={place.name}
              description={place.description}
              aspectClassName="min-h-[380px]"
              eyebrow={
                <div className="space-y-1">
                  <Badge variant="secondary" className="bg-background/90">
                    {place.items[0]?.category ?? "Service"}
                  </Badge>
                  <p className="flex items-center gap-1 text-xs text-white drop-shadow">
                    <MapPin className="size-3.5" />
                    {place.area}
                  </p>
                </div>
              }
              badges={
                <>
                  {placeSummary(place).reviewLabel ? (
                    <Badge variant="secondary" className="gap-1 bg-background/90">
                      <Star className="size-3" />
                      {placeSummary(place).reviewLabel}
                    </Badge>
                  ) : null}
                  {placeSummary(place).bookableCount > 0 ? (
                    <Badge variant="secondary" className="gap-1 bg-background/90">
                      <CalendarClock className="size-3" />
                      {placeSummary(place).bookableCount} bookable
                    </Badge>
                  ) : null}
                  {place.warrantyLabel ? (
                    <Badge variant="secondary" className="gap-1 bg-background/90">
                      <ShieldCheck className="size-3" />
                      warranty
                    </Badge>
                  ) : null}
                </>
              }
              meta={
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p>{place.items.length} posted services</p>
                    {placeSummary(place).cycleLabel ? (
                      <p className="mt-1 flex items-center gap-1 truncate text-xs text-white/85">
                        <Repeat className="size-3" />
                        {placeSummary(place).cycleLabel}
                      </p>
                    ) : null}
                  </div>
                </div>
              }
              action={
                <Button asChild variant="secondary" className="w-full">
                  <Link href={`/places/${place.slug}`}>
                    View
                    <ArrowRight />
                  </Link>
                </Button>
              }
            />
          ))}
          {filteredPlaces.length === 0 ? (
            <Card className="p-4 text-sm text-muted-foreground">
              {isLoading
                ? "Catalog data is loading from Convex."
                : "No service places match this search."}
            </Card>
          ) : null}
        </div>
      </section>
    </main>
  );
}

function buildCatalogMetrics(places: Place[]) {
  const reviews = places.flatMap((place) => place.reviews ?? []);
  const totalRating = reviews.reduce((sum, review) => sum + review.rating, 0);
  const bookable = places.reduce(
    (sum, place) => sum + place.items.filter((item) => item.booking).length,
    0
  );

  return {
    bookable,
    reviewLabel:
      reviews.length > 0 ? (totalRating / reviews.length).toFixed(1) : "new",
  };
}

function placeSummary(place: Place) {
  const reviews = place.reviews ?? [];
  const totalRating = reviews.reduce((sum, review) => sum + review.rating, 0);
  const bookableItems = place.items.filter((item) => item.booking);
  const shortestCycle = Math.min(
    ...bookableItems
      .map((item) => item.booking?.serviceIntervalMonths)
      .filter((months): months is number => typeof months === "number")
  );

  return {
    bookableCount: bookableItems.length,
    reviewLabel:
      reviews.length > 0
        ? `${(totalRating / reviews.length).toFixed(1)}/5`
        : null,
    cycleLabel: Number.isFinite(shortestCycle)
      ? serviceCycleLabel(shortestCycle)
      : null,
  };
}

function Metric({ value, label }: { value: string; label: string }) {
  return (
    <div className="border border-border bg-card p-3">
      <p className="text-2xl font-semibold">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
