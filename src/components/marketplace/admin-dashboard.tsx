"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import {
  ArrowLeft,
  Banknote,
  CalendarCheck,
  ClipboardList,
  Filter,
  MessageSquare,
  Repeat,
  Send,
  Star,
} from "lucide-react";
import { useMutation, useQuery } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { useConvexReady } from "@/components/marketplace/convex-provider";
import { api } from "../../../convex/_generated/api";
import { formatCurrency } from "@/lib/booking";
import {
  makeEventId,
  OPS_ACTION_LABELS,
  type OpsEvent,
  type RowActionState,
} from "@/lib/ops-actions";

import {
  ActionFeedback,
  EventLogPanel,
  Field,
  FunnelStrip,
  KpiGrid,
  MobileSectionNav,
  Pressure,
  StagePanel,
} from "@/components/marketplace/admin/dashboard-primitives";
import { CollapsibleStages } from "@/components/marketplace/admin/collapsible-stages";
import { DemoSeedBar } from "@/components/marketplace/admin/demo-seed-bar";
import { LeadInbox } from "@/components/marketplace/admin/lead-inbox";
import { PipelinePanel } from "@/components/marketplace/admin/pipeline-panel";
import {
  buildNeedsActionRows,
  NOTIFICATION_TYPE_LABELS,
  normalizeDashboard,
  openLeads,
  overdueLeads,
  pendingQuotes,
  unpaidCompleted,
} from "@/components/marketplace/admin/dashboard-data";
import type { DashboardData, OpsActions } from "@/components/marketplace/admin/types";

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
              href: booking.contactId
                ? `/admin/customers/${booking.contactId}`
                : undefined,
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
