"use client";

import Link from "next/link";
import { FormEvent, type ReactNode, useMemo, useState } from "react";
import {
  ArrowLeft,
  Banknote,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Filter,
  MessageSquare,
  Repeat,
  Send,
  Star,
  UserRoundCheck,
} from "lucide-react";
import { useMutation, useQuery } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { api } from "../../../convex/_generated/api";
import { formatCurrency } from "@/lib/booking";

type LeadStatus =
  | "new"
  | "qualified"
  | "quoted"
  | "booked"
  | "completed"
  | "review_requested"
  | "lost";

type DashboardLead = {
  _id: string;
  placeId: string;
  contactId?: string;
  itemId?: string;
  customerName: string;
  customerContact: string;
  contactChannel: string;
  problem: string;
  preferredTime?: string;
  status: LeadStatus;
  source?: string;
  campaign?: string;
  itemTitle?: string;
  itemCategory?: string;
  createdAt: number;
};

type DashboardBooking = {
  _id: string;
  customerName: string;
  scheduledDate: string;
  arrivalWindowLabel: string;
  status: string;
  priceTotal: number;
  currency: string;
  source?: string;
  campaign?: string;
  itemTitle?: string;
  itemCategory?: string;
};

type DashboardQuote = {
  _id: string;
  title: string;
  status: string;
  total: number;
  currency: string;
};

type DashboardJob = {
  _id: string;
  bookingId: string;
  technicianName?: string;
  status: string;
  beforePhotos: string[];
  afterPhotos: string[];
};

type DashboardPayment = {
  _id: string;
  bookingId: string;
  amount: number;
  currency: string;
  method: string;
  status: string;
};

type DashboardReminder = {
  _id: string;
  serviceLabel: string;
  dueAt: number;
  status: string;
};

type DashboardData = {
  leads: DashboardLead[];
  bookings: DashboardBooking[];
  quotes: DashboardQuote[];
  jobs: DashboardJob[];
  payments: DashboardPayment[];
  reminders: DashboardReminder[];
  reviews: Array<{ _id: string; status: string; rating?: number }>;
  cases: Array<{ _id: string; summary: string; status: string }>;
  metrics: {
    leads: number;
    quotes: number;
    booked: number;
    assigned: number;
    completed: number;
    paid: number;
    reviews: number;
    repeatCustomers: number;
    openLeads?: number;
    pendingQuotes?: number;
    requestedBookings?: number;
    assignedJobs?: number;
    unpaidCompleted?: number;
    openCases?: number;
    dueReminders?: number;
    revenue: number;
    avgJobValue: number;
    quoteAcceptanceRate: number;
    completionRate: number;
  };
};

type Row = {
  id: string;
  title: string;
  meta: string;
  status: string;
  priority?: "high" | "normal" | "low";
  href?: string;
  action?: ReactNode;
};

const fallback: DashboardData = {
  leads: [
    {
      _id: "demo-lead-1",
      placeId: "demo-place-1",
      customerName: "Kanda S.",
      customerContact: "@kanda-home",
      contactChannel: "line",
      problem: "AC wall unit is leaking after heavy use. Customer sent photos and wants a visit this weekend.",
      preferredTime: "Sat morning",
      status: "new",
      source: "facebook_ads",
      campaign: "rainy-season-ac",
      itemTitle: "AC not cooling / leaking — repair",
      itemCategory: "Air conditioning",
      createdAt: 1783184400000,
    },
    {
      _id: "demo-lead-2",
      placeId: "demo-place-1",
      customerName: "Narin T.",
      customerContact: "089-555-0188",
      contactChannel: "phone",
      problem: "Kitchen sink leak under cabinet. Needs price range before booking.",
      preferredTime: "Today after 5pm",
      status: "qualified",
      source: "google_ads",
      campaign: "emergency-plumbing",
      itemTitle: "Leak inspection and small plumbing repair",
      itemCategory: "Plumbing",
      createdAt: 1783180800000,
    },
  ],
  bookings: [
    {
      _id: "demo-booking-1",
      customerName: "Ploy M.",
      scheduledDate: "2026-07-05",
      arrivalWindowLabel: "Morning 09:00-12:00",
      status: "requested",
      priceTotal: 1400,
      currency: "THB",
      source: "line",
      campaign: "repeat-cleaning",
      itemTitle: "Deep clean",
      itemCategory: "Cleaning",
    },
    {
      _id: "demo-booking-2",
      customerName: "Anan R.",
      scheduledDate: "2026-07-05",
      arrivalWindowLabel: "Afternoon 13:00-16:00",
      status: "completed",
      priceTotal: 900,
      currency: "THB",
      source: "google_ads",
      campaign: "emergency-plumbing",
      itemTitle: "Leak inspection and small plumbing repair",
      itemCategory: "Plumbing",
    },
  ],
  quotes: [
    {
      _id: "demo-quote-1",
      title: "AC leak diagnosis and drain cleaning",
      status: "sent",
      total: 1200,
      currency: "THB",
    },
  ],
  jobs: [
    {
      _id: "demo-job-1",
      bookingId: "demo-booking-2",
      technicianName: "Somchai",
      status: "completed",
      beforePhotos: ["https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=600&q=80"],
      afterPhotos: ["https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80"],
    },
  ],
  payments: [
    {
      _id: "demo-payment-1",
      bookingId: "demo-booking-2",
      amount: 900,
      currency: "THB",
      method: "promptpay",
      status: "paid",
    },
  ],
  reminders: [
    {
      _id: "demo-reminder-1",
      serviceLabel: "Wall unit AC deep clean",
      dueAt: 1798736400000,
      status: "scheduled",
    },
  ],
  reviews: [
    { _id: "demo-review-1", status: "requested" },
    { _id: "demo-review-2", status: "submitted", rating: 3 },
  ],
  cases: [
    {
      _id: "demo-case-1",
      summary: "Low review: customer wants faster arrival notice",
      status: "open",
    },
  ],
  metrics: {
    leads: 2,
    quotes: 1,
    booked: 2,
    assigned: 1,
    completed: 1,
    paid: 1,
    reviews: 2,
    repeatCustomers: 0,
    openLeads: 2,
    pendingQuotes: 1,
    requestedBookings: 1,
    assignedJobs: 0,
    unpaidCompleted: 0,
    openCases: 1,
    dueReminders: 0,
    revenue: 900,
    avgJobValue: 900,
    quoteAcceptanceRate: 0,
    completionRate: 50,
  },
};

const funnelStages = [
  "Lead",
  "Quote",
  "Booked",
  "Assigned",
  "Completed",
  "Paid",
  "Review",
  "Repeat",
];

export function AdminDashboard() {
  const convexReady = useConvexReady();
  const data = useQuery(
    api.marketplace.getOpsDashboard,
    convexReady ? {} : "skip"
  );
  const dashboard = (data as DashboardData | undefined) ?? fallback;
  const updateRetentionReminderStatus = useMutation(
    api.marketplace.updateRetentionReminderStatus
  );
  const resolveCustomerServiceCase = useMutation(
    api.marketplace.resolveCustomerServiceCase
  );
  const [statusFilter, setStatusFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [now] = useState(() => Date.now());
  const needsActionRows = useMemo(
    () => buildNeedsActionRows(dashboard, now),
    [dashboard, now]
  );

  const filteredLeads = useMemo(
    () =>
      dashboard.leads.filter((lead) => {
        const statusMatch = statusFilter === "all" || lead.status === statusFilter;
        const sourceMatch =
          !sourceFilter ||
          (lead.source || "direct").toLowerCase().includes(sourceFilter.toLowerCase());
        const campaignMatch =
          !campaignFilter ||
          (lead.campaign || "").toLowerCase().includes(campaignFilter.toLowerCase());
        const serviceMatch =
          !serviceFilter ||
          [lead.itemTitle, lead.itemCategory, lead.problem]
            .filter(Boolean)
            .some((value) =>
              value?.toLowerCase().includes(serviceFilter.toLowerCase())
            );
        return statusMatch && sourceMatch && campaignMatch && serviceMatch;
      }),
    [campaignFilter, dashboard.leads, serviceFilter, sourceFilter, statusFilter]
  );

  const filteredBookings = useMemo(
    () =>
      dashboard.bookings.filter((booking) => {
        const sourceMatch =
          !sourceFilter ||
          (booking.source || "direct").toLowerCase().includes(sourceFilter.toLowerCase());
        const campaignMatch =
          !campaignFilter ||
          (booking.campaign || "").toLowerCase().includes(campaignFilter.toLowerCase());
        const serviceMatch =
          !serviceFilter ||
          [booking.itemTitle, booking.itemCategory]
            .filter(Boolean)
            .some((value) =>
              value?.toLowerCase().includes(serviceFilter.toLowerCase())
            );
        return sourceMatch && campaignMatch && serviceMatch;
      }),
    [campaignFilter, dashboard.bookings, serviceFilter, sourceFilter]
  );

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6">
        <nav className="mb-5 flex items-center justify-between">
          <Button asChild variant="ghost">
            <Link href="/">
              <ArrowLeft />
              Catalog
            </Link>
          </Button>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline">
              <Link href="/merchant">Post service</Link>
            </Button>
            <Badge variant={convexReady ? "default" : "outline"}>
              {convexReady ? "Convex live" : "Demo mode"}
            </Badge>
          </div>
        </nav>

        <header className="mb-6 grid gap-5 lg:grid-cols-[1fr_420px]">
          <div>
            <Badge variant="outline">Operations command center</Badge>
            <h1 className="mt-3 text-3xl font-semibold">
              Close the work, collect the money, win the next visit.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              A field-service view for fast lead response, quote follow-up,
              dispatch, payment visibility, review recovery, and repeat sales.
            </p>
          </div>
          <Card className="p-4">
            <p className="text-sm font-medium">Today&apos;s pressure points</p>
            <div className="mt-3 grid grid-cols-2 gap-2 text-center text-sm sm:grid-cols-5">
              <Pressure
                label="Open leads"
                value={dashboard.metrics.openLeads ?? openLeads(dashboard)}
              />
              <Pressure
                label="Pending quotes"
                value={dashboard.metrics.pendingQuotes ?? pendingQuotes(dashboard)}
              />
              <Pressure
                label="Unpaid"
                value={dashboard.metrics.unpaidCompleted ?? unpaidCompleted(dashboard)}
              />
              <Pressure
                label="Requests"
                value={dashboard.metrics.requestedBookings ?? 0}
              />
              <Pressure
                label="Callbacks"
                value={dashboard.metrics.dueReminders ?? 0}
              />
            </div>
          </Card>
        </header>

        <FunnelStrip dashboard={dashboard} />
        <KpiGrid dashboard={dashboard} />

        <div className="mt-6">
          <StagePanel
            icon={<ClipboardList />}
            title="Needs action"
            empty="No urgent work is waiting."
            nextAction="Keep an eye on new leads, quote views, unpaid completed jobs, and low reviews."
            rows={needsActionRows}
          />
        </div>

        <Card className="mt-6 p-4">
          <div className="mb-3 flex items-center gap-2">
            <Filter className="size-4" />
            <h2 className="font-semibold">Lead filters</h2>
          </div>
            <div className="grid gap-3 md:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="statusFilter">Status</Label>
              <select
                id="statusFilter"
                className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                {["all", "new", "qualified", "quoted", "booked", "lost"].map(
                  (status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  )
                )}
              </select>
            </div>
            <Field
              id="sourceFilter"
              label="Source"
              value={sourceFilter}
              placeholder="direct, google_ads..."
              onChange={setSourceFilter}
            />
            <Field
              id="campaignFilter"
              label="Campaign"
              value={campaignFilter}
              placeholder="campaign name"
              onChange={setCampaignFilter}
            />
            <Field
              id="serviceFilter"
              label="Service"
              value={serviceFilter}
              placeholder="AC, cleaning, plumbing..."
              onChange={setServiceFilter}
            />
          </div>
        </Card>

        <div className="mt-6 grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <LeadInbox leads={filteredLeads} convexReady={convexReady} />
          <PipelinePanel dashboard={dashboard} convexReady={convexReady} />
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
          <StagePanel
            icon={<CalendarCheck />}
            title="Bookings"
            empty="No customer has selected a slot yet."
            nextAction="Create a booking from the customer page or accept a quote."
            rows={filteredBookings.map((booking) => ({
              id: booking._id,
              title: booking.customerName,
              meta: `${booking.itemTitle || "Service"} · ${booking.scheduledDate} · ${booking.arrivalWindowLabel} · ${formatCurrency(booking.priceTotal, booking.currency)}`,
              status: booking.status,
              priority: booking.status === "requested" ? "high" : "normal",
            }))}
          />
          <StagePanel
            icon={<ClipboardList />}
            title="Jobs"
            empty="No dispatched jobs yet."
            nextAction="Assign a technician from the dispatch panel."
            rows={dashboard.jobs.map((job) => ({
              id: job._id,
              title: job.technicianName || "Unassigned",
              meta: `before ${job.beforePhotos.length} · after ${job.afterPhotos.length}`,
              status: job.status,
              priority:
                job.status === "assigned" || job.status === "on_the_way"
                  ? "high"
                  : "normal",
              href: `/tech/jobs/${job._id}`,
            }))}
          />
          <StagePanel
            icon={<Banknote />}
            title="Payments"
            empty="No payments yet."
            nextAction="Complete a job, then collect PromptPay or cash."
            rows={dashboard.payments.map((payment) => ({
              id: payment._id,
              title: formatCurrency(payment.amount, payment.currency),
              meta: payment.method,
              status: payment.status,
              priority: payment.status === "pending" ? "high" : "low",
            }))}
          />
          <StagePanel
            icon={<Star />}
            title="Reviews"
            empty="No review requests yet."
            nextAction="Paid jobs automatically create review requests."
            rows={dashboard.reviews.map((review) => ({
              id: review._id,
              title: review.rating ? `${review.rating}/5 rating` : "Review request",
              meta: review.rating && review.rating <= 3 ? "follow up required" : "customer feedback",
              status: review.status,
              priority: review.rating && review.rating <= 3 ? "high" : "normal",
            }))}
          />
          <StagePanel
            icon={<Repeat />}
            title="Retention"
            empty="No repeat reminders yet."
            nextAction="Collect payment to schedule a service-cycle reminder."
            rows={dashboard.reminders.map((reminder) => ({
              id: reminder._id,
              title: reminder.serviceLabel,
              meta: `due ${new Date(reminder.dueAt).toLocaleDateString("en-GB")}`,
              status: reminder.status,
              priority:
                reminder.status === "scheduled" && reminder.dueAt < now
                  ? "high"
                  : "normal",
              action:
                reminder.status === "scheduled" ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!convexReady}
                      onClick={() =>
                        updateRetentionReminderStatus({
                          reminderId: reminder._id as never,
                          status: "sent",
                        })
                      }
                    >
                      Mark sent
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!convexReady}
                      onClick={() =>
                        updateRetentionReminderStatus({
                          reminderId: reminder._id as never,
                          status: "dismissed",
                        })
                      }
                    >
                      Dismiss
                    </Button>
                  </div>
                ) : undefined,
            }))}
          />
          <StagePanel
            icon={<MessageSquare />}
            title="Customer service"
            empty="No open cases."
            nextAction="Low internal reviews will create recovery cases."
            rows={dashboard.cases.map((item) => ({
              id: item._id,
              title: item.summary,
              meta: "service recovery",
              status: item.status,
              priority: item.status === "open" ? "high" : "low",
              action:
                item.status === "open" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!convexReady}
                    onClick={() =>
                      resolveCustomerServiceCase({ caseId: item._id as never })
                    }
                  >
                    Resolve
                  </Button>
                ) : undefined,
            }))}
          />
        </div>
      </div>
    </main>
  );
}

function FunnelStrip({ dashboard }: { dashboard: DashboardData }) {
  const values = [
    dashboard.metrics.leads,
    dashboard.metrics.quotes,
    dashboard.metrics.booked,
    dashboard.metrics.assigned,
    dashboard.metrics.completed,
    dashboard.metrics.paid,
    dashboard.metrics.reviews,
    dashboard.metrics.repeatCustomers,
  ];
  return (
    <Card className="mb-4 p-3">
      <div className="grid gap-2 md:grid-cols-8">
        {funnelStages.map((stage, index) => (
          <div key={stage} className="rounded-lg bg-muted/40 p-3">
            <p className="text-xs text-muted-foreground">{stage}</p>
            <p className="mt-1 text-xl font-semibold">{values[index]}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

function KpiGrid({ dashboard }: { dashboard: DashboardData }) {
  const metrics = [
    ["Revenue", formatCurrency(dashboard.metrics.revenue)],
    ["Avg job", formatCurrency(dashboard.metrics.avgJobValue)],
    ["Quote win", `${dashboard.metrics.quoteAcceptanceRate}%`],
    ["Completion", `${dashboard.metrics.completionRate}%`],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {metrics.map(([label, value]) => (
        <Card key={label} className="p-4">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-2 text-2xl font-semibold">{value}</p>
        </Card>
      ))}
    </div>
  );
}

function LeadInbox({
  leads,
  convexReady,
}: {
  leads: DashboardLead[];
  convexReady: boolean;
}) {
  const updateLeadStatus = useMutation(api.marketplace.updateLeadStatus);
  const createQuote = useMutation(api.marketplace.createQuote);
  const [savingId, setSavingId] = useState<string | null>(null);

  async function qualify(lead: DashboardLead) {
    if (!convexReady) return;
    setSavingId(lead._id);
    await updateLeadStatus({ leadId: lead._id as never, status: "qualified" });
    setSavingId(null);
  }

  async function quote(lead: DashboardLead) {
    if (!convexReady) return;
    setSavingId(lead._id);
    await createQuote({
      placeId: lead.placeId as never,
      leadId: lead._id as never,
      ...(lead.contactId ? { contactId: lead.contactId as never } : {}),
      ...(lead.itemId ? { itemId: lead.itemId as never } : {}),
      title: `Quote for ${lead.customerName}`,
      lineItems: [{ label: "Service visit", qty: 1, unitPrice: 900 }],
    });
    setSavingId(null);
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
                  <p className="font-medium">{lead.customerName}</p>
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
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!convexReady || savingId === lead._id}
                onClick={() => qualify(lead)}
              >
                <UserRoundCheck />
                Qualify
              </Button>
              <Button
                size="sm"
                disabled={!convexReady || savingId === lead._id}
                onClick={() => quote(lead)}
              >
                <Send />
                Send quote
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function PipelinePanel({
  dashboard,
  convexReady,
}: {
  dashboard: DashboardData;
  convexReady: boolean;
}) {
  const acceptBooking = useMutation(api.marketplace.acceptBookingRequest);
  const assignJob = useMutation(api.marketplace.assignJob);
  const collectPayment = useMutation(api.marketplace.collectPayment);
  const [techName, setTechName] = useState("Somchai");
  const paidBookingIds = useMemo(
    () =>
      new Set(
        dashboard.payments
          .filter((payment) => payment.status === "paid")
          .map((payment) => payment.bookingId)
      ),
    [dashboard.payments]
  );

  const nextBooking = dashboard.bookings.find(
    (booking) => booking.status === "requested"
  );
  const assignable = dashboard.bookings.find((booking) =>
    ["confirmed", "requested"].includes(booking.status)
  );
  const payable = dashboard.bookings.find(
    (booking) => booking.status === "completed" && !paidBookingIds.has(booking._id)
  );

  async function onAssign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!convexReady || !assignable) return;
    await assignJob({
      bookingId: assignable._id as never,
      technicianName: techName,
    });
  }

  return (
    <Card className="p-5">
      <SectionTitle icon={<CalendarCheck />} title="Dispatch actions" />
      <div className="mt-4 space-y-4">
        <ActionBlock
          title="Accept request"
          description={
            nextBooking
              ? `${nextBooking.customerName} · ${nextBooking.scheduledDate} ${nextBooking.arrivalWindowLabel}`
              : "No requested bookings waiting."
          }
          disabled={!convexReady || !nextBooking}
          onClick={() =>
            nextBooking
              ? acceptBooking({ bookingId: nextBooking._id as never })
              : undefined
          }
        />

        <form onSubmit={onAssign} className="rounded-lg border border-border p-3">
          <Label htmlFor="technicianName">Assign technician</Label>
          <div className="mt-2 flex gap-2">
            <Input
              id="technicianName"
              value={techName}
              onChange={(event) => setTechName(event.target.value)}
            />
            <Button type="submit" disabled={!convexReady || !assignable}>
              Assign
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {assignable
              ? `${assignable.customerName} · ${assignable.status}`
              : "No confirmed booking to assign."}
          </p>
        </form>

        <ActionBlock
          title="Collect payment"
          description={
            payable
              ? `${payable.customerName} · ${formatCurrency(payable.priceTotal, payable.currency)}`
              : "Complete a job before collecting payment."
          }
          disabled={!convexReady || !payable}
          onClick={() =>
            payable
              ? collectPayment({
                  bookingId: payable._id as never,
                  method: "promptpay",
                })
              : undefined
          }
        />

        <Separator />
        <StagePanel
          compact
          icon={<CheckCircle2 />}
          title="Quotes"
          empty="No quotes yet."
          nextAction="Send a quote from any qualified lead."
          rows={dashboard.quotes.map((quote) => ({
            id: quote._id,
            title: quote.title,
            meta: formatCurrency(quote.total, quote.currency),
            status: quote.status,
            priority:
              quote.status === "sent" || quote.status === "viewed"
                ? "high"
                : "normal",
          }))}
        />
      </div>
    </Card>
  );
}

function StagePanel({
  icon,
  title,
  empty,
  nextAction,
  rows,
  compact,
}: {
  icon: ReactNode;
  title: string;
  empty: string;
  nextAction: string;
  rows: Row[];
  compact?: boolean;
}) {
  const content = (
    <>
      <SectionTitle icon={icon} title={title} count={rows.length} />
      <div className="mt-4 space-y-2">
        {rows.length === 0 ? (
          <EmptyState title={empty} action={nextAction} />
        ) : null}
        {rows.map((row) => (
          <div key={row.id} className="rounded-lg border border-border p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {row.href ? <Link href={row.href}>{row.title}</Link> : row.title}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">{row.meta}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <StatusBadge status={row.status} />
                <PriorityBadge priority={row.priority ?? "normal"} />
              </div>
            </div>
            {row.action ? <div className="mt-3">{row.action}</div> : null}
          </div>
        ))}
      </div>
    </>
  );
  if (compact) return <div>{content}</div>;
  return <Card className="p-5">{content}</Card>;
}

function ActionBlock({
  title,
  description,
  disabled,
  onClick,
}: {
  title: string;
  description: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium">{title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <Button size="sm" disabled={disabled} onClick={onClick}>
          Run
        </Button>
      </div>
    </div>
  );
}

function SectionTitle({
  icon,
  title,
  count,
}: {
  icon: ReactNode;
  title: string;
  count?: number;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <span className="[&_svg]:size-5">{icon}</span>
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      {typeof count === "number" ? <Badge variant="outline">{count}</Badge> : null}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const urgent = ["new", "requested", "sent", "viewed", "open", "pending"];
  return (
    <Badge variant={urgent.includes(status) ? "default" : "outline"}>
      {status.replaceAll("_", " ")}
    </Badge>
  );
}

function PriorityBadge({ priority }: { priority: "high" | "normal" | "low" }) {
  if (priority === "low") return <Badge variant="outline">low</Badge>;
  if (priority === "high") return <Badge variant="destructive">needs action</Badge>;
  return <Badge variant="secondary">normal</Badge>;
}

function EmptyState({ title, action }: { title: string; action: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border p-4 text-sm">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-muted-foreground">{action}</p>
    </div>
  );
}

function Pressure({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <p className="text-xl font-semibold">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function Field({
  id,
  label,
  value,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function openLeads(dashboard: DashboardData) {
  return dashboard.leads.filter((lead) =>
    ["new", "qualified"].includes(lead.status)
  ).length;
}

function pendingQuotes(dashboard: DashboardData) {
  return dashboard.quotes.filter((quote) =>
    ["sent", "viewed"].includes(quote.status)
  ).length;
}

function unpaidCompleted(dashboard: DashboardData) {
  const paidBookingIds = new Set(
    dashboard.payments
      .filter((payment) => payment.status === "paid")
      .map((payment) => payment.bookingId)
  );
  return dashboard.bookings.filter(
    (booking) => booking.status === "completed" && !paidBookingIds.has(booking._id)
  ).length;
}

function buildNeedsActionRows(dashboard: DashboardData, now: number): Row[] {
  const paidBookingIds = new Set(
    dashboard.payments
      .filter((payment) => payment.status === "paid")
      .map((payment) => payment.bookingId)
  );

  const leadRows = dashboard.leads
    .filter((lead) => ["new", "qualified"].includes(lead.status))
    .slice(0, 4)
    .map((lead) => ({
      id: `lead-${lead._id}`,
      title: `Lead: ${lead.customerName}`,
      meta: `${lead.contactChannel} · ${lead.source || "direct"} · ${lead.problem}`,
      status: lead.status,
      priority: lead.status === "new" ? "high" : "normal",
    }) satisfies Row);

  const quoteRows = dashboard.quotes
    .filter((quote) => ["sent", "viewed"].includes(quote.status))
    .slice(0, 3)
    .map((quote) => ({
      id: `quote-${quote._id}`,
      title: `Quote follow-up: ${quote.title}`,
      meta: formatCurrency(quote.total, quote.currency),
      status: quote.status,
      priority: "high",
    }) satisfies Row);

  const bookingRows = dashboard.bookings
    .filter((booking) => booking.status === "requested")
    .slice(0, 3)
    .map((booking) => ({
      id: `booking-${booking._id}`,
      title: `Accept booking: ${booking.customerName}`,
      meta: `${booking.scheduledDate} · ${booking.arrivalWindowLabel}`,
      status: booking.status,
      priority: "high",
    }) satisfies Row);

  const unpaidRows = dashboard.bookings
    .filter(
      (booking) =>
        booking.status === "completed" && !paidBookingIds.has(booking._id)
    )
    .slice(0, 3)
    .map((booking) => ({
      id: `unpaid-${booking._id}`,
      title: `Collect payment: ${booking.customerName}`,
      meta: formatCurrency(booking.priceTotal, booking.currency),
      status: "unpaid",
      priority: "high",
    }) satisfies Row);

  const reminderRows = dashboard.reminders
    .filter((reminder) => reminder.status === "scheduled" && reminder.dueAt <= now)
    .slice(0, 3)
    .map((reminder) => ({
      id: `reminder-${reminder._id}`,
      title: `Callback due: ${reminder.serviceLabel}`,
      meta: `due ${new Date(reminder.dueAt).toLocaleDateString("en-GB")}`,
      status: reminder.status,
      priority: "high",
    }) satisfies Row);

  const reviewRows = dashboard.reviews
    .filter((review) => typeof review.rating === "number" && review.rating <= 3)
    .slice(0, 3)
    .map((review) => ({
      id: `review-${review._id}`,
      title: `Recover low review: ${review.rating}/5`,
      meta: "call customer before requesting a public review",
      status: review.status,
      priority: "high",
    }) satisfies Row);

  const caseRows = dashboard.cases
    .filter((item) => item.status === "open")
    .slice(0, 3)
    .map((item) => ({
      id: `case-${item._id}`,
      title: `Case: ${item.summary}`,
      meta: "customer service",
      status: item.status,
      priority: "high",
    }) satisfies Row);

  return [
    ...leadRows,
    ...quoteRows,
    ...bookingRows,
    ...unpaidRows,
    ...reminderRows,
    ...reviewRows,
    ...caseRows,
  ].slice(0, 12);
}
