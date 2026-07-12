"use client";

import Image from "next/image";
import Link from "next/link";
import { type ReactNode } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type ImageDescriptionCardProps = {
  imageUrl: string;
  imageAlt: string;
  title: string;
  description?: string;
  href?: string;
  linkLabel?: string;
  eyebrow?: ReactNode;
  badges?: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  priority?: boolean;
  aspectClassName?: string;
  className?: string;
};

export function ImageDescriptionCard({
  imageUrl,
  imageAlt,
  title,
  description,
  href,
  linkLabel,
  eyebrow,
  badges,
  meta,
  action,
  priority,
  aspectClassName = "min-h-80",
  className,
}: ImageDescriptionCardProps) {
  return (
    <Card data-marketplace-image-card className={cn("overflow-hidden p-0", className)}>
      <CardContent className="p-0">
        <div
          className={cn(
            "group/card relative flex w-full flex-col justify-end overflow-hidden",
            aspectClassName
          )}
        >
          <Image
            src={imageUrl}
            alt={imageAlt}
            fill
            priority={priority}
            sizes="(min-width: 1280px) 33vw, (min-width: 768px) 50vw, 100vw"
            className="object-cover transition-transform duration-500 group-hover/card:scale-105"
          />
          <div className="absolute inset-x-0 top-0 h-1/2 bg-linear-to-b from-black/65 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 h-3/4 bg-linear-to-t from-black/85 via-black/50 to-transparent" />
          {href ? (
            <Link
              href={href}
              aria-label={linkLabel ?? title}
              className="absolute inset-0 z-10 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-ring"
            />
          ) : null}

          <div
            className={cn(
              "absolute inset-x-0 top-0 z-20 flex flex-wrap items-start justify-between gap-2 p-4",
              href && "pointer-events-none"
            )}
          >
            <div className="flex flex-wrap gap-2">{eyebrow}</div>
            <div className="flex flex-wrap justify-end gap-2">{badges}</div>
          </div>

          <div className={cn("relative z-20 space-y-3 p-4 text-white", href && "pointer-events-none")}>
            <div>
              <h3 className="text-xl font-semibold leading-tight">{title}</h3>
              {description ? (
                <p className="mt-2 line-clamp-3 text-sm leading-6 text-white/88">
                  {description}
                </p>
              ) : null}
            </div>
            {meta ? (
              <div className="text-sm font-medium text-white">{meta}</div>
            ) : null}
            {action ? <div className="pt-1">{action}</div> : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
