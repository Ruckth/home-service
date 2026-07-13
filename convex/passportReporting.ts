import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { isCustomerCarePassportEnabled } from "./customerCarePassport";
import { requireUnauthenticatedOpsEnabled } from "./demoOps";
import { AuthorizationError, requireMembership } from "./permissions";

// Phase 5: pilot measurement. Every aggregate exposes its numerator and
// denominator, a bounded drill-down of the records behind it, and a
// reconciliation section that recomputes headline counts a second way from
// source tables (bookings, payments, reviews, automation runs). Cohort
// comparisons are honest: treatment and control are reported side by side and
// never blended.

const SCAN_LIMIT = 5000;
const DRILLDOWN_LIMIT = 50;

type RateMetric = { numerator: number; denominator: number; rate: number | null };

function rateMetric(numerator: number, denominator: number): RateMetric {
  return {
    numerator,
    denominator,
    rate: denominator === 0 ? null : numerator / denominator,
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

function inWindow(value: number | undefined, from: number, to: number) {
  return typeof value === "number" && value >= from && value <= to;
}

async function loadReportData(ctx: QueryCtx, placeId: Id<"places">) {
  const [jobs, bookings, events, plans, reminders, reviews, cases, runs] =
    await Promise.all([
      ctx.db.query("jobs").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("bookings").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("assetServiceEvents").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("assetCarePlans").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("retentionReminders").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("reviews").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("customerServiceCases").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("automationRuns").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
    ]);
  return { jobs, bookings, events, plans, reminders, reviews, cases, runs };
}

async function buildPassportReport(
  ctx: QueryCtx,
  placeId: Id<"places">,
  from: number,
  to: number
) {
  const d = await loadReportData(ctx, placeId);
  const truncated = Object.values(d).some((rows) => rows.length >= SCAN_LIMIT);

  // ---- Asset history coverage --------------------------------------------
  // Completed jobs in the window vs completed jobs with at least one asset
  // service event. Coverage target for the pilot is ≥80% by week 4.
  const completedJobs = d.jobs.filter((job) =>
    inWindow(job.completedAt, from, to)
  );
  const jobIdsWithEvents = new Set(
    d.events.filter((event) => event.jobId).map((event) => event.jobId as string)
  );
  const coveredJobs = completedJobs.filter((job) => jobIdsWithEvents.has(job._id));
  const uncoveredJobIds = completedJobs
    .filter((job) => !jobIdsWithEvents.has(job._id))
    .slice(0, DRILLDOWN_LIMIT)
    .map((job) => job._id);

  // ---- Care plan funnel, split by cohort -----------------------------------
  const plansInWindow = d.plans.filter((plan) =>
    inWindow(plan.createdAt, from, to)
  );
  const cohortFunnel = (path: "treatment" | "control") => {
    const cohort = plansInWindow.filter((plan) => plan.experimentPath === path);
    const sent = cohort.filter(
      (plan) => plan.sentAt !== undefined || plan.status === "sent" || plan.status === "converted"
    );
    const converted = cohort.filter((plan) => plan.status === "converted");
    return {
      drafted: cohort.length,
      scheduled: cohort.filter((plan) => plan.status === "scheduled").length,
      sent: sent.length,
      converted: converted.length,
      dismissed: cohort.filter((plan) => plan.status === "dismissed").length,
      paused: cohort.filter((plan) => plan.status === "paused").length,
      conversion: rateMetric(converted.length, sent.length),
    };
  };

  // Generic reminder conversion (the comparison baseline; creation-time
  // cohort, delivered = sent or converted — mirrors the Phase 0 baseline).
  const remindersInWindow = d.reminders.filter((reminder) =>
    inWindow(reminder.createdAt, from, to)
  );
  const deliveredReminders = remindersInWindow.filter(
    (reminder) => reminder.status === "sent" || reminder.status === "converted"
  );
  const convertedReminders = deliveredReminders.filter(
    (reminder) => reminder.status === "converted"
  );

  // ---- Repeat booking by asset category ------------------------------------
  const assetCache = new Map<string, Doc<"serviceAssets"> | null>();
  const categoryFor = async (assetId: Id<"serviceAssets">) => {
    const key = assetId as string;
    if (!assetCache.has(key)) assetCache.set(key, await ctx.db.get(assetId));
    return assetCache.get(key)?.category ?? "unknown";
  };
  const repeatByCategory: Record<
    string,
    { sent: number; converted: number }
  > = {};
  for (const plan of plansInWindow) {
    if (plan.experimentPath !== "treatment") continue;
    const wasSent =
      plan.sentAt !== undefined || plan.status === "sent" || plan.status === "converted";
    if (!wasSent) continue;
    const category = await categoryFor(plan.assetId);
    repeatByCategory[category] ??= { sent: 0, converted: 0 };
    repeatByCategory[category]!.sent += 1;
    if (plan.status === "converted") repeatByCategory[category]!.converted += 1;
  }

  // ---- Time to recovery -----------------------------------------------------
  const casesInWindow = d.cases.filter((row) => inWindow(row.createdAt, from, to));
  const owned = casesInWindow.filter((row) => row.ownerUserId);
  const responded = casesInWindow.filter((row) => row.firstRespondedAt);
  const respondedInSla = responded.filter(
    (row) => row.responseDueAt && row.firstRespondedAt! <= row.responseDueAt
  );
  // SLA denominator covers every case whose deadline has been decided: those
  // that got a first response, plus open cases already past their deadline
  // without one. A breached-but-unresponded case must drag the rate down, not
  // hide in the drill-down.
  const overdueUnresponded = casesInWindow.filter(
    (row) =>
      !row.firstRespondedAt &&
      row.responseDueAt !== undefined &&
      row.responseDueAt < Date.now()
  );
  const slaEvaluable = responded.length + overdueUnresponded.length;
  const resolved = casesInWindow.filter((row) => row.status === "resolved");
  const resolvedWithCode = resolved.filter((row) => row.resolutionCode);
  const outcomesDue = resolved.filter(
    (row) => !row.outcome && row.outcomeCheckAt !== undefined && row.outcomeCheckAt <= Date.now()
  );
  const slaBreachedCaseIds = casesInWindow
    .filter(
      (row) =>
        row.responseDueAt !== undefined &&
        !row.firstRespondedAt &&
        row.responseDueAt < Date.now() &&
        row.status === "open"
    )
    .slice(0, DRILLDOWN_LIMIT)
    .map((row) => row._id);

  // ---- Review-request funnel -----------------------------------------------
  const reviewsInWindow = d.reviews.filter((row) => inWindow(row.createdAt, from, to));
  const internalReviews = reviewsInWindow.filter((row) => row.channel === "internal");
  const submitted = internalReviews.filter((row) => row.status === "submitted");
  const positive = submitted.filter((row) => (row.rating ?? 0) >= 4);
  const invited = internalReviews.filter((row) => row.destinationInvitedAt);
  const clicked = internalReviews.filter((row) => row.destinationClickedAt);
  const suppressedRuns = d.runs.filter(
    (run) =>
      run.rule === "review_request" &&
      run.status === "suppressed" &&
      inWindow(run.createdAt, from, to)
  );

  return {
    window: { from, to, inclusive: true as const },
    assetCoverage: {
      ...rateMetric(coveredJobs.length, completedJobs.length),
      drilldown: { uncoveredJobIds },
    },
    carePlans: {
      treatment: cohortFunnel("treatment"),
      control: cohortFunnel("control"),
      genericReminderConversion: rateMetric(
        convertedReminders.length,
        deliveredReminders.length
      ),
      drilldown: {
        overduePlanIds: d.plans
          .filter(
            (plan) =>
              plan.status === "scheduled" &&
              plan.dueAt !== undefined &&
              plan.dueAt < Date.now()
          )
          .slice(0, DRILLDOWN_LIMIT)
          .map((plan) => plan._id),
      },
    },
    repeatByCategory,
    recovery: {
      opened: casesInWindow.length,
      ownedRate: rateMetric(owned.length, casesInWindow.length),
      firstResponseWithinSla: rateMetric(respondedInSla.length, slaEvaluable),
      medianTimeToFirstResponseMs: median(
        responded.map((row) => row.firstRespondedAt! - row.createdAt)
      ),
      medianTimeToResolveMs: median(
        resolved
          .filter((row) => row.resolvedAt)
          .map((row) => row.resolvedAt! - row.createdAt)
      ),
      resolvedWithCode: rateMetric(resolvedWithCode.length, resolved.length),
      outcomeChecksDue: outcomesDue.length,
      drilldown: { slaBreachedCaseIds },
    },
    reviewFunnel: {
      requested: internalReviews.length,
      submitted: submitted.length,
      positive: positive.length,
      destinationInvited: invited.length,
      destinationClicked: clicked.length,
      suppressed: suppressedRuns.length,
      suppressedByReason: suppressedRuns.reduce<Record<string, number>>(
        (acc, run) => {
          const reason = run.reason ?? "unknown";
          acc[reason] = (acc[reason] ?? 0) + 1;
          return acc;
        },
        {}
      ),
      // Request/click only — a posted public review is never inferred.
      postedReviews: "not_tracked_by_design" as const,
    },
    dataCompleteness: { complete: !truncated, maxRecordsPerSource: SCAN_LIMIT },
  };
}

// Reconciliation: recompute Passport counters a second, independent way from
// source tables and flag disagreement. Guardrail: 0 duplicate messages per
// dedupe key.
async function buildPassportReconciliation(ctx: QueryCtx, placeId: Id<"places">) {
  const d = await loadReportData(ctx, placeId);
  const notifications = await ctx.db
    .query("notifications")
    .withIndex("by_place", (q) => q.eq("placeId", placeId))
    .take(SCAN_LIMIT);
  // A truncated read cannot certify anything: surface it as a failing row so
  // `reconciled: true` is only ever reported for a complete dataset.
  const truncated =
    notifications.length >= SCAN_LIMIT ||
    Object.values(d).some((rows) => rows.length >= SCAN_LIMIT);

  // Care reminders: plans that claim "sent" vs ledger rows vs actual queued
  // messages. One plan may have at most one automation run and one message.
  const sentPlans = d.plans.filter((plan) => plan.sentAt !== undefined);
  const careRuns = d.runs.filter((run) => run.rule === "asset_care_reminder");
  const sentCareRuns = careRuns.filter((run) => run.status === "sent");
  const careNotifications = notifications.filter(
    (row) => row.type === "asset_care_reminder"
  );
  // Exact run→message linkage: every ledger row that claims "sent" must point
  // at a notification that still exists and was not cancelled or skipped.
  let sentRunsWithLiveMessage = 0;
  for (const run of sentCareRuns) {
    const linked = run.notificationId
      ? await ctx.db.get(run.notificationId)
      : null;
    if (linked && !["cancelled", "skipped"].includes(linked.status)) {
      sentRunsWithLiveMessage += 1;
    }
  }
  const duplicateCareMessages = Object.values(
    careNotifications.reduce<Record<string, number>>((acc, row) => {
      const key = (row.carePlanId as string | undefined) ?? row._id;
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {})
  ).filter((count) => count > 1).length;
  const duplicateRunKeys = Object.values(
    d.runs.reduce<Record<string, number>>((acc, run) => {
      acc[run.dedupeKey] = (acc[run.dedupeKey] ?? 0) + 1;
      return acc;
    }, {})
  ).filter((count) => count > 1).length;

  // Converted plans must point at a real booking in this workspace.
  const convertedPlans = d.plans.filter((plan) => plan.status === "converted");
  let convertedLinked = 0;
  for (const plan of convertedPlans) {
    if (!plan.convertedBookingId) continue;
    const booking = await ctx.db.get(plan.convertedBookingId);
    if (booking && booking.placeId === placeId) convertedLinked += 1;
  }

  // Recovery invariants.
  const openCases = d.cases.filter((row) => row.status === "open");
  const resolvedCases = d.cases.filter((row) => row.status === "resolved");
  const resolvedWithoutCode = resolvedCases.filter((row) => !row.resolutionCode);
  const openWithoutOwner = openCases.filter((row) => !row.ownerUserId);

  // Path exclusivity: a booking must not have BOTH a delivered generic
  // reminder and a delivered care reminder.
  const deliveredReminderBookings = new Set(
    d.reminders
      .filter((row) => row.status === "sent" || row.status === "converted")
      .map((row) => row.bookingId as string | undefined)
      .filter(Boolean)
  );
  let doubleMessagedBookings = 0;
  for (const run of sentCareRuns) {
    if (run.bookingId && deliveredReminderBookings.has(run.bookingId)) {
      doubleMessagedBookings += 1;
    }
  }

  const rows = [
    {
      metric: "care_reminders_sent",
      primary: sentPlans.length,
      secondary: sentCareRuns.length,
      reconciled: sentPlans.length === sentCareRuns.length,
    },
    {
      metric: "care_runs_linked_to_live_messages",
      primary: sentCareRuns.length,
      secondary: sentRunsWithLiveMessage,
      reconciled: sentCareRuns.length === sentRunsWithLiveMessage,
    },
    {
      metric: "care_messages_without_sent_run",
      primary: careNotifications.filter(
        (row) => !["cancelled", "skipped"].includes(row.status)
      ).length,
      secondary: sentRunsWithLiveMessage,
      reconciled:
        careNotifications.filter(
          (row) => !["cancelled", "skipped"].includes(row.status)
        ).length === sentRunsWithLiveMessage,
    },
    {
      metric: "duplicate_care_messages_per_plan",
      primary: duplicateCareMessages,
      secondary: 0,
      reconciled: duplicateCareMessages === 0,
    },
    {
      metric: "duplicate_automation_dedupe_keys",
      primary: duplicateRunKeys,
      secondary: 0,
      reconciled: duplicateRunKeys === 0,
    },
    {
      metric: "converted_plans_linked_to_bookings",
      primary: convertedPlans.length,
      secondary: convertedLinked,
      reconciled: convertedPlans.length === convertedLinked,
    },
    {
      metric: "resolved_cases_without_code",
      primary: resolvedWithoutCode.length,
      secondary: 0,
      reconciled: resolvedWithoutCode.length === 0,
    },
    {
      metric: "open_cases_without_owner",
      primary: openWithoutOwner.length,
      secondary: 0,
      reconciled: openWithoutOwner.length === 0,
    },
    {
      metric: "bookings_messaged_by_both_paths",
      primary: doubleMessagedBookings,
      secondary: 0,
      reconciled: doubleMessagedBookings === 0,
    },
    {
      metric: "data_completeness",
      primary: truncated ? 1 : 0,
      secondary: 0,
      reconciled: !truncated,
    },
  ];
  return {
    rows,
    reconciled: rows.every((row) => row.reconciled),
    dataComplete: !truncated,
  };
}

function validateWindow(from: number, to: number) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
    throw new ConvexError({
      code: "INVALID",
      message: "Report dates must be finite timestamps with from before or equal to to.",
    });
  }
}

export const getPassportReport = query({
  args: { placeId: v.id("places"), from: v.number(), to: v.number() },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "reports.read");
    validateWindow(args.from, args.to);
    return buildPassportReport(ctx, args.placeId, args.from, args.to);
  },
});

export const reconcilePassport = query({
  args: { placeId: v.id("places") },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "reports.read");
    return buildPassportReconciliation(ctx, args.placeId);
  },
});

// Demo ops adapter for the unauthenticated console.
const DEMO_SEED_SLUG = "demo-seed-ac";

export const getDemoPassportReport = query({
  args: {},
  handler: async (ctx) => {
    requireUnauthenticatedOpsEnabled();
    const place = await ctx.db
      .query("places")
      .withIndex("by_slug", (q) => q.eq("slug", DEMO_SEED_SLUG))
      .unique();
    if (!place || !(await isCustomerCarePassportEnabled(ctx, place._id))) {
      throw new AuthorizationError("FORBIDDEN");
    }
    const to = Date.now();
    const from = to - 365 * 24 * 60 * 60 * 1000;
    const [report, reconciliation] = await Promise.all([
      buildPassportReport(ctx, place._id, from, to),
      buildPassportReconciliation(ctx, place._id),
    ]);
    return { report, reconciliation };
  },
});
