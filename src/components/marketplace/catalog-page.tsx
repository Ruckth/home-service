"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Filter,
  MapPin,
  Repeat,
  Search,
  ShieldCheck,
  Star,
  Store,
  X,
} from "lucide-react";
import { useQuery, usePreloadedQuery, type Preloaded } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ImageCatalogCarousel } from "@/components/marketplace/service-carousels";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { api } from "../../../convex/_generated/api";
import { demoPlaces, type Place } from "@/lib/demo-data";
import { serviceCycleLabel } from "@/lib/booking";
import { placeAverageRating, PlaceCard } from "@/components/marketplace/catalog/place-card";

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

export function CatalogPage({
  preloaded,
}: {
  preloaded?: Preloaded<typeof api.marketplace.listPlaces>;
}) {
  const convexReady = useConvexReady();

  if (preloaded) {
    return <CatalogPreloaded preloaded={preloaded} />;
  }

  if (!convexReady) {
    return <CatalogView places={demoPlaces} usingDemoData />;
  }

  return <CatalogData />;
}

// Server-preloaded path: usePreloadedQuery hydrates from the SSR snapshot and
// then subscribes reactively, so no separate useQuery call runs after mount.
function CatalogPreloaded({
  preloaded,
}: {
  preloaded: Preloaded<typeof api.marketplace.listPlaces>;
}) {
  const data = usePreloadedQuery(preloaded);
  const places = normalizePlaces(data);
  return <CatalogView places={places} />;
}

// Backend-neutral, non-interactive static shell. Avoid duplicating live form
// controls while React replaces the Suspense fallback during hydration.
export function CatalogPageSkeleton() {
  return (
    <div className="min-h-screen bg-background text-foreground" role="status" aria-busy="true">
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
        <div className="space-y-3">
          <div className="h-9 w-72 max-w-full animate-pulse rounded-md bg-muted" />
          <div className="h-4 w-full max-w-xl animate-pulse rounded-md bg-muted" />
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {demoPlaces.map((place) => (
            <Card key={place.slug} className="min-h-[380px] animate-pulse bg-muted/50" />
          ))}
        </div>
        <span className="sr-only">Loading the latest places</span>
      </div>
    </div>
  );
}

function CatalogData() {
  const data = useQuery(api.marketplace.listPlaces);

  if (data === undefined) {
    return <CatalogView places={demoPlaces} isLoading />;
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
  const resultsRef = useRef<HTMLElement>(null);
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

  const scrollToResults = () => {
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="overflow-hidden bg-[#10183c] text-white">
        <div className="mx-auto w-full max-w-7xl px-4 pb-7 pt-4 sm:px-6 sm:pb-10 sm:pt-6 lg:pb-12">
          <nav className="flex items-center justify-between gap-3">
            <Link href="/" className="flex items-center gap-2.5 text-sm font-bold tracking-tight">
              <span className="flex size-8 items-center justify-center rounded-xl bg-[#ff9d2e] text-[#10183c]">
                <Store className="size-4" />
              </span>
              Home Service
            </Link>
            <Button asChild variant="outline" className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white">
              <Link href="/merchant">Post a service</Link>
            </Button>
          </nav>

          <div className="mt-10 grid items-center gap-9 lg:mt-14 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:gap-12">
            <div className="max-w-xl">
              <Badge className="border-0 bg-[#ff9d2e] px-3 py-1 text-[#10183c] hover:bg-[#ff9d2e]">
                Trusted help, close to home
              </Badge>
              <h1 className="mt-5 text-4xl font-semibold leading-[0.98] tracking-[-0.04em] sm:text-5xl lg:text-6xl">
                Bring a great local service home.
              </h1>
              <p className="mt-5 max-w-lg text-base leading-7 text-white/72 sm:text-lg">
                Search local specialists, compare what they offer, and book or request a quote with confidence.
              </p>

              <div className="mt-7 rounded-2xl bg-white p-2 shadow-2xl shadow-black/20 xl:flex xl:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#667085]" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="What do you need help with?"
                    aria-label="Search local services"
                    className="h-12 border-0 bg-transparent pl-10 text-[#10183c] shadow-none placeholder:text-[#7c849a] focus-visible:ring-0"
                  />
                </div>
                <Button
                  type="button"
                  className="mt-1 h-11 w-full bg-[#ff9d2e] px-5 font-semibold text-[#10183c] hover:bg-[#ffb14f] xl:mt-0 xl:w-auto"
                  onClick={scrollToResults}
                >
                  View {filteredPlaces.length} {filteredPlaces.length === 1 ? "service" : "services"}
                  <ArrowRight />
                </Button>
              </div>
              <p className="mt-3 text-xs text-white/55">Results update as you type.</p>
              {usingDemoData ? (
                <p className="mt-1 text-xs text-white/55">Showing sample data until Convex is configured.</p>
              ) : isLoading ? (
                <p className="mt-1 text-xs text-white/55">Loading the latest places...</p>
              ) : null}

              <div className="mt-7 flex flex-wrap gap-x-5 gap-y-3 text-sm text-white/82">
                <span className="flex items-center gap-2"><ShieldCheck className="size-4 text-[#ffb14f]" />Clear services and warranties</span>
                <span className="flex items-center gap-2"><Star className="size-4 fill-[#ffb14f] text-[#ffb14f]" />Local customer reviews</span>
              </div>
            </div>

            <div className="relative lg:pl-4">
              <div className="absolute -inset-4 -z-0 rounded-[2rem] bg-[#263267]" />
              <div className="relative z-10">
                {filteredPlaces.length > 0 ? (
                  <ImageCatalogCarousel places={filteredPlaces} />
                ) : (
                  <Card className="flex min-h-96 w-full items-center justify-center border-0 bg-white p-6 text-center text-foreground">
                <div>
                  <p className="text-lg font-semibold">
                    {isLoading ? "Loading catalog..." : "No places found"}
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {isLoading
                      ? "Fetching the latest merchant pages."
                      : "Try a different search or clear the active filters."}
                  </p>
                </div>
                  </Card>
                )}
              </div>
            </div>
          </div>

          <div className="mt-10 grid grid-cols-3 divide-x divide-white/15 rounded-2xl border border-white/15 bg-white/5 text-sm sm:max-w-xl">
            <Metric value={filteredPlaces.length.toString()} label="local places" />
            <Metric value={catalogMetrics.bookable.toString()} label="ready to book" />
            <Metric value={catalogMetrics.reviewLabel} label="average rating" />
          </div>
        </div>
      </section>

      <section
        ref={resultsRef}
        id="service-places"
        className="scroll-mt-4 mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 sm:py-16"
      >
        <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-[#dc7416]">Browse local help</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">Services worth calling back.</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
              Explore independent local businesses with transparent services, contact options, and booking details.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            aria-expanded={showFilters}
            aria-controls="catalog-filters"
            onClick={() => setShowFilters((current) => !current)}
            className="h-10 border-[#d9dce8] px-4"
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
          {filteredPlaces.map((place, index) => (
            <PlaceCard key={place.slug} place={place} priority={index === 0} />
          ))}
          {filteredPlaces.length === 0 ? (
            <Card className="p-6 text-center md:col-span-2 xl:col-span-3">
              <p className="font-semibold">
                {isLoading ? "Loading the latest places..." : "No service places match these filters."}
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
    <div className="min-w-0 px-3 py-3.5 text-center sm:px-4">
      <p className="truncate text-xl font-semibold tracking-[-0.03em] text-white sm:text-2xl">{value}</p>
      <p className="mt-0.5 truncate text-[10px] font-medium uppercase tracking-[0.1em] text-white/55 sm:text-xs">{label}</p>
    </div>
  );
}
