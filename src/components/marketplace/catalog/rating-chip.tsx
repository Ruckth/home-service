import { Star } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function RatingStars({ rating }: { rating: number }) {
  const starFill = `${Math.min(Math.max(rating, 0), 5) * 20}%`;

  return (
    <div
      className="flex items-center gap-1.5 text-black"
      aria-label={`Rated ${rating.toFixed(1)} out of 5`}
    >
      <span className="font-semibold">{rating.toFixed(1)}</span>
      <span className="relative flex text-black/20" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <Star key={index} className="size-3.5" />
        ))}
        <span
          className="absolute inset-y-0 left-0 flex overflow-hidden text-black"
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

export function RatingChip({
  rating,
  reviewCount,
  className,
}: {
  rating: number;
  reviewCount?: number;
  className?: string;
}) {
  return (
    <Badge
      variant="secondary"
      className={cn("rounded-full bg-white px-3 py-1 text-black shadow-sm", className)}
    >
      <RatingStars rating={rating} />
      {typeof reviewCount === "number" ? (
        <span className="ml-1 text-black/70">· {reviewCount} review{reviewCount === 1 ? "" : "s"}</span>
      ) : null}
    </Badge>
  );
}
