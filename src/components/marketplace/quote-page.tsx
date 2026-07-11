"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useMutation, useQuery } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { api } from "../../../convex/_generated/api";

type QuoteLineItem = {
  label: string;
  qty: number;
  unitPrice: number;
  total: number;
};

type Quote = {
  _id: string;
  title: string;
  status:
    | "draft"
    | "sent"
    | "viewed"
    | "accepted"
    | "declined"
    | "expired"
    | "converted";
  lineItems: QuoteLineItem[];
  extras?: Array<{ label: string; price: number }>;
  discount?: number;
  subtotal: number;
  total: number;
  currency: string;
  validUntil?: number;
};

type QuoteDetail = {
  quote: Quote;
  isExpired: boolean;
  place: {
    name: string;
    slug: string;
    area?: string;
    city?: string;
    phone?: string;
    lineUrl?: string;
    warrantyLabel?: string;
  } | null;
  item: { title: string; category: string } | null;
  booking: {
    _id: string;
    status: string;
    scheduledDate: string;
    arrivalWindowLabel: string;
  } | null;
};

function formatCurrency(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(timestamp: number) {
  return new Date(timestamp).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function QuotePage({ token }: { token: string }) {
  const convexReady = useConvexReady();
  const detail = useQuery(
    api.marketplace.getQuoteByToken,
    convexReady ? { token } : "skip"
  ) as QuoteDetail | null | undefined;

  const markViewed = useMutation(api.marketplace.markQuoteViewed);
  const acceptQuote = useMutation(api.marketplace.acceptQuoteByToken);
  const declineQuote = useMutation(api.marketplace.declineQuoteByToken);

  const [action, setAction] = useState<"idle" | "accepting" | "declining">(
    "idle"
  );
  const [error, setError] = useState<string | null>(null);
  const viewedRef = useRef(false);

  const quote = detail?.quote;

  // Mark a freshly delivered quote as viewed once, so the merchant dashboard
  // reflects customer engagement. Never blocks the accept/decline actions.
  useEffect(() => {
    if (!convexReady || !quote || viewedRef.current) return;
    if (quote.status === "sent") {
      viewedRef.current = true;
      void markViewed({ token }).catch(() => {
        viewedRef.current = false;
      });
    }
  }, [convexReady, quote, markViewed, token]);

  async function onAccept() {
    setError(null);
    setAction("accepting");
    try {
      await acceptQuote({ token });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not accept this quote."
      );
    } finally {
      setAction("idle");
    }
  }

  async function onDecline() {
    setError(null);
    setAction("declining");
    try {
      await declineQuote({ token });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not decline this quote."
      );
    } finally {
      setAction("idle");
    }
  }

  const status = quote?.status;
  const isAccepted =
    status === "accepted" || status === "converted" || Boolean(detail?.booking);
  const isDeclined = status === "declined";
  const isExpired =
    !isAccepted && !isDeclined && (detail?.isExpired || status === "expired");
  const isOpen = Boolean(quote) && !isAccepted && !isDeclined && !isExpired;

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
            <Badge variant={isOpen ? "default" : "outline"}>
              {status ?? "quote"}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            <FileText className="size-5" />
            <h1 className="text-2xl font-semibold">Your quote</h1>
          </div>

          {detail?.place ? (
            <p className="mt-2 text-sm font-medium">
              {detail.place.name}
              {detail.place.area ? (
                <span className="text-muted-foreground">
                  {" "}
                  · {detail.place.area}
                  {detail.place.city ? `, ${detail.place.city}` : ""}
                </span>
              ) : null}
            </p>
          ) : null}

          {quote ? (
            <p className="mt-1 text-sm text-muted-foreground">{quote.title}</p>
          ) : null}

          {!convexReady ? (
            <div className="mt-5 rounded-lg bg-muted/40 p-4 text-sm leading-6 text-muted-foreground">
              This quote link will show line items, totals, and an accept or
              decline action once live data is connected.
            </div>
          ) : detail === undefined ? (
            <div className="mt-5 rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">
              Loading quote…
            </div>
          ) : detail === null || !quote ? (
            <div className="mt-5 rounded-lg border border-border p-4 text-sm text-muted-foreground">
              We could not find this quote. The link may be incorrect or the
              quote may have been withdrawn.
            </div>
          ) : (
            <>
              <div className="mt-5 overflow-hidden rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Item</th>
                      <th className="px-3 py-2 text-right font-medium">Qty</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {quote.lineItems.map((line, index) => (
                      <tr key={index} className="border-t border-border">
                        <td className="px-3 py-2">{line.label}</td>
                        <td className="px-3 py-2 text-right text-muted-foreground">
                          {line.qty} ×{" "}
                          {formatCurrency(line.unitPrice, quote.currency)}
                        </td>
                        <td className="px-3 py-2 text-right font-medium">
                          {formatCurrency(line.total, quote.currency)}
                        </td>
                      </tr>
                    ))}
                    {quote.extras?.map((extra, index) => (
                      <tr
                        key={`extra-${index}`}
                        className="border-t border-border"
                      >
                        <td className="px-3 py-2" colSpan={2}>
                          {extra.label}
                        </td>
                        <td className="px-3 py-2 text-right font-medium">
                          {formatCurrency(extra.price, quote.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 space-y-1 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span>{formatCurrency(quote.subtotal, quote.currency)}</span>
                </div>
                {quote.discount && quote.discount > 0 ? (
                  <div className="flex justify-between text-muted-foreground">
                    <span>Discount</span>
                    <span>
                      -{formatCurrency(quote.discount, quote.currency)}
                    </span>
                  </div>
                ) : null}
                <Separator className="my-2" />
                <div className="flex justify-between text-base font-semibold">
                  <span>Total</span>
                  <span>{formatCurrency(quote.total, quote.currency)}</span>
                </div>
              </div>

              {quote.validUntil ? (
                <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <Clock className="size-3.5" />
                  {isExpired
                    ? `Expired on ${formatDate(quote.validUntil)}`
                    : `Valid until ${formatDate(quote.validUntil)}`}
                </p>
              ) : null}

              {detail.place?.warrantyLabel ? (
                <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                  <ShieldCheck className="size-3.5" />
                  {detail.place.warrantyLabel}
                </p>
              ) : null}

              <Separator className="my-5" />

              {isAccepted ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
                  <p className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="size-4" />
                    Quote accepted
                  </p>
                  <p className="mt-2 leading-6">
                    {detail.place?.name ?? "The merchant"} will confirm a visit
                    time and reach out to finalize the schedule. No need to
                    accept again.
                  </p>
                  {detail.place ? (
                    <Button asChild variant="outline" className="mt-3 w-full">
                      <Link href={`/places/${detail.place.slug}`}>
                        View merchant
                      </Link>
                    </Button>
                  ) : null}
                </div>
              ) : isDeclined ? (
                <div className="rounded-lg border border-border p-4 text-sm text-muted-foreground">
                  <p className="flex items-center gap-2 font-medium text-foreground">
                    <XCircle className="size-4" />
                    Quote declined
                  </p>
                  <p className="mt-2 leading-6">
                    Thanks for letting us know. The merchant can still follow up
                    if you change your mind.
                  </p>
                </div>
              ) : isExpired ? (
                <div className="rounded-lg border border-border p-4 text-sm text-muted-foreground">
                  <p className="flex items-center gap-2 font-medium text-foreground">
                    <Clock className="size-4" />
                    This quote has expired
                  </p>
                  <p className="mt-2 leading-6">
                    Contact {detail.place?.name ?? "the merchant"} to request an
                    updated quote.
                  </p>
                  {detail.place?.phone ? (
                    <Button asChild variant="outline" className="mt-3 w-full">
                      <a href={`tel:${detail.place.phone}`}>
                        Call {detail.place.phone}
                      </a>
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm leading-6 text-muted-foreground">
                    Accepting moves this quote into scheduling. The merchant
                    confirms a visit window next.
                  </p>
                  <Button
                    className="w-full"
                    disabled={action !== "idle"}
                    onClick={onAccept}
                  >
                    <CheckCircle2 />
                    {action === "accepting" ? "Accepting…" : "Accept quote"}
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={action !== "idle"}
                    onClick={onDecline}
                  >
                    <XCircle />
                    {action === "declining" ? "Declining…" : "Decline"}
                  </Button>
                  <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
                    <CalendarClock className="size-3.5" />
                    No payment is taken now.
                  </p>
                </div>
              )}

              {error ? (
                <p className="mt-3 text-sm text-destructive">{error}</p>
              ) : null}
            </>
          )}
        </Card>
      </div>
    </main>
  );
}
