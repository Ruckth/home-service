"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  CalendarClock,
  Filter,
  MapPin,
  Repeat,
  Search,
  ShieldCheck,
  Star,
  Store,
  X,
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

type BookingFilter = "all" | "bookable" | "quote";
type RatingFilter = 0 | 4 | 4.5;

type CatalogFilters = {
  categories: string[];
  city: string;
  area: string;
  booking: BookingFilter;
  rating: RatingFilter;
  warranty: boolean;
  recurring: boolean;
};

const defaultFilters: CatalogFilters = {
  categories: [],
  city: "",
  area: "",
  booking: "all",
  rating: 0,
  warranty: false,
  recurring: false,
};

const filterQueryKeys = [
  "q",
  "categories",
  "city",
  "area",
  "booking",
  "rating",
  "warranty",
  "recurring",
] as const;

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
  const [filters, setFilters] = useState<CatalogFilters>(defaultFilters);
  const [showFilters, setShowFilters] = useState(false);
  const urlStateReady = useRef(false);
  const filterPanelRef = useRef<HTMLDivElement>(null);
  const categories = useMemo(
    () =>
      Array.from(
        new Set(places.flatMap((place) => place.items.map((item) => item.category)))
      ).sort((a, b) => a.localeCompare(b)),
    [places]
  );
  const cities = useMemo(
    () => Array.from(new Set(places.map((place) => place.city))).sort((a, b) => a.localeCompare(b)),
    [places]
  );

  useEffect(() => {
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const nextFilters = parseFilters(params, categories, cities);

      setSearch(params.get("q") ?? "");
      setFilters(nextFilters);
      setShowFilters(activeFilterCount(nextFilters) > 0);
      urlStateReady.current = true;
    };

    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [categories, cities]);

  useEffect(() => {
    if (showFilters) filterPanelRef.current?.focus();
  }, [showFilters]);

  useEffect(() => {
    if (!urlStateReady.current) return;

    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      filterQueryKeys.forEach((key) => params.delete(key));

      if (search.trim()) params.set("q", search.trim());
      if (filters.categories.length > 0) {
        params.set("categories", filters.categories.join(","));
      }
      if (filters.city) params.set("city", filters.city);
      if (filters.area.trim()) params.set("area", filters.area.trim());
      if (filters.booking !== "all") params.set("booking", filters.booking);
      if (filters.rating > 0) params.set("rating", filters.rating.toString());
      if (filters.warranty) params.set("warranty", "1");
      if (filters.recurring) params.set("recurring", "1");

      const query = params.toString();
      window.history.replaceState(null, "", query ? `/?${query}` : "/");
    }, 250);

    return () => window.clearTimeout(timeout);
  }, [filters, search]);

  const filteredPlaces = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const areaNeedle = filters.area.trim().toLowerCase();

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

      const summary = placeSummary(place);
      const rating = placeAverageRating(place);
      const matchesSearch = !needle || haystack.includes(needle);
      const matchesCategory =
        filters.categories.length === 0 ||
        place.items.some((item) => filters.categories.includes(item.category));
      const matchesCity = !filters.city || place.city === filters.city;
      const matchesArea = !areaNeedle || place.area.toLowerCase().includes(areaNeedle);
      const matchesBooking =
        filters.booking === "all" ||
        (filters.booking === "bookable" && summary.bookableCount > 0) ||
        (filters.booking === "quote" && place.items.some((item) => !item.booking));
      const matchesRating = filters.rating === 0 || (rating !== null && rating >= filters.rating);
      const matchesWarranty =
        !filters.warranty ||
        Boolean(place.warrantyLabel || place.items.some((item) => item.warrantyLabel));
      const matchesRecurring =
        !filters.recurring ||
        place.items.some((item) => item.booking?.recurringEnabled);

      return (
        matchesSearch &&
        matchesCategory &&
        matchesCity &&
        matchesArea &&
        matchesBooking &&
        matchesRating &&
        matchesWarranty &&
        matchesRecurring
      );
    });
  }, [filters, places, search]);
  const catalogMetrics = useMemo(() => buildCatalogMetrics(filteredPlaces), [filteredPlaces]);
  const activeCount = activeFilterCount(filters);
  const activeChips = buildActiveFilterChips(filters);

  const clearFilters = () => {
    setSearch("");
    setFilters(defaultFilters);
  };

  const toggleCategory = (category: string) => {
    setFilters((current) => ({
      ...current,
      categories: current.categories.includes(category)
        ? current.categories.filter((value) => value !== category)
        : [...current.categories, category],
    }));
  };

  const removeChip = (chip: ActiveFilterChip) => {
    setFilters((current) => {
      switch (chip.kind) {
        case "category":
          return {
            ...current,
            categories: current.categories.filter((value) => value !== chip.value),
          };
        case "city":
          return { ...current, city: "" };
        case "area":
          return { ...current, area: "" };
        case "booking":
          return { ...current, booking: "all" };
        case "rating":
          return { ...current, rating: 0 };
        case "warranty":
          return { ...current, warranty: false };
        case "recurring":
          return { ...current, recurring: false };
      }
    });
  };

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
                      : "Try a different search or clear the active filters."}
                  </p>
                </div>
              </Card>
            )}
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-2xl font-semibold">Service places</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Each place gets a sell page with images, items, contact channels,
              and a lead form.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            aria-expanded={showFilters}
            aria-controls="catalog-filters"
            onClick={() => setShowFilters((current) => !current)}
            className="h-10"
          >
            <Filter />
            {showFilters ? "Hide filters" : "Filter"}
            {activeCount > 0 ? (
              <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] text-primary-foreground">
                {activeCount}
              </span>
            ) : null}
          </Button>
        </div>

        {showFilters ? (
          <Card
            ref={filterPanelRef}
            id="catalog-filters"
            tabIndex={-1}
            className="mt-5 gap-5 p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-semibold">Narrow service places</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Choose multiple services, then refine by location and booking preference.
                </p>
              </div>
              {activeCount > 0 || search ? (
                <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                  Clear all
                </Button>
              ) : null}
            </div>

            <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
              <FilterGroup legend="Service category">
                {categories.map((category) => {
                  const selected = filters.categories.includes(category);
                  return (
                    <Button
                      key={category}
                      type="button"
                      size="sm"
                      variant={selected ? "default" : "outline"}
                      aria-pressed={selected}
                      onClick={() => toggleCategory(category)}
                    >
                      {category}
                    </Button>
                  );
                })}
              </FilterGroup>

              <FilterGroup legend="City">
                <Button
                  type="button"
                  size="sm"
                  variant={filters.city === "" ? "default" : "outline"}
                  aria-pressed={filters.city === ""}
                  onClick={() => setFilters((current) => ({ ...current, city: "" }))}
                >
                  Any city
                </Button>
                {cities.map((city) => (
                  <Button
                    key={city}
                    type="button"
                    size="sm"
                    variant={filters.city === city ? "default" : "outline"}
                    aria-pressed={filters.city === city}
                    onClick={() => setFilters((current) => ({ ...current, city }))}
                  >
                    {city}
                  </Button>
                ))}
                <div className="relative mt-1 w-full">
                  <MapPin className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={filters.area}
                    onChange={(event) =>
                      setFilters((current) => ({ ...current, area: event.target.value }))
                    }
                    aria-label="Neighborhood or area"
                    placeholder="Neighborhood or area"
                    className="h-10 pl-9"
                  />
                </div>
              </FilterGroup>

              <FilterGroup legend="Booking">
                {(
                  [
                    ["all", "Any booking"],
                    ["bookable", "Bookable"],
                    ["quote", "Quotes available"],
                  ] as const
                ).map(([value, label]) => (
                  <Button
                    key={value}
                    type="button"
                    size="sm"
                    variant={filters.booking === value ? "default" : "outline"}
                    aria-pressed={filters.booking === value}
                    onClick={() =>
                      setFilters((current) => ({ ...current, booking: value }))
                    }
                  >
                    {label}
                  </Button>
                ))}
              </FilterGroup>

              <FilterGroup legend="Customer rating">
                {(
                  [
                    [0, "Any rating"],
                    [4, "4.0+"],
                    [4.5, "4.5+"],
                  ] as const
                ).map(([value, label]) => (
                  <Button
                    key={value}
                    type="button"
                    size="sm"
                    variant={filters.rating === value ? "default" : "outline"}
                    aria-pressed={filters.rating === value}
                    onClick={() =>
                      setFilters((current) => ({ ...current, rating: value }))
                    }
                  >
                    <Star />
                    {label}
                  </Button>
                ))}
              </FilterGroup>

              <FilterGroup legend="Preferences" className="md:col-span-2 xl:col-span-2">
                <Button
                  type="button"
                  size="sm"
                  variant={filters.warranty ? "default" : "outline"}
                  aria-pressed={filters.warranty}
                  onClick={() =>
                    setFilters((current) => ({ ...current, warranty: !current.warranty }))
                  }
                >
                  <ShieldCheck />
                  Warranty available
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={filters.recurring ? "default" : "outline"}
                  aria-pressed={filters.recurring}
                  onClick={() =>
                    setFilters((current) => ({ ...current, recurring: !current.recurring }))
                  }
                >
                  <Repeat />
                  Recurring service
                </Button>
              </FilterGroup>
            </div>
          </Card>
        ) : null}

        <div className="mb-5 mt-5 flex min-h-8 flex-wrap items-center gap-2">
          <p className="mr-auto text-sm text-muted-foreground" aria-live="polite">
            {filteredPlaces.length} {filteredPlaces.length === 1 ? "place" : "places"}
          </p>
          {activeChips.map((chip) => (
            <Button
              key={`${chip.kind}-${chip.value}`}
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => removeChip(chip)}
              aria-label={`Remove ${chip.label} filter`}
            >
              {chip.label}
              <X />
            </Button>
          ))}
          {activeChips.length > 0 ? (
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              Clear all
            </Button>
          ) : null}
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
            <Card className="p-6 text-center md:col-span-2 xl:col-span-3">
              <p className="font-semibold">
                {isLoading ? "Catalog data is loading from Convex." : "No service places match these filters."}
              </p>
              {!isLoading ? (
                <>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Try a broader service category or location.
                  </p>
                  <Button type="button" variant="outline" className="mt-4" onClick={clearFilters}>
                    Clear filters
                  </Button>
                </>
              ) : null}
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

type ActiveFilterChip = {
  kind: "category" | "city" | "area" | "booking" | "rating" | "warranty" | "recurring";
  label: string;
  value: string;
};

function FilterGroup({
  legend,
  children,
  className = "",
}: {
  legend: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset className={`min-w-0 ${className}`}>
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

function parseFilters(
  params: URLSearchParams,
  validCategories: string[],
  validCities: string[]
): CatalogFilters {
  const booking = params.get("booking");
  const rating = Number(params.get("rating"));
  const city = params.get("city") ?? "";

  return {
    categories: (params.get("categories") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter((value) => validCategories.includes(value)),
    city: validCities.includes(city) ? city : "",
    area: params.get("area") ?? "",
    booking: booking === "bookable" || booking === "quote" ? booking : "all",
    rating: rating === 4 || rating === 4.5 ? rating : 0,
    warranty: params.get("warranty") === "1",
    recurring: params.get("recurring") === "1",
  };
}

function activeFilterCount(filters: CatalogFilters) {
  return (
    filters.categories.length +
    Number(Boolean(filters.city)) +
    Number(Boolean(filters.area.trim())) +
    Number(filters.booking !== "all") +
    Number(filters.rating > 0) +
    Number(filters.warranty) +
    Number(filters.recurring)
  );
}

function buildActiveFilterChips(filters: CatalogFilters): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = filters.categories.map((category) => ({
    kind: "category",
    label: category,
    value: category,
  }));

  if (filters.city) chips.push({ kind: "city", label: filters.city, value: filters.city });
  if (filters.area.trim()) {
    chips.push({ kind: "area", label: filters.area.trim(), value: filters.area.trim() });
  }
  if (filters.booking !== "all") {
    chips.push({
      kind: "booking",
      label: filters.booking === "bookable" ? "Bookable" : "Quotes available",
      value: filters.booking,
    });
  }
  if (filters.rating > 0) {
    chips.push({ kind: "rating", label: `${filters.rating.toFixed(1)}+`, value: String(filters.rating) });
  }
  if (filters.warranty) {
    chips.push({ kind: "warranty", label: "Warranty", value: "warranty" });
  }
  if (filters.recurring) {
    chips.push({ kind: "recurring", label: "Recurring", value: "recurring" });
  }

  return chips;
}

function placeAverageRating(place: Place) {
  const reviews = place.reviews ?? [];
  if (reviews.length === 0) return null;
  return reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length;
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
