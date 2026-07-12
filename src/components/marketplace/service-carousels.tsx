"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { cn } from "@/lib/utils";
import type { Place, ServiceItem } from "@/lib/demo-data";

export function ImageCatalogCarousel({ places }: { places: Place[] }) {
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  const [count, setCount] = useState(0);
  const placesKey = places.map((place) => place.slug).join("|");

  useEffect(() => {
    if (!api) return;

    const updateCarouselState = () => {
      setCount(api.scrollSnapList().length);
      setCurrent(api.selectedScrollSnap());
    };

    queueMicrotask(updateCarouselState);
    api.on("select", updateCarouselState);
    api.on("reInit", updateCarouselState);

    return () => {
      api.off("select", updateCarouselState);
      api.off("reInit", updateCarouselState);
    };
  }, [api]);

  useEffect(() => {
    if (!api) return;
    api.scrollTo(0);
  }, [api, placesKey]);

  return (
    <div className="w-full">
      <Carousel setApi={setApi} className="w-full">
        <CarouselContent className="-ml-3">
          {places.map((place) => (
            <CarouselItem
              key={place.slug}
              className="basis-full pl-3"
            >
              <Card className="group relative aspect-[4/3] overflow-hidden rounded-[1.75rem] border-white/10 p-0 shadow-2xl shadow-black/20">
                <Image
                  src={place.coverImageUrl}
                  alt={`${place.name} service work`}
                  fill
                  priority={places.indexOf(place) === 0}
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/90 via-black/60 to-transparent px-5 pb-5 pt-16 text-white sm:px-6 sm:pb-6">
                  <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-white/75">
                    {place.city}
                  </p>
                  <h3 className="max-w-sm text-xl font-semibold leading-tight sm:text-2xl">{place.name}</h3>
                  <p className="mt-2 max-w-md line-clamp-2 text-sm leading-6 text-white/82">
                    {place.tagline}
                  </p>
                </div>
              </Card>
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
      <div className="mt-4 flex items-center justify-between px-1">
        <div className="flex gap-1.5">
          {Array.from({ length: count }).map((_, index) => (
            <button
              key={index}
              aria-label={`Go to catalog slide ${index + 1}`}
              className={cn(
                "h-2 rounded-full transition-all",
                index === current
                  ? "w-6 bg-[#ff9d2e]"
                  : "w-2 bg-white/35 hover:bg-white/65"
              )}
              onClick={() => api?.scrollTo(index)}
              type="button"
            />
          ))}
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Previous catalog slide"
            onClick={() => api?.scrollPrev()}
            className="border-white/15 bg-white text-[#10183c] hover:bg-white/90"
          >
            <ArrowLeft />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Next catalog slide"
            onClick={() => api?.scrollNext()}
            className="border-white/15 bg-white text-[#10183c] hover:bg-white/90"
          >
            <ArrowRight />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ImageTextCarousel({
  items,
}: {
  items: Array<ServiceItem | { title: string; description: string; imageUrl: string }>;
}) {
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    if (!api) return;

    const updateCurrentSlide = () => {
      setCurrent(api.selectedScrollSnap());
    };

    queueMicrotask(updateCurrentSlide);
    api.on("select", updateCurrentSlide);
    api.on("reInit", updateCurrentSlide);

    return () => {
      api.off("select", updateCurrentSlide);
      api.off("reInit", updateCurrentSlide);
    };
  }, [api]);

  const scrollPrevious = () => api?.scrollPrev();
  const scrollNext = () => api?.scrollNext();

  return (
    <Carousel setApi={setApi} className="w-full">
      <CarouselContent>
        {items.map((item, index) => (
          <CarouselItem key={`${item.title}-${index}`}>
            <Card className="grid overflow-hidden border-border/80 p-0 md:grid-cols-[1.1fr_0.9fr]">
              <div className="relative min-h-72">
                <Image
                  src={item.imageUrl}
                  alt={item.title}
                  fill
                  priority={index === 0}
                  sizes="(min-width: 768px) 55vw, 100vw"
                  className="object-cover"
                />
              </div>
              <div className="flex flex-col justify-between gap-8 p-5">
                <div>
                  <p className="text-sm text-muted-foreground">
                    {index + 1} / {items.length}
                  </p>
                  <h3 className="mt-3 text-2xl font-semibold">{item.title}</h3>
                  <p className="mt-3 text-sm leading-6 text-muted-foreground">
                    {item.description}
                  </p>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex gap-1.5">
                    {items.map((_, dotIndex) => (
                      <button
                        key={dotIndex}
                        aria-label={`Go to service slide ${dotIndex + 1}`}
                        className={cn(
                          "h-2 rounded-full transition-all",
                          dotIndex === current
                            ? "w-5 bg-primary"
                            : "w-2 bg-muted-foreground/30 hover:bg-muted-foreground/60"
                        )}
                        onClick={() => api?.scrollTo(dotIndex)}
                        type="button"
                      />
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Previous service slide"
                      onClick={scrollPrevious}
                    >
                      <ArrowLeft />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Next service slide"
                      onClick={scrollNext}
                    >
                      <ArrowRight />
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          </CarouselItem>
        ))}
      </CarouselContent>
    </Carousel>
  );
}
