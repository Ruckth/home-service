"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowLeft, CheckCircle2, MessageSquare, Star } from "lucide-react";
import { useMutation, useQuery } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { api } from "../../../convex/_generated/api";

type Review = {
  _id: string;
  status: string;
  rating?: number;
  comment?: string;
};

type ReviewDetail = {
  review: Review;
  place: { name: string; facebookUrl?: string } | null;
  // Present only when the internal rating is 4–5, a destination is
  // configured, and no recovery case for the booking is open.
  publicReviewInvitation?: { label: string; url: string } | null;
};

export function ReviewPage({ token }: { token: string }) {
  const convexReady = useConvexReady();
  const detail = useQuery(
    api.marketplace.getReviewByToken,
    convexReady ? { token } : "skip"
  ) as ReviewDetail | null | undefined;
  const review = detail?.review;
  const submitReview = useMutation(api.marketplace.submitInternalReview);
  const trackDestinationClick = useMutation(
    api.marketplace.trackReviewDestinationClick
  );
  const [rating, setRating] = useState(5);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const finalRating = review?.rating ?? rating;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setStatus("saving");
    try {
      await submitReview({
        token,
        rating,
        comment: String(form.get("comment") || ""),
      });
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen w-full max-w-xl items-center px-4 py-6">
        <Card className="w-full p-5">
          <div className="mb-5 flex items-center justify-between">
            <Button asChild variant="ghost">
              <Link href="/">
                <ArrowLeft />
                Home
              </Link>
            </Button>
            <Badge variant="outline">{review?.status ?? "review"}</Badge>
          </div>
          <div className="flex items-center gap-2">
            <Star className="size-5" />
            <h1 className="text-2xl font-semibold">Review your service</h1>
          </div>
          {detail?.place ? (
            <p className="mt-2 text-sm font-medium">{detail.place.name}</p>
          ) : null}
          <p className="mt-2 text-sm text-muted-foreground">
            Your feedback helps the merchant improve and gives future customers
            confidence.
          </p>
          <div className="mt-4 rounded-lg bg-muted/40 p-3 text-sm leading-6 text-muted-foreground">
            This is private merchant feedback first. Scores of 1-3 open a
            recovery case before the team asks for any public Google or Facebook
            review.
          </div>

          {status === "saved" || review?.status === "submitted" ? (
            <div className="mt-5 space-y-3">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
                <p className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="size-4" />
                  Thank you. Your review is recorded.
                </p>
                <p className="mt-2 leading-6">
                  {finalRating <= 3
                    ? "The merchant can now see this in the recovery queue and follow up privately."
                    : "The merchant can now send the right public review link if they have Google or Facebook connected."}
                </p>
              </div>
              {finalRating >= 4 ? (
                <div className="rounded-lg border border-border p-4 text-sm">
                  <p className="font-medium">Public review next</p>
                  <p className="mt-1 leading-6 text-muted-foreground">
                    {detail?.publicReviewInvitation
                      ? "If you have a moment, sharing your experience publicly helps this team a lot."
                      : "A connected merchant can route happy customers to their public review profile after the internal review is captured."}
                  </p>
                  {detail?.publicReviewInvitation ? (
                    <Button asChild variant="outline" className="mt-3 w-full">
                      <a
                        href={detail.publicReviewInvitation.url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => {
                          // Click is tracked; a posted review is never assumed.
                          void trackDestinationClick({ token });
                        }}
                      >
                        Continue to {detail.publicReviewInvitation.label}
                      </a>
                    </Button>
                  ) : detail?.place?.facebookUrl ? (
                    <Button asChild variant="outline" className="mt-3 w-full">
                      <a
                        href={detail.place.facebookUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Continue to Facebook
                      </a>
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <form onSubmit={onSubmit} className="mt-5 space-y-4">
              <div className="space-y-2">
                <Label>Rating</Label>
                <div className="flex flex-wrap gap-2">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <Button
                      key={value}
                      type="button"
                      variant={rating === value ? "default" : "outline"}
                      aria-pressed={rating === value}
                      onClick={() => setRating(value)}
                    >
                      <Star />
                      {value}
                    </Button>
                  ))}
                </div>
                {rating <= 3 ? (
                  <p className="flex items-center gap-2 text-xs leading-5 text-muted-foreground">
                    <MessageSquare className="size-3" />
                    A low score will create a private follow-up case for the
                    merchant.
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="comment">Comment</Label>
                <Textarea
                  id="comment"
                  name="comment"
                  rows={5}
                  placeholder="Tell us what went well or what the team should fix."
                />
              </div>
              <Button type="submit" className="w-full" disabled={!convexReady}>
                Submit review
              </Button>
              {status === "error" ? (
                <p className="text-sm text-destructive">
                  Could not submit the review.
                </p>
              ) : null}
            </form>
          )}
        </Card>
      </div>
    </main>
  );
}
