import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";

import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}
const modules = import.meta.glob("./**/*.*s");

const DAY = 24 * 60 * 60 * 1000;

async function seedPlace(
  t: ReturnType<typeof convexTest>,
  slug: string
): Promise<Id<"places">> {
  return t.run(async (ctx) =>
    ctx.db.insert("places", {
      name: slug,
      slug,
      tagline: "",
      description: "",
      city: "Bangkok",
      area: "Central",
      coverImageUrl: "https://example.com/c.jpg",
      galleryImageUrls: [],
      isActive: true,
      createdAt: Date.now(),
    })
  );
}

async function ownerOf(
  t: ReturnType<typeof convexTest>,
  placeId: Id<"places">,
  subject: string
) {
  const owner = t.withIdentity({
    subject,
    name: subject,
    email: `${subject}@example.com`,
  });
  await owner.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId });
  await owner.mutation(
    api.customerCarePassport.updateCustomerCarePassportSettings,
    {
      placeId,
      enabled: true,
      treatmentAllocationPercent: 100,
      reviewDestination: { label: "Google", url: "https://g.page/demo" },
    }
  );
  return owner;
}

// One completed job WITH an asset event + treatment care plan, and one
// completed job WITHOUT any asset history — plus recovery and review rows.
async function seedReportFixture(
  t: ReturnType<typeof convexTest>,
  placeId: Id<"places">
) {
  return t.run(async (ctx) => {
    const now = Date.now();
    const contactId = await ctx.db.insert("contacts", {
      name: "Ploy",
      phone: "+66807770001",
      normalizedPhone: "+66807770001",
      primaryChannel: "phone",
      firstSeenAt: now,
      lastSeenAt: now,
      bookingCount: 2,
    });
    const mkBooking = (summary: string) =>
      ctx.db.insert("bookings", {
        placeId,
        contactId,
        customerName: "Ploy",
        customerContact: "+66807770001",
        contactChannel: "phone" as const,
        scheduledDate: "2026-06-01",
        arrivalWindowStart: "09:00",
        arrivalWindowEnd: "11:00",
        arrivalWindowLabel: "Morning",
        durationMinutes: 90,
        priceTotal: 900,
        currency: "THB",
        bookingModel: "request" as const,
        status: "completed" as const,
        recurrence: "one_off" as const,
        inputSummary: summary,
        createdAt: now - 30 * DAY,
      });
    const coveredBookingId = await mkBooking("AC deep clean");
    const uncoveredBookingId = await mkBooking("Generic visit");
    const mkJob = (bookingId: Id<"bookings">) =>
      ctx.db.insert("jobs", {
        placeId,
        bookingId,
        status: "completed" as const,
        checklist: [],
        beforePhotos: ["https://img/b.jpg"],
        afterPhotos: ["https://img/a.jpg"],
        assignedAt: now - 30 * DAY,
        completedAt: now - 20 * DAY,
      });
    const coveredJobId = await mkJob(coveredBookingId);
    const uncoveredJobId = await mkJob(uncoveredBookingId);

    const propertyId = await ctx.db.insert("customerProperties", {
      placeId,
      contactId,
      label: "Ploy condo",
      confirmedAddress: "Condo 12/3",
      propertyType: "condo",
      createdAt: now,
      updatedAt: now,
    });
    const assetId = await ctx.db.insert("serviceAssets", {
      placeId,
      propertyId,
      contactId,
      category: "hvac_ac_unit",
      displayName: "Master bedroom AC",
      location: "Master bedroom",
      status: "active",
      details: { kind: "hvac_ac_unit" },
      createdAt: now,
      updatedAt: now,
    });
    const eventId = await ctx.db.insert("assetServiceEvents", {
      placeId,
      contactId,
      propertyId,
      assetId,
      bookingId: coveredBookingId,
      jobId: coveredJobId,
      serviceType: "AC deep clean",
      workPerformed: "Deep cleaned",
      beforePhotoUrls: [],
      afterPhotoUrls: [],
      dedupeKey: `closeout:${coveredJobId}:${assetId}`,
      sourceTable: "jobs",
      sourceId: coveredJobId,
      occurredAt: now - 20 * DAY,
      createdAt: now - 20 * DAY,
    });
    const planId = await ctx.db.insert("assetCarePlans", {
      placeId,
      contactId,
      propertyId,
      assetId,
      sourceServiceEventId: eventId,
      cadence: "default",
      serviceLabel: "AC deep clean",
      dueAt: now - DAY,
      status: "scheduled",
      experimentPath: "treatment",
      assignmentKey: contactId,
      dedupeKey: `care:closeout:${coveredJobId}:${assetId}`,
      bookAgainToken: "care_report_token",
      createdAt: now - 20 * DAY,
      updatedAt: now - DAY,
    });
    return {
      contactId,
      coveredJobId,
      uncoveredJobId,
      coveredBookingId,
      uncoveredBookingId,
      assetId,
      planId,
    };
  });
}

describe("passport reporting", () => {
  test("report exposes coverage, cohort funnel, recovery SLAs, and review funnel with drill-downs", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "report-core");
    const owner = await ownerOf(t, placeId, "owner-report-core");
    const fx = await seedReportFixture(t, placeId);

    // Deliver the care reminder, then convert it via Book Again.
    await t.mutation(internal.assetCarePlans.processDueCarePlans, {});
    await t.run(async (ctx) => {
      const plan = await ctx.db.get(fx.planId);
      await ctx.db.patch(fx.planId, {
        status: "converted",
        convertedBookingId: fx.coveredBookingId,
        convertedAt: Date.now(),
        bookAgainToken: plan!.bookAgainToken,
      });
    });

    // Recovery: negative feedback on the uncovered booking, respond + resolve.
    const { caseId } = await owner.mutation(
      api.retention.recordSatisfactionFeedback,
      { placeId, bookingId: fx.uncoveredBookingId, rating: 2 }
    );
    await owner.mutation(api.serviceRecovery.recordRecoveryResponse, {
      placeId,
      caseId: caseId!,
    });
    await owner.mutation(api.serviceRecovery.resolveRecoveryCase, {
      placeId,
      caseId: caseId!,
      resolutionCode: "redo_visit",
    });

    // Review funnel: positive submitted review with invitation + click.
    await t.run(async (ctx) =>
      ctx.db.insert("reviews", {
        placeId,
        bookingId: fx.coveredBookingId,
        contactId: fx.contactId,
        channel: "internal",
        token: "review_report_token",
        status: "requested",
        createdAt: Date.now(),
      })
    );
    await t.mutation(api.marketplace.submitInternalReview, {
      token: "review_report_token",
      rating: 5,
    });
    await t.mutation(api.marketplace.trackReviewDestinationClick, {
      token: "review_report_token",
    });

    const report = await owner.query(api.passportReporting.getPassportReport, {
      placeId,
      from: Date.now() - 60 * DAY,
      to: Date.now(),
    });

    // Coverage: 1 of 2 completed jobs has asset history; the uncovered job is
    // in the drill-down.
    expect(report.assetCoverage).toMatchObject({ numerator: 1, denominator: 2 });
    expect(report.assetCoverage.drilldown.uncoveredJobIds).toContain(
      fx.uncoveredJobId
    );

    // Cohort funnel: treatment sent + converted; control untouched.
    expect(report.carePlans.treatment).toMatchObject({
      drafted: 1,
      sent: 1,
      converted: 1,
    });
    expect(report.carePlans.control.drafted).toBe(0);
    expect(report.repeatByCategory.hvac_ac_unit).toMatchObject({
      sent: 1,
      converted: 1,
    });

    // Recovery: owned, responded within SLA, resolved with a code.
    expect(report.recovery.opened).toBe(1);
    expect(report.recovery.ownedRate).toMatchObject({ numerator: 1, denominator: 1 });
    expect(report.recovery.firstResponseWithinSla).toMatchObject({
      numerator: 1,
      denominator: 1,
    });
    expect(report.recovery.resolvedWithCode).toMatchObject({
      numerator: 1,
      denominator: 1,
    });
    expect(report.recovery.medianTimeToFirstResponseMs).not.toBeNull();

    // Review funnel: request → submit → invite → click, no posted inference.
    expect(report.reviewFunnel).toMatchObject({
      requested: 1,
      submitted: 1,
      positive: 1,
      destinationInvited: 1,
      destinationClicked: 1,
      postedReviews: "not_tracked_by_design",
    });
  });

  test("reconciliation passes on a consistent dataset and flags a manufactured drift", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "report-reconcile");
    const owner = await ownerOf(t, placeId, "owner-report-reconcile");
    const fx = await seedReportFixture(t, placeId);
    await t.mutation(internal.assetCarePlans.processDueCarePlans, {});

    const clean = await owner.query(api.passportReporting.reconcilePassport, {
      placeId,
    });
    expect(clean.reconciled).toBe(true);

    // Manufacture drift: a resolved case without a resolution code (as if a
    // bypass path existed). Reconciliation must catch it.
    await t.run(async (ctx) =>
      ctx.db.insert("customerServiceCases", {
        placeId,
        contactId: fx.contactId,
        type: "complaint",
        priority: "high",
        status: "resolved",
        summary: "Bypassed resolution",
        createdAt: Date.now(),
        resolvedAt: Date.now(),
      })
    );
    const dirty = await owner.query(api.passportReporting.reconcilePassport, {
      placeId,
    });
    expect(dirty.reconciled).toBe(false);
    expect(
      dirty.rows.find((row) => row.metric === "resolved_cases_without_code")!
        .reconciled
    ).toBe(false);
    expect(clean.dataComplete).toBe(true);
  });

  test("overdue unresponded cases drag the SLA rate down instead of hiding", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "report-sla");
    const owner = await ownerOf(t, placeId, "owner-report-sla");
    const fx = await seedReportFixture(t, placeId);

    // Case 1: responded within SLA. Case 2: past deadline, no response.
    const first = await owner.mutation(api.retention.recordSatisfactionFeedback, {
      placeId,
      bookingId: fx.coveredBookingId,
      rating: 2,
    });
    await owner.mutation(api.serviceRecovery.recordRecoveryResponse, {
      placeId,
      caseId: first.caseId!,
    });
    const second = await owner.mutation(
      api.retention.recordSatisfactionFeedback,
      { placeId, bookingId: fx.uncoveredBookingId, rating: 1 }
    );
    await t.run(async (ctx) =>
      ctx.db.patch(second.caseId!, { responseDueAt: Date.now() - 1000 })
    );

    const report = await owner.query(api.passportReporting.getPassportReport, {
      placeId,
      from: Date.now() - 60 * DAY,
      to: Date.now(),
    });
    expect(report.recovery.firstResponseWithinSla).toMatchObject({
      numerator: 1,
      denominator: 2,
    });
    expect(report.recovery.drilldown.slaBreachedCaseIds).toContain(
      second.caseId
    );
  });

  test("report access requires reports.read and a valid window", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "report-auth");
    const owner = await ownerOf(t, placeId, "owner-report-auth");

    const stranger = t.withIdentity({ subject: "stranger-report" });
    await expect(
      stranger.query(api.passportReporting.getPassportReport, {
        placeId,
        from: 0,
        to: Date.now(),
      })
    ).rejects.toThrow();

    await expect(
      owner.query(api.passportReporting.getPassportReport, {
        placeId,
        from: Date.now(),
        to: 0,
      })
    ).rejects.toThrow(/finite timestamps/i);
  });
});
