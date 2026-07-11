"use client";

import Link from "next/link";
import {
  FormEvent,
  type ReactNode,
  useCallback,
  useMemo,
  useState,
} from "react";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Banknote,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  Database,
  ExternalLink,
  Filter,
  Loader2,
  MessageSquare,
  Plus,
  QrCode,
  Repeat,
  Send,
  Star,
  Tag,
  Trash2,
  UserRoundCheck,
  Wrench,
  X,
  XCircle,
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
import { createPromptPayPayload } from "@/lib/promptpay";
import { qrToSvg } from "@/lib/qr";
import {
  makeEventId,
  OPS_ACTION_LABELS,
  type OpsActionKey,
  type OpsEvent,
  type RowActionState,
} from "@/lib/ops-actions";

export type OpsActions = {
  rowStates: Record<string, RowActionState>;
  events: OpsEvent[];
  runAction: (
    rowId: string,
    action: OpsActionKey,
    fn: () => Promise<unknown>,
    detail?: string
  ) => Promise<void>;
};

// Per-row action state + operational event log. Keeps action feedback local to
// the row and records a lightweight audit trail operators can scan.
function useOpsActions(): OpsActions {
  const [rowStates, setRowStates] = useState<Record<string, RowActionState>>({});
  const [events, setEvents] = useState<OpsEvent[]>([]);

  const runAction = useCallback<OpsActions["runAction"]>(
    async (rowId, action, fn, detail) => {
      setRowStates((current) => ({ ...current, [rowId]: "saving" }));
      try {
        await fn();
        setRowStates((current) => ({ ...current, [rowId]: "success" }));
        setEvents((current) =>
          [
            {
              id: makeEventId(),
              at: Date.now(),
              action,
              label: OPS_ACTION_LABELS[action],
              detail,
            },
            ...current,
          ].slice(0, 30)
        );
      } catch {
        setRowStates((current) => ({ ...current, [rowId]: "error" }));
      }
    },
    []
  );

  return { rowStates, events, runAction };
}

function ActionFeedback({ state }: { state: RowActionState | undefined }) {
  if (state === "saving") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        Saving
      </span>
    );
  }
  if (state === "success") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-emerald-600">
        <CheckCircle2 className="size-3" />
        Done
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-destructive">
        <AlertCircle className="size-3" />
        Failed
      </span>
    );
  }
  return null;
}

type LeadStatus =
  | "new"
  | "qualified"
  | "quoted"
  | "booked"
  | "completed"
  | "review_requested"
  | "lost";

type PricePath =
  | "fixed_price"
  | "estimate_range"
  | "site_assessment_required"
  | "emergency_callout";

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
  pricePath?: PricePath;
  firstResponseAt?: number;
  lostReason?: string;
  source?: string;
  campaign?: string;
  itemTitle?: string;
  itemCategory?: string;
  createdAt: number;
};

type DashboardBooking = {
  _id: string;
  placeId?: string;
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

type DashboardPlace = {
  _id: string;
  name?: string;
  phone?: string;
};

type DashboardQuote = {
  _id: string;
  title: string;
  status: string;
  total: number;
  currency: string;
  token?: string;
  validUntil?: number;
  respondedAt?: number;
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

type DashboardNotification = {
  _id: string;
  type: string;
  status: string;
  channel: string;
  message: string;
  scheduledAt: number;
  lastResult?: string;
};

type DashboardData = {
  places: DashboardPlace[];
  leads: DashboardLead[];
  bookings: DashboardBooking[];
  quotes: DashboardQuote[];
  jobs: DashboardJob[];
  payments: DashboardPayment[];
  reminders: DashboardReminder[];
  reviews: Array<{ _id: string; status: string; rating?: number }>;
  cases: Array<{ _id: string; summary: string; status: string }>;
  notifications: DashboardNotification[];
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
    queuedNotifications?: number;
    avgResponseTimeSec?: number;
    overdueLeads?: number;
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
  places: [
    { _id: "demo-place-1", name: "Bangkok Home Fix", phone: "089-555-0188" },
  ],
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
      pricePath: "estimate_range",
      firstResponseAt: 1783181700000,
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
      placeId: "demo-place-1",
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
      placeId: "demo-place-1",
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
      token: "quote_demo_1",
      validUntil: 1783789200000,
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
  notifications: [
    {
      _id: "demo-notification-1",
      type: "booking_confirmation",
      status: "sent",
      channel: "line",
      message: "Booking confirmed for Anan R. — 2026-07-05 Afternoon 13:00-16:00.",
      scheduledAt: 1783180800000,
      lastResult: "simulated delivery (no transport configured)",
    },
    {
      _id: "demo-notification-2",
      type: "review_request",
      status: "sent",
      channel: "line",
      message: "Thanks Anan R.! How did we do? Leave a quick review.",
      scheduledAt: 1783188000000,
      lastResult: "simulated delivery (no transport configured)",
    },
    {
      _id: "demo-notification-3",
      type: "reminder_24h",
      status: "queued",
      channel: "line",
      message: "Reminder: your service is tomorrow — 2026-07-05 Morning 09:00-12:00.",
      scheduledAt: 1783094400000,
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
    queuedNotifications: 1,
    avgResponseTimeSec: 900,
    overdueLeads: 1,
    revenue: 900,
    avgJobValue: 900,
    quoteAcceptanceRate: 0,
    completionRate: 50,
  },
};

const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  booking_confirmation: "Booking confirmation",
  reminder_24h: "Reminder (24h)",
  reminder_final: "Final reminder",
  en_route: "En-route notice",
  review_request: "Review request",
  book_again: "Book-again reminder",
  quote_follow_up: "Quote follow-up",
};

const PRICE_PATH_LABELS: Record<PricePath, string> = {
  fixed_price: "Fixed price",
  estimate_range: "Estimate range",
  site_assessment_required: "Site assessment",
  emergency_callout: "Emergency callout",
};

const PRICE_PATH_OPTIONS: PricePath[] = [
  "fixed_price",
  "estimate_range",
  "site_assessment_required",
  "emergency_callout",
];

// Human-friendly first-response duration for the dashboard KPI.
function formatResponseTime(seconds: number | undefined): string {
  if (!seconds || seconds <= 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
}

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

function normalizeDashboard(data?: Partial<DashboardData>): DashboardData {
  if (!data) return fallback;
  return {
    places: data.places ?? fallback.places,
    leads: data.leads ?? fallback.leads,
    bookings: data.bookings ?? fallback.bookings,
    quotes: data.quotes ?? fallback.quotes,
    jobs: data.jobs ?? fallback.jobs,
    payments: data.payments ?? fallback.payments,
    reminders: data.reminders ?? fallback.reminders,
    reviews: data.reviews ?? fallback.reviews,
    cases: data.cases ?? fallback.cases,
    notifications: data.notifications ?? [],
    metrics: { ...fallback.metrics, ...data.metrics },
  };
}

export function AdminDashboard() {
  const convexReady = useConvexReady();
  const data = useQuery(
    api.marketplace.getOpsDashboard,
    convexReady ? {} : "skip"
  );
  // Deployments can briefly serve an older additive dashboard shape while
  // Convex functions roll forward. Normalize missing collections so one stale
  // payload cannot crash the entire command center.
  const dashboard = normalizeDashboard(data as Partial<DashboardData> | undefined);
  const ops = useOpsActions();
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

        <DemoSeedBar convexReady={convexReady} />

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
            <div className="mt-3 grid grid-cols-2 gap-2 text-center text-sm sm:grid-cols-3 lg:grid-cols-6">
              <Pressure
                label="Open leads"
                value={dashboard.metrics.openLeads ?? openLeads(dashboard)}
              />
              <Pressure
                label="Overdue"
                value={dashboard.metrics.overdueLeads ?? overdueLeads(dashboard, now)}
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

        <MobileSectionNav />

        <div
          id="needs-action"
          className="mt-6 grid scroll-mt-16 gap-6 xl:grid-cols-[1.4fr_0.6fr]"
        >
          <StagePanel
            icon={<ClipboardList />}
            title="Needs action"
            empty="No urgent work is waiting."
            nextAction="Keep an eye on new leads, quote views, unpaid completed jobs, and low reviews."
            rows={needsActionRows}
          />
          <div id="activity" className="scroll-mt-16">
            <EventLogPanel events={ops.events} />
          </div>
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
          <div id="leads" className="scroll-mt-16">
            <LeadInbox leads={filteredLeads} convexReady={convexReady} ops={ops} now={now} />
          </div>
          <div id="dispatch" className="scroll-mt-16">
            <PipelinePanel
              dashboard={dashboard}
              convexReady={convexReady}
              ops={ops}
            />
          </div>
        </div>

        <CollapsibleStages>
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
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!convexReady || ops.rowStates[reminder._id] === "saving"}
                      onClick={() =>
                        ops.runAction(
                          reminder._id,
                          "retention_sent",
                          () =>
                            updateRetentionReminderStatus({
                              reminderId: reminder._id as never,
                              status: "sent",
                            }),
                          reminder.serviceLabel
                        )
                      }
                    >
                      Mark sent
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!convexReady || ops.rowStates[reminder._id] === "saving"}
                      onClick={() =>
                        ops.runAction(
                          reminder._id,
                          "retention_dismissed",
                          () =>
                            updateRetentionReminderStatus({
                              reminderId: reminder._id as never,
                              status: "dismissed",
                            }),
                          reminder.serviceLabel
                        )
                      }
                    >
                      Dismiss
                    </Button>
                    <ActionFeedback state={ops.rowStates[reminder._id]} />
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
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!convexReady || ops.rowStates[item._id] === "saving"}
                      onClick={() =>
                        ops.runAction(
                          item._id,
                          "case_resolved",
                          () =>
                            resolveCustomerServiceCase({
                              caseId: item._id as never,
                            }),
                          item.summary
                        )
                      }
                    >
                      Resolve
                    </Button>
                    <ActionFeedback state={ops.rowStates[item._id]} />
                  </div>
                ) : undefined,
            }))}
          />
          <StagePanel
            icon={<Send />}
            title="Notifications"
            empty="No queued messages yet."
            nextAction="Bookings, reminders, en-route notices, review requests, and quote follow-ups queue here and send on the cron sweep."
            rows={dashboard.notifications.map((notification) => ({
              id: notification._id,
              title: NOTIFICATION_TYPE_LABELS[notification.type] ?? notification.type,
              meta: `${notification.channel} · ${
                notification.status === "queued"
                  ? `due ${new Date(notification.scheduledAt).toLocaleString("en-GB")}`
                  : notification.lastResult || notification.message
              }`,
              status: notification.status,
              priority: notification.status === "failed" ? "high" : "normal",
            }))}
          />
        </CollapsibleStages>
      </div>
    </main>
  );
}

// Mobile-only quick navigation. On a 390px viewport the operator can jump
// straight to needs-action, leads, dispatch, or the stage panels instead of
// scrolling the full command center. Hidden on lg+ where everything fits.
function MobileSectionNav() {
  const links: Array<[string, string]> = [
    ["Needs action", "#needs-action"],
    ["Activity", "#activity"],
    ["Leads", "#leads"],
    ["Dispatch", "#dispatch"],
    ["Stages", "#stages"],
  ];
  return (
    <nav className="sticky top-0 z-30 -mx-4 mt-6 border-y border-border bg-background/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden">
      <div className="flex gap-2 overflow-x-auto">
        {links.map(([label, href]) => (
          <a
            key={href}
            href={href}
            className="whitespace-nowrap rounded-full border border-border px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}

// The lower stage grid (bookings, jobs, payments, reviews, retention, cases) is
// dense and long on mobile. Collapse it behind a toggle on small screens so the
// admin reaches needs-action and dispatch without endless scrolling; on lg+ it
// always renders as the full multi-column grid.
function CollapsibleStages({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section id="stages" className="mt-6 scroll-mt-16">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="mb-3 flex w-full items-center justify-between rounded-lg border border-border p-3 text-left lg:hidden"
      >
        <span className="text-sm font-medium">
          Stage panels · bookings, jobs, payments, reviews, retention, cases
        </span>
        <ChevronDown
          className={`size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div
        className={
          open
            ? "grid gap-6 lg:grid-cols-2 xl:grid-cols-3"
            : "hidden gap-6 lg:grid lg:grid-cols-2 xl:grid-cols-3"
        }
      >
        {children}
      </div>
    </section>
  );
}

function DemoSeedBar({ convexReady }: { convexReady: boolean }) {
  const seedInfo = useQuery(api.seed.getSeedInfo, convexReady ? {} : "skip");
  const seedDemoWorkflow = useMutation(api.seed.seedDemoWorkflow);
  const [state, setState] = useState<"idle" | "seeding" | "done" | "error">(
    "idle"
  );
  const seeded = Boolean(
    seedInfo && "seeded" in seedInfo && seedInfo.seeded
  );
  const placeSlug =
    seedInfo && "placeSlug" in seedInfo ? seedInfo.placeSlug : undefined;

  async function runSeed() {
    if (!convexReady) return;
    setState("seeding");
    try {
      await seedDemoWorkflow({});
      setState("done");
    } catch {
      setState("error");
    }
  }

  return (
    <Card className="mb-5 border-dashed p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 text-muted-foreground">
            <Database className="size-5" />
          </span>
          <div>
            <p className="font-medium">Demo / QA workflow data</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Seed a deterministic place, lead, quote, booking, assigned job,
              paid job, review, and retention reminder so the technician route
              and full funnel are reviewable without manual setup.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!convexReady || state === "seeding"}
            onClick={runSeed}
          >
            {state === "seeding" ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Database />
            )}
            {seeded ? "Re-seed demo workflow" : "Seed demo workflow"}
          </Button>
          <Button asChild size="sm" variant={seeded ? "default" : "secondary"}>
            <Link href="/tech/jobs/demo">
              <Wrench />
              Open technician job
            </Link>
          </Button>
          {seeded && placeSlug ? (
            <Button asChild size="sm" variant="ghost">
              <Link href={`/places/${placeSlug}`}>
                Demo place
                <ExternalLink />
              </Link>
            </Button>
          ) : null}
        </div>
      </div>
      {state === "done" ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-emerald-600">
          <CheckCircle2 className="size-4" />
          Seeded. Open the technician job to run the status/photo/completion
          flow.
        </p>
      ) : null}
      {state === "error" ? (
        <p className="mt-3 text-sm text-destructive">
          Could not seed demo workflow. Check that Convex is running.
        </p>
      ) : null}
      {!convexReady ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Convex is not configured. Run `pnpm exec convex dev` to enable
          seeding.
        </p>
      ) : null}
    </Card>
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
    ["Avg response", formatResponseTime(dashboard.metrics.avgResponseTimeSec)],
    ["Quote win", `${dashboard.metrics.quoteAcceptanceRate}%`],
    ["Completion", `${dashboard.metrics.completionRate}%`],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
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

type QuoteLine = { label: string; qty: number; unitPrice: number };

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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quote builder"
    >
      <Card className="max-h-[90vh] w-full max-w-lg overflow-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Build quote</h2>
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
      </Card>
    </div>
  );
}

function PipelinePanel({
  dashboard,
  convexReady,
  ops,
}: {
  dashboard: DashboardData;
  convexReady: boolean;
  ops: OpsActions;
}) {
  const acceptBooking = useMutation(api.marketplace.acceptBookingRequest);
  const assignJob = useMutation(api.marketplace.assignJob);
  const collectPayment = useMutation(api.marketplace.collectPayment);
  const [techName, setTechName] = useState("Somchai");
  const [payingBooking, setPayingBooking] = useState<DashboardBooking | null>(
    null
  );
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
    await ops.runAction(
      assignable._id,
      "assign",
      () =>
        assignJob({
          bookingId: assignable._id as never,
          technicianName: techName,
        }),
      `${techName} → ${assignable.customerName}`
    );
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
          disabled={
            !convexReady ||
            !nextBooking ||
            (nextBooking ? ops.rowStates[nextBooking._id] === "saving" : false)
          }
          feedback={
            nextBooking ? (
              <ActionFeedback state={ops.rowStates[nextBooking._id]} />
            ) : null
          }
          onClick={() =>
            nextBooking
              ? ops.runAction(
                  nextBooking._id,
                  "accept",
                  () =>
                    acceptBooking({ bookingId: nextBooking._id as never }),
                  nextBooking.customerName
                )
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
            <Button
              type="submit"
              disabled={
                !convexReady ||
                !assignable ||
                (assignable ? ops.rowStates[assignable._id] === "saving" : false)
              }
            >
              Assign
            </Button>
          </div>
          <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            {assignable
              ? `${assignable.customerName} · ${assignable.status}`
              : "No confirmed booking to assign."}
            {assignable ? (
              <ActionFeedback state={ops.rowStates[assignable._id]} />
            ) : null}
          </p>
        </form>

        <ActionBlock
          title="Collect payment"
          description={
            payable
              ? `${payable.customerName} · ${formatCurrency(payable.priceTotal, payable.currency)}`
              : "Complete a job before collecting payment."
          }
          disabled={
            !convexReady ||
            !payable ||
            (payable ? ops.rowStates[payable._id] === "saving" : false)
          }
          feedback={
            payable ? <ActionFeedback state={ops.rowStates[payable._id]} /> : null
          }
          onClick={() => (payable ? setPayingBooking(payable) : undefined)}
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
            meta: `${formatCurrency(quote.total, quote.currency)} · ${quoteNextAction(quote)}`,
            status: quote.status,
            priority:
              quote.status === "sent" ||
              quote.status === "viewed" ||
              quote.status === "accepted"
                ? "high"
                : "normal",
            action: quote.token ? (
              <CopyQuoteLink token={quote.token} />
            ) : undefined,
          }))}
        />
      </div>
      {payingBooking ? (
        <PaymentCollector
          booking={payingBooking}
          promptPayId={
            dashboard.places.find(
              (place) => place._id === payingBooking.placeId
            )?.phone ?? dashboard.places[0]?.phone
          }
          convexReady={convexReady}
          ops={ops}
          collectPayment={collectPayment}
          onClose={() => setPayingBooking(null)}
        />
      ) : null}
    </Card>
  );
}

function quoteNextAction(quote: DashboardQuote): string {
  switch (quote.status) {
    case "draft":
      return "Finish and send";
    case "sent":
      return "Awaiting customer — share link / follow up";
    case "viewed":
      return "Customer viewed — follow up";
    case "accepted":
      return "Accepted — schedule & confirm in Bookings";
    case "converted":
      return "In booking path";
    case "declined":
      return "Declined — re-quote or mark lead lost";
    case "expired":
      return "Expired — send a fresh quote";
    default:
      return "Review";
  }
}

type PaymentMethod = "promptpay" | "cash" | "transfer";

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  promptpay: "PromptPay",
  cash: "Cash",
  transfer: "Bank transfer",
};

// Payment collection modal: choose method, edit amount, flag a tax invoice, and
// show a scannable PromptPay QR (generated on the client) when relevant.
function PaymentCollector({
  booking,
  promptPayId,
  convexReady,
  ops,
  collectPayment,
  onClose,
}: {
  booking: DashboardBooking;
  promptPayId?: string;
  convexReady: boolean;
  ops: OpsActions;
  collectPayment: (args: {
    bookingId: never;
    method: PaymentMethod;
    amount?: number;
    taxInvoiceRequested?: boolean;
  }) => Promise<unknown>;
  onClose: () => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>("promptpay");
  const [amount, setAmount] = useState(booking.priceTotal);
  const [taxInvoice, setTaxInvoice] = useState(false);

  const saving = ops.rowStates[booking._id] === "saving";
  const canCollect = convexReady && amount > 0 && !saving;
  const showQr = method === "promptpay" && !!promptPayId && amount > 0;

  const promptPayPayload = useMemo(
    () =>
      showQr && promptPayId
        ? createPromptPayPayload(promptPayId, amount)
        : null,
    [amount, promptPayId, showQr]
  );

  async function collect() {
    if (!canCollect) return;
    await ops.runAction(
      booking._id,
      "payment",
      () =>
        collectPayment({
          bookingId: booking._id as never,
          method,
          amount,
          taxInvoiceRequested: taxInvoice,
        }),
      `${booking.customerName} · ${PAYMENT_METHOD_LABELS[method]} · ${formatCurrency(amount, booking.currency)}`
    );
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Collect payment"
    >
      <Card className="max-h-[90vh] w-full max-w-md overflow-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Collect payment</h2>
            <p className="text-sm text-muted-foreground">
              {booking.customerName} · {booking.itemTitle || "Service"}
            </p>
          </div>
          <Button size="icon" variant="ghost" onClick={onClose} aria-label="Close">
            <X />
          </Button>
        </div>

        <div className="mt-4 space-y-2">
          <Label>Method</Label>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map(
              (option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={method === option}
                  onClick={() => setMethod(option)}
                  className={`rounded-lg border px-3 py-2 text-sm ${
                    method === option
                      ? "border-foreground bg-foreground text-background"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {PAYMENT_METHOD_LABELS[option]}
                </button>
              )
            )}
          </div>
        </div>

        <div className="mt-4 space-y-2">
          <Label htmlFor="payment-amount">Amount ({booking.currency})</Label>
          <Input
            id="payment-amount"
            type="number"
            inputMode="numeric"
            min={0}
            value={amount}
            onChange={(event) => setAmount(Number(event.target.value) || 0)}
          />
        </div>

        <label className="mt-4 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 rounded border-border"
            checked={taxInvoice}
            onChange={(event) => setTaxInvoice(event.target.checked)}
          />
          Customer requests a tax invoice
        </label>

        {method === "promptpay" ? (
          <div className="mt-4 rounded-lg border border-border p-4 text-center">
            <div className="flex items-center justify-center gap-2 text-sm font-medium">
              <QrCode className="size-4" />
              PromptPay QR
            </div>
            {promptPayPayload ? (
              <>
                <div className="mt-3 flex justify-center">
                  <PromptPayQr payload={promptPayPayload} />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Scan to pay {formatCurrency(amount, booking.currency)} · ID{" "}
                  {promptPayId}
                </p>
              </>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Add a PromptPay ID (merchant phone) and amount to show a QR.
              </p>
            )}
          </div>
        ) : null}

        <div className="mt-5 flex items-center justify-end gap-2">
          <ActionFeedback state={ops.rowStates[booking._id]} />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={collect} disabled={!canCollect}>
            <Banknote />
            Collect {formatCurrency(amount, booking.currency)}
          </Button>
        </div>
        {!convexReady ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Convex is not configured, so this payment cannot be recorded.
          </p>
        ) : null}
      </Card>
    </div>
  );
}

// Renders a PromptPay EMVCo payload as a scannable QR using the dependency-free
// encoder in lib/qr. Error-correction level M matches typical PromptPay QRs.
function PromptPayQr({ payload }: { payload: string }) {
  const { size, path } = useMemo(() => qrToSvg(payload, "M"), [payload]);
  const quiet = 4;
  const dimension = size + quiet * 2;
  return (
    <svg
      viewBox={`${-quiet} ${-quiet} ${dimension} ${dimension}`}
      className="h-44 w-44"
      role="img"
      aria-label="PromptPay payment QR code"
      shapeRendering="crispEdges"
    >
      <rect
        x={-quiet}
        y={-quiet}
        width={dimension}
        height={dimension}
        fill="#ffffff"
      />
      <path d={path} fill="#000000" />
    </svg>
  );
}

function CopyQuoteLink({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={async () => {
        const url =
          typeof window !== "undefined"
            ? `${window.location.origin}/quote/${token}`
            : `/quote/${token}`;
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Link copied" : "Copy quote link"}
    </Button>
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
  feedback,
}: {
  title: string;
  description: string;
  disabled: boolean;
  onClick: () => void;
  feedback?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          {feedback ? <div className="mt-2">{feedback}</div> : null}
        </div>
        <Button size="sm" disabled={disabled} onClick={onClick}>
          Run
        </Button>
      </div>
    </div>
  );
}

function EventLogPanel({ events }: { events: OpsEvent[] }) {
  return (
    <Card className="p-5">
      <SectionTitle
        icon={<Activity />}
        title="Activity log"
        count={events.length}
      />
      <div className="mt-4 space-y-2">
        {events.length === 0 ? (
          <EmptyState
            title="No actions yet this session."
            action="Qualify a lead, send a quote, accept a booking, assign, collect payment, or resolve a case to see it logged here."
          />
        ) : null}
        {events.map((event) => (
          <div
            key={event.id}
            className="flex items-start justify-between gap-3 rounded-lg border border-border p-2.5"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium">{event.label}</p>
              {event.detail ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {event.detail}
                </p>
              ) : null}
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">
              {new Date(event.at).toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>
        ))}
      </div>
    </Card>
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

// Fallback overdue calc used only when the query does not supply the metric
// (e.g. demo mode). Matches the 2h first-response SLA in getOpsDashboard.
function overdueLeads(dashboard: DashboardData, now: number) {
  const SLA_MS = 2 * 60 * 60 * 1000;
  return dashboard.leads.filter(
    (lead) =>
      lead.status === "new" &&
      lead.firstResponseAt === undefined &&
      now - lead.createdAt > SLA_MS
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
