import { ArrowRight, MapPin } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { ImageDescriptionCard } from "@/components/marketplace/image-description-card";
import { RatingChip } from "@/components/marketplace/catalog/rating-chip";
import type { Place } from "@/lib/demo-data";

export function placeAverageRating(place: Place) {
  const reviews = place.reviews ?? [];
  if (reviews.length === 0) return null;
  return reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length;
}

// Reusable catalog business card for a service place: cover image, category
// eyebrow, area, and a star rating summary when reviews exist.
export function PlaceCard({
  place,
  priority = false,
}: {
  place: Place;
  priority?: boolean;
}) {
  const rating = placeAverageRating(place);

  return (
    <ImageDescriptionCard
      imageUrl={place.coverImageUrl}
      imageAlt={`${place.name} service work`}
      priority={priority}
      title={place.name}
      description={place.tagline || place.description}
      href={`/places/${place.slug}`}
      linkLabel={`Open ${place.name}`}
      aspectClassName="min-h-[420px]"
      className="rounded-2xl ring-black/10 transition-transform duration-300 hover:-translate-y-1 hover:shadow-xl"
      eyebrow={
        <div className="space-y-1">
          <Badge variant="secondary" className="rounded-full bg-white px-3 text-black shadow-sm">
            {place.items[0]?.category ?? "Service"}
          </Badge>
          <p className="flex items-center gap-1.5 text-xs font-medium text-white drop-shadow">
            <MapPin className="size-3.5" />
            {place.area}
          </p>
        </div>
      }
      badges={
        rating !== null ? (
          <RatingChip rating={rating} />
        ) : null
      }
      action={
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
          View service
          <ArrowRight className="size-4" />
        </span>
      }
    />
  );
}
