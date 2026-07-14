"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import {
  ArrowLeft,
  Banknote,
  CalendarCheck,
  ClipboardList,
  Filter,
  HeartPulse,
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

const RESOLUTION_OPTIONS = [
  { value: "apology", label: "Apology" },
  { value: "redo_visit", label: "Redo visit" },
  { value: "partial_refund", label: "Partial refund" },
  { value: "full_refund", label: "Full refund" },
  { value: "goodwill_credit", label: "Goodwill credit" },
  { value: "no_fault_found", label: "No fault found" },
  { value: "customer_unreachable", label: "Customer unreachable" },
  { value: "escalated", label: "Escalated" },
] as const;

const OUTCOME_OPTIONS = [
  { value: "resolved", label: "Resolved" },
  { value: "no_response", label: "No response" },
  { value: "rebooked", label: "Rebooked" },
  { value: "refunded", label: "Refunded" },
  { value: "escalated", label: "Escalated" },
] as const;

function RecoveryResolveControl({
  disabled,
  onResolve,
}: {
  disabled: boolean;
  onResolve: (code: string) => void;
}) {
  const [code, setCode] = useState("");
  return (
    <span className="flex items-center gap-1">
      <select
        aria-label="Resolution code"
        className="h-8 rounded-md border border-border bg-background px-2 text-xs"
        value={code}
        onChange={(event) => setCode(event.target.value)}
      >
        <option value="" disabled>
          Resolution…
        </option>
        {RESOLUTION_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        variant="outline"
        disabled={disabled || !code}
        onClick={() => onResolve(code)}
      >
        Resolve
      </Button>
    </span>
  );
}

function RecoveryOutcomeControl({
  disabled,
  onRecord,
}: {
  disabled: boolean;
  onRecord: (outcome: string) => void;
}) {
  const [outcome, setOutcome] = useState("");
  return (
    <span className="flex items-center gap-1">
      <select
        aria-label="7-day outcome"
        className="h-8 rounded-md border border-border bg-background px-2 text-xs"
        value={outcome}
        onChange={(event) => setOutcome(event.target.value)}
      >
        <option value="" disabled>
          Outcome…
        </option>
        {OUTCOME_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        variant="outline"
        disabled={disabled || !outcome}
        onClick={() => onRecord(outcome)}
      >
        Record
      </Button>
    </span>
  );
}

type RateShape = { numerator: number; denominator: number; rate: number | null };

type PassportReportData = {
  report: {
    assetCoverage: RateShape & { drilldown: { uncoveredJobIds: string[] } };
    carePlans: {
      treatment: { drafted: number; sent: number; converted: number; conversion: RateShape };
      control: { drafted: number; sent: number; converted: number; conversion: RateShape };
      genericReminderConversion: RateShape;
    };
    recovery: {
      opened: number;
      ownedRate: RateShape;
      firstResponseWithinSla: RateShape;
      resolvedWithCode: RateShape;
      outcomeChecksDue: number;
    };
    reviewFunnel: {
      requested: number;
      submitted: number;
      positive: number;
      destinationInvited: number;
      destinationClicked: number;
    };
  };
  reconciliation: {
    reconciled: boolean;
    rows: Array<{ metric: string; primary: number; secondary: number; reconciled: boolean }>;
  };
};

function formatRate(rate: RateShape) {
  return rate.rate === null
    ? "–"
    : `${Math.round(rate.rate * 100)}% (${rate.numerator}/${rate.denominator})`;
}

type CareDuePlan = {
  id: string;
  status: string;
  serviceLabel: string | null;
  dueAt: number | null;
  experimentPath: "treatment" | "control";
  asset: { displayName: string; location: string } | null;
  property: { label: string } | null;
  contact: { name: string; optOut: boolean } | null;
};

type CareDueData = {
  enabled: boolean;
  now: number;
  counts: {
    overdue: number;
    dueSoon: number;
    paused: number;
    drafts: number;
    converted: number;
  } | null;
  plans: CareDuePlan[];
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
  const demoRecoveryCaseAction = useMutation(
    api.serviceRecovery.demoRecoveryCaseAction
  );
  const careDue = useQuery(
    api.assetCarePlans.listDemoCareDue,
    convexReady ? {} : "skip"
  ) as CareDueData | null | undefined;
  const passportReport = useQuery(
    api.passportReporting.getDemoPassportReport,
    convexReady ? {} : "skip"
  ) as PassportReportData | null | undefined;
  const demoCarePlanAction = useMutation(api.assetCarePlans.demoCarePlanAction);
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

        {passportReport ? (
          <Card className="mt-6 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HeartPulse className="size-4" />
                <h2 className="font-semibold">Passport pilot report</h2>
              </div>
              <Badge
                variant={passportReport.reconciliation.reconciled ? "default" : "destructive"}
              >
                {passportReport.reconciliation.reconciled
                  ? "Metrics reconcile"
                  : `${passportReport.reconciliation.rows.filter((r) => !r.reconciled).length} reconciliation issues`}
              </Badge>
            </div>
            <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Asset history coverage</p>
                <p className="mt-1 font-medium">
                  {formatRate(passportReport.report.assetCoverage)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Completed jobs with an asset attached (target ≥80%)
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Care conversion (treatment)</p>
                <p className="mt-1 font-medium">
                  {formatRate(passportReport.report.carePlans.treatment.conversion)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Generic reminder: {formatRate(passportReport.report.carePlans.genericReminderConversion)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Recovery SLA</p>
                <p className="mt-1 font-medium">
                  {formatRate(passportReport.report.recovery.firstResponseWithinSla)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Owned: {formatRate(passportReport.report.recovery.ownedRate)} ·
                  outcome checks due: {passportReport.report.recovery.outcomeChecksDue}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Review funnel</p>
                <p className="mt-1 font-medium">
                  {passportReport.report.reviewFunnel.requested} →{" "}
                  {passportReport.report.reviewFunnel.submitted} →{" "}
                  {passportReport.report.reviewFunnel.destinationInvited} →{" "}
                  {passportReport.report.reviewFunnel.destinationClicked}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  requested → submitted → invited → clicked (posted is never inferred)
                </p>
              </div>
            </div>
          </Card>
        ) : null}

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
            icon={<HeartPulse />}
            title="Care due"
            empty="No asset care plans yet. Complete a job with a serviced asset to draft one."
            nextAction={
              careDue?.counts
                ? `Overdue ${careDue.counts.overdue} · due in 30d ${careDue.counts.dueSoon} · drafts ${careDue.counts.drafts} · booked again ${careDue.counts.converted}`
                : "Asset care plans send one named reminder per plan; open the Customer Passport for full context."
            }
            rows={(careDue?.plans ?? []).map((plan) => {
              const overdue =
                plan.status === "scheduled" &&
                plan.dueAt !== null &&
                plan.dueAt < (careDue?.now ?? now);
              const careAction = (
                action: "schedule" | "send_now" | "pause" | "resume" | "dismiss" | "callback",
                eventKey: "care_scheduled" | "care_sent" | "care_paused" | "care_resumed" | "care_dismissed" | "care_callback"
              ) =>
                ops.runAction(
                  plan.id,
                  eventKey,
                  () =>
                    demoCarePlanAction({
                      planId: plan.id as never,
                      action,
                    }),
                  `${plan.serviceLabel ?? "Routine care"} — ${plan.asset?.displayName ?? "asset"}`
                );
              return {
                id: plan.id,
                title: `${plan.serviceLabel ?? "Routine care"} — ${plan.asset?.displayName ?? "asset"}`,
                meta: [
                  plan.contact?.name,
                  plan.asset?.location,
                  plan.dueAt ? `due ${new Date(plan.dueAt).toLocaleDateString("en-GB")}` : "no date",
                  plan.experimentPath === "control" ? "control cohort" : null,
                  plan.contact?.optOut ? "opted out" : null,
                ]
                  .filter(Boolean)
                  .join(" · "),
                status: plan.status,
                priority: overdue ? ("high" as const) : ("normal" as const),
                action:
                  plan.experimentPath === "treatment" &&
                  ["draft", "scheduled", "paused"].includes(plan.status) ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {plan.status === "draft" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!convexReady || ops.rowStates[plan.id] === "saving"}
                          onClick={() => careAction("schedule", "care_scheduled")}
                        >
                          Schedule
                        </Button>
                      ) : null}
                      {plan.status === "scheduled" ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!convexReady || ops.rowStates[plan.id] === "saving"}
                            onClick={() => careAction("send_now", "care_sent")}
                          >
                            Send now
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={!convexReady || ops.rowStates[plan.id] === "saving"}
                            onClick={() => careAction("pause", "care_paused")}
                          >
                            Pause
                          </Button>
                        </>
                      ) : null}
                      {plan.status === "paused" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!convexReady || ops.rowStates[plan.id] === "saving"}
                          onClick={() => careAction("resume", "care_resumed")}
                        >
                          Resume
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!convexReady || ops.rowStates[plan.id] === "saving"}
                        onClick={() => careAction("callback", "care_callback")}
                      >
                        Callback
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!convexReady || ops.rowStates[plan.id] === "saving"}
                        onClick={() => careAction("dismiss", "care_dismissed")}
                      >
                        Dismiss
                      </Button>
                      <ActionFeedback state={ops.rowStates[plan.id]} />
                    </div>
                  ) : undefined,
              };
            })}
          />
          <StagePanel
            icon={<MessageSquare />}
            title="Customer service"
            empty="No open cases."
            nextAction="Low internal reviews open owned recovery cases; respond within one business day and resolve with a code."
            rows={dashboard.cases.map((item) => {
              const responseOverdue =
                item.status === "open" &&
                !item.firstRespondedAt &&
                typeof item.responseDueAt === "number" &&
                item.responseDueAt < now;
              const outcomeDue =
                item.status === "resolved" &&
                !item.outcome &&
                typeof item.outcomeCheckAt === "number" &&
                item.outcomeCheckAt <= now;
              const metaParts = [
                item.status === "open" && item.responseDueAt
                  ? item.firstRespondedAt
                    ? "responded"
                    : `respond by ${new Date(item.responseDueAt).toLocaleString("en-GB")}`
                  : null,
                responseOverdue ? "SLA overdue" : null,
                item.resolutionCode ? `resolved: ${item.resolutionCode}` : null,
                item.outcome ? `outcome: ${item.outcome}` : outcomeDue ? "7-day outcome check due" : null,
              ].filter(Boolean);
              return {
                id: item._id,
                title: item.summary,
                meta: metaParts.length > 0 ? metaParts.join(" · ") : "service recovery",
                status: item.status,
                priority:
                  item.status === "open" || outcomeDue
                    ? ("high" as const)
                    : ("low" as const),
                action:
                  item.status === "open" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {!item.firstRespondedAt ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!convexReady || ops.rowStates[item._id] === "saving"}
                          onClick={() =>
                            ops.runAction(
                              item._id,
                              "case_responded",
                              () =>
                                demoRecoveryCaseAction({
                                  caseId: item._id as never,
                                  action: "respond",
                                }),
                              item.summary
                            )
                          }
                        >
                          Mark responded
                        </Button>
                      ) : null}
                      <RecoveryResolveControl
                        disabled={!convexReady || ops.rowStates[item._id] === "saving"}
                        onResolve={(code) =>
                          ops.runAction(
                            item._id,
                            "case_resolved",
                            () =>
                              demoRecoveryCaseAction({
                                caseId: item._id as never,
                                action: "resolve",
                                resolutionCode: code as never,
                              }),
                            item.summary
                          )
                        }
                      />
                      <ActionFeedback state={ops.rowStates[item._id]} />
                    </div>
                  ) : outcomeDue ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <RecoveryOutcomeControl
                        disabled={!convexReady || ops.rowStates[item._id] === "saving"}
                        onRecord={(outcome) =>
                          ops.runAction(
                            item._id,
                            "case_outcome",
                            () =>
                              demoRecoveryCaseAction({
                                caseId: item._id as never,
                                action: "outcome",
                                outcome: outcome as never,
                              }),
                            item.summary
                          )
                        }
                      />
                      <ActionFeedback state={ops.rowStates[item._id]} />
                    </div>
                  ) : undefined,
              };
            })}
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
