import { MapPin, Star } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { ImageDescriptionCard } from "@/components/marketplace/image-description-card";
import type { Place } from "@/lib/demo-data";

export function placeAverageRating(place: Place) {
  const reviews = place.reviews ?? [];
  if (reviews.length === 0) return null;
  return reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length;
}

export function RatingStars({ rating }: { rating: number }) {
  const starFill = `${Math.min(Math.max(rating, 0), 5) * 20}%`;

  return (
    <div className="flex items-center gap-1.5" aria-label={`Rated ${rating.toFixed(1)} out of 5`}>
      <span>{rating.toFixed(1)}</span>
      <span className="relative flex text-white/35" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <Star key={index} className="size-3.5" />
        ))}
        <span
          className="absolute inset-y-0 left-0 flex overflow-hidden text-amber-300"
          style={{ width: starFill }}
        >
          {Array.from({ length: 5 }, (_, index) => (
            <Star key={index} className="size-3.5 shrink-0 fill-current" />
          ))}
        </span>
      </span>
    </div>
  );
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
      href={`/places/${place.slug}`}
      linkLabel={`Open ${place.name}`}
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
      meta={rating !== null ? <RatingStars rating={rating} /> : null}
    />
  );
}
