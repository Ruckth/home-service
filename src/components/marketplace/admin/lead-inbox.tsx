"use client";

import { useState } from "react";
import {
  Clock,
  MessageSquare,
  Plus,
  Send,
  Tag,
  Trash2,
  UserRoundCheck,
  X,
  XCircle,
} from "lucide-react";
import { useMutation } from "convex/react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Separator } from "@/components/ui/separator";
import { api } from "../../../../convex/_generated/api";
import { formatCurrency } from "@/lib/booking";
import {
  ActionFeedback,
  EmptyState,
  PriorityBadge,
  SectionTitle,
  StatusBadge,
} from "./dashboard-primitives";
import { formatResponseTime, PRICE_PATH_LABELS, PRICE_PATH_OPTIONS } from "./dashboard-data";
import type { DashboardLead, OpsActions, PricePath, QuoteLine } from "./types";

export function LeadInbox({
  leads,
  convexReady,
  ops,
  now,
}: {
  leads: DashboardLead[];
  convexReady: boolean;
  ops: OpsActions;
  now: number;
}) {
  const updateLeadStatus = useMutation(api.marketplace.updateLeadStatus);
  const classifyLeadPricePath = useMutation(
    api.marketplace.classifyLeadPricePath
  );
  const markLeadLost = useMutation(api.marketplace.markLeadLost);
  const [quoteLead, setQuoteLead] = useState<DashboardLead | null>(null);

  async function qualify(lead: DashboardLead) {
    if (!convexReady) return;
    await ops.runAction(
      lead._id,
      "qualify",
      () =>
        updateLeadStatus({ leadId: lead._id as never, status: "qualified" }),
      lead.customerName
    );
  }

  async function classify(lead: DashboardLead, pricePath: PricePath) {
    if (!convexReady) return;
    await ops.runAction(
      lead._id,
      "classify",
      () =>
        classifyLeadPricePath({
          leadId: lead._id as never,
          pricePath,
        }),
      `${lead.customerName} · ${PRICE_PATH_LABELS[pricePath]}`
    );
  }

  async function markLost(lead: DashboardLead) {
    if (!convexReady) return;
    await ops.runAction(
      lead._id,
      "lost",
      () => markLeadLost({ leadId: lead._id as never }),
      lead.customerName
    );
  }

  return (
    <Card className="p-5">
      <SectionTitle icon={<MessageSquare />} title="Leads and sales" />
      <div className="mt-4 space-y-3">
        {leads.length === 0 ? (
          <EmptyState
            title="No leads match these filters."
            action="Open a place page, submit a lead, or clear filters."
          />
        ) : null}
        {leads.map((lead) => (
          <div key={lead._id} className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">
                    {lead.contactId ? (
                      <Link
                        className="underline-offset-4 hover:underline"
                        href={`/admin/customers/${lead.contactId}`}
                      >
                        {lead.customerName}
                      </Link>
                    ) : (
                      lead.customerName
                    )}
                  </p>
                  <PriorityBadge
                    priority={lead.status === "new" ? "high" : "normal"}
                  />
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {lead.contactChannel} · {lead.customerContact}
                </p>
              </div>
              <StatusBadge status={lead.status} />
            </div>
            <p className="mt-3 text-sm leading-6">{lead.problem}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Badge variant="secondary">{lead.source || "direct"}</Badge>
              {lead.campaign ? <Badge variant="outline">{lead.campaign}</Badge> : null}
              {lead.preferredTime ? (
                <Badge variant="outline">{lead.preferredTime}</Badge>
              ) : null}
              {lead.pricePath ? (
                <Badge variant="outline">
                  <Tag className="size-3" />
                  {PRICE_PATH_LABELS[lead.pricePath]}
                </Badge>
              ) : null}
              <LeadResponseBadge lead={lead} now={now} />
            </div>
            {lead.status === "lost" && lead.lostReason ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Lost: {lead.lostReason}
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!convexReady || ops.rowStates[lead._id] === "saving"}
                onClick={() => qualify(lead)}
              >
                <UserRoundCheck />
                Qualify
              </Button>
              <div className="flex items-center gap-1">
                <Label
                  htmlFor={`pricePath-${lead._id}`}
                  className="sr-only"
                >
                  Price path
                </Label>
                <select
                  id={`pricePath-${lead._id}`}
                  aria-label="Classify price path"
                  className="h-9 rounded-lg border border-border bg-background px-2 text-sm disabled:opacity-50"
                  value={lead.pricePath ?? ""}
                  disabled={
                    !convexReady || ops.rowStates[lead._id] === "saving"
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value) classify(lead, value as PricePath);
                  }}
                >
                  <option value="" disabled>
                    Classify…
                  </option>
                  {PRICE_PATH_OPTIONS.map((path) => (
                    <option key={path} value={path}>
                      {PRICE_PATH_LABELS[path]}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                size="sm"
                disabled={!convexReady || ops.rowStates[lead._id] === "saving"}
                onClick={() => setQuoteLead(lead)}
              >
                <Send />
                Build quote
              </Button>
              {lead.status !== "lost" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={
                    !convexReady || ops.rowStates[lead._id] === "saving"
                  }
                  onClick={() => markLost(lead)}
                >
                  <XCircle />
                  Mark lost
                </Button>
              ) : null}
              <ActionFeedback state={ops.rowStates[lead._id]} />
            </div>
          </div>
        ))}
      </div>
      {quoteLead ? (
        <QuoteBuilder
          lead={quoteLead}
          convexReady={convexReady}
          ops={ops}
          onClose={() => setQuoteLead(null)}
        />
      ) : null}
    </Card>
  );
}

// Shows how fast the merchant first responded, or how long a new lead has been
// waiting. Turns red once a still-untouched lead passes the 2h SLA.
function LeadResponseBadge({ lead, now }: { lead: DashboardLead; now: number }) {
  const SLA_MS = 2 * 60 * 60 * 1000;
  if (typeof lead.firstResponseAt === "number") {
    const seconds = Math.max(0, (lead.firstResponseAt - lead.createdAt) / 1000);
    return (
      <Badge variant="outline">
        <Clock className="size-3" />
        Responded in {formatResponseTime(seconds)}
      </Badge>
    );
  }
  if (lead.status === "new") {
    const overdue = now - lead.createdAt > SLA_MS;
    return (
      <Badge variant={overdue ? "destructive" : "secondary"}>
        <Clock className="size-3" />
        {overdue ? "Overdue" : "Awaiting response"}
      </Badge>
    );
  }
  return null;
}

function QuoteBuilder({
  lead,
  convexReady,
  ops,
  onClose,
}: {
  lead: DashboardLead;
  convexReady: boolean;
  ops: OpsActions;
  onClose: () => void;
}) {
  const createQuote = useMutation(api.marketplace.createQuote);
  const [title, setTitle] = useState(`Quote for ${lead.customerName}`);
  const [lines, setLines] = useState<QuoteLine[]>([
    { label: lead.itemTitle || "Service visit", qty: 1, unitPrice: 900 },
  ]);
  const [discount, setDiscount] = useState(0);
  const [validDays, setValidDays] = useState(7);
  const [followUpDays, setFollowUpDays] = useState(1);

  const subtotal = lines.reduce(
    (sum, line) => sum + Math.max(0, line.qty) * Math.max(0, line.unitPrice),
    0
  );
  const total = Math.max(0, subtotal - discount);
  const canSend =
    convexReady &&
    lines.some((line) => line.label.trim().length > 0) &&
    ops.rowStates[lead._id] !== "saving";

  function updateLine(index: number, patch: Partial<QuoteLine>) {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...patch } : line))
    );
  }
  function addLine() {
    setLines((current) => [...current, { label: "", qty: 1, unitPrice: 0 }]);
  }
  function removeLine(index: number) {
    setLines((current) =>
      current.length > 1 ? current.filter((_, i) => i !== index) : current
    );
  }

  async function send() {
    if (!canSend) return;
    await ops.runAction(
      lead._id,
      "quote",
      () =>
        createQuote({
          placeId: lead.placeId as never,
          leadId: lead._id as never,
          ...(lead.contactId ? { contactId: lead.contactId as never } : {}),
          ...(lead.itemId ? { itemId: lead.itemId as never } : {}),
          title: title.trim() || `Quote for ${lead.customerName}`,
          lineItems: lines
            .filter((line) => line.label.trim().length > 0)
            .map((line) => ({
              label: line.label.trim(),
              qty: line.qty,
              unitPrice: line.unitPrice,
            })),
          ...(discount > 0 ? { discount } : {}),
          validDays,
          followUpDays,
        }),
      `${lead.customerName} · ${formatCurrency(total)}`
    );
    onClose();
  }

  return (
    <Modal
      onClose={onClose}
      titleId="quote-builder-title"
      className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-xl bg-card p-5 text-card-foreground ring-1 ring-foreground/10"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="quote-builder-title" className="text-lg font-semibold">
            Build quote
          </h2>
          <p className="text-sm text-muted-foreground">
            {lead.customerName} · {lead.contactChannel}
          </p>
        </div>
        <Button size="icon" variant="ghost" onClick={onClose} aria-label="Close">
          <X />
        </Button>
      </div>

        <div className="mt-4 space-y-2">
          <Label htmlFor="quote-title">Title</Label>
          <Input
            id="quote-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>

        <div className="mt-4 space-y-2">
          <Label>Line items</Label>
          <div className="space-y-2">
            {lines.map((line, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  value={line.label}
                  placeholder="Labor, parts, callout..."
                  onChange={(event) =>
                    updateLine(index, { label: event.target.value })
                  }
                  className="flex-1"
                />
                <Input
                  type="number"
                  inputMode="numeric"
                  aria-label="Quantity"
                  value={line.qty}
                  min={0}
                  className="w-16 text-center"
                  onChange={(event) =>
                    updateLine(index, { qty: Number(event.target.value) || 0 })
                  }
                />
                <Input
                  type="number"
                  inputMode="numeric"
                  aria-label="Unit price"
                  value={line.unitPrice}
                  min={0}
                  className="w-24 text-center"
                  onChange={(event) =>
                    updateLine(index, {
                      unitPrice: Number(event.target.value) || 0,
                    })
                  }
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Remove line"
                  disabled={lines.length <= 1}
                  onClick={() => removeLine(index)}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={addLine}>
            <Plus />
            Add line item
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          <div className="space-y-2">
            <Label htmlFor="quote-discount">Discount</Label>
            <Input
              id="quote-discount"
              type="number"
              inputMode="numeric"
              value={discount}
              min={0}
              onChange={(event) => setDiscount(Number(event.target.value) || 0)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="quote-valid">Valid (days)</Label>
            <Input
              id="quote-valid"
              type="number"
              inputMode="numeric"
              value={validDays}
              min={1}
              onChange={(event) => setValidDays(Number(event.target.value) || 1)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="quote-followup">Follow-up (days)</Label>
            <Input
              id="quote-followup"
              type="number"
              inputMode="numeric"
              value={followUpDays}
              min={1}
              onChange={(event) =>
                setFollowUpDays(Number(event.target.value) || 1)
              }
            />
          </div>
        </div>

        <div className="mt-4 rounded-lg bg-muted/50 p-3">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>Subtotal</span>
            <span>{formatCurrency(subtotal)}</span>
          </div>
          {discount > 0 ? (
            <div className="mt-1 flex items-center justify-between text-sm text-muted-foreground">
              <span>Discount</span>
              <span>-{formatCurrency(discount)}</span>
            </div>
          ) : null}
          <Separator className="my-2" />
          <div className="flex items-center justify-between font-semibold">
            <span>Total</span>
            <span>{formatCurrency(total)}</span>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={send} disabled={!canSend}>
            <Send />
            Send quote
          </Button>
        </div>
        {!convexReady ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Convex is not configured, so this quote cannot be sent.
          </p>
        ) : null}
    </Modal>
  );
}
