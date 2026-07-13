import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { nextBusinessDayDue } from "./serviceRecovery";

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
  subject: string,
  { enablePassport = false, destination = false } = {}
) {
  const owner = t.withIdentity({
    subject,
    name: subject,
    email: `${subject}@example.com`,
  });
  await owner.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId });
  if (enablePassport) {
    await owner.mutation(
      api.customerCarePassport.updateCustomerCarePassportSettings,
      {
        placeId,
        enabled: true,
        treatmentAllocationPercent: 50,
        ...(destination
          ? { reviewDestination: { label: "Google", url: "https://g.page/demo" } }
          : {}),
      }
    );
  }
  return owner;
}

async function insertContact(
  t: ReturnType<typeof convexTest>,
  phone: string
): Promise<Id<"contacts">> {
  return t.run(async (ctx) =>
    ctx.db.insert("contacts", {
      name: "Ploy",
      phone,
      normalizedPhone: phone,
      primaryChannel: "phone",
      firstSeenAt: Date.now(),
      lastSeenAt: Date.now(),
      bookingCount: 1,
    })
  );
}

async function insertBooking(
  t: ReturnType<typeof convexTest>,
  placeId: Id<"places">,
  contactId: Id<"contacts">
): Promise<Id<"bookings">> {
  return t.run(async (ctx) =>
    ctx.db.insert("bookings", {
      placeId,
      contactId,
      customerName: "Ploy",
      customerContact: "080-000-0001",
      contactChannel: "phone",
      scheduledDate: "2026-06-01",
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "11:00",
      arrivalWindowLabel: "Morning",
      durationMinutes: 120,
      priceTotal: 900,
      currency: "THB",
      bookingModel: "request",
      status: "completed",
      recurrence: "one_off",
      inputSummary: "AC deep clean",
      createdAt: Date.now(),
    })
  );
}

describe("service recovery: accountable case lifecycle", () => {
  test("negative feedback opens an owned case with a response deadline", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "recovery-open");
    const owner = await ownerOf(t, placeId, "owner-recovery-open");
    const contactId = await insertContact(t, "+66809990001");
    const bookingId = await insertBooking(t, placeId, contactId);

    const res = await owner.mutation(api.retention.recordSatisfactionFeedback, {
      placeId,
      bookingId,
      rating: 2,
      comment: "Leak came back",
    });
    expect(res.outcome).toBe("recovery");

    const row = (await t.run(async (ctx) => ctx.db.get(res.caseId!)))!;
    expect(row.status).toBe("open");
    expect(row.ownerUserId).toBeTruthy();
    expect(row.assignedAt).toBeTruthy();
    expect(row.responseDueAt).toBeGreaterThan(row.createdAt);
    expect(row.responseDueAt! - row.createdAt).toBeLessThanOrEqual(2 * DAY);
  });

  test("resolution requires a code; first response records once; outcome follows", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "recovery-resolve");
    const owner = await ownerOf(t, placeId, "owner-recovery-resolve");
    const contactId = await insertContact(t, "+66809990002");
    const bookingId = await insertBooking(t, placeId, contactId);
    const { caseId } = await owner.mutation(
      api.retention.recordSatisfactionFeedback,
      { placeId, bookingId, rating: 1 }
    );

    // First response is recorded once (idempotent).
    const first = await owner.mutation(api.serviceRecovery.recordRecoveryResponse, {
      placeId,
      caseId: caseId!,
      note: "Called the customer, redo scheduled",
    });
    expect(first.deduped).toBe(false);
    const again = await owner.mutation(api.serviceRecovery.recordRecoveryResponse, {
      placeId,
      caseId: caseId!,
    });
    expect(again).toMatchObject({
      firstRespondedAt: first.firstRespondedAt,
      deduped: true,
    });

    // Outcome cannot be recorded before resolution.
    await expect(
      owner.mutation(api.serviceRecovery.recordRecoveryOutcome, {
        placeId,
        caseId: caseId!,
        outcome: "rebooked",
      })
    ).rejects.toThrow();

    await owner.mutation(api.serviceRecovery.resolveRecoveryCase, {
      placeId,
      caseId: caseId!,
      resolutionCode: "redo_visit",
      goodwillAmount: 500,
      followUpNote: "Free redo visit booked for Saturday",
    });
    const resolved = (await t.run(async (ctx) => ctx.db.get(caseId!)))!;
    expect(resolved.status).toBe("resolved");
    expect(resolved.resolutionCode).toBe("redo_visit");
    expect(resolved.goodwillAmount).toBe(500);
    expect(resolved.outcomeCheckAt).toBe(resolved.resolvedAt! + 7 * DAY);

    await owner.mutation(api.serviceRecovery.recordRecoveryOutcome, {
      placeId,
      caseId: caseId!,
      outcome: "rebooked",
    });
    const final = (await t.run(async (ctx) => ctx.db.get(caseId!)))!;
    expect(final.outcome).toBe("rebooked");
  });

  test("recovery queue exposes SLA state and fails closed for outsiders", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "recovery-queue");
    const owner = await ownerOf(t, placeId, "owner-recovery-queue");
    const contactId = await insertContact(t, "+66809990003");
    const bookingId = await insertBooking(t, placeId, contactId);
    const { caseId } = await owner.mutation(
      api.retention.recordSatisfactionFeedback,
      { placeId, bookingId, rating: 2 }
    );
    // Force the deadline into the past → overdue.
    await t.run(async (ctx) =>
      ctx.db.patch(caseId!, { responseDueAt: Date.now() - 1000 })
    );

    const queue = await owner.query(api.serviceRecovery.listRecoveryQueue, {
      placeId,
    });
    expect(queue.counts).toMatchObject({ open: 1, responseOverdue: 1, unassigned: 0 });
    expect(queue.open[0]).toMatchObject({ responseOverdue: true });
    expect(queue.open[0]!.owner!.name).toBe("owner-recovery-queue");

    const stranger = t.withIdentity({ subject: "stranger-recovery" });
    await expect(
      stranger.query(api.serviceRecovery.listRecoveryQueue, { placeId })
    ).rejects.toThrow();
  });

  test("business-day deadline skips Sunday in Bangkok time", () => {
    // 2026-07-11 04:00 UTC is Saturday 11:00 in Bangkok → due Sunday would
    // land on Sunday, so the deadline moves to Monday.
    const saturday = Date.UTC(2026, 6, 11, 4, 0, 0);
    const due = nextBusinessDayDue(saturday);
    const localDay = new Date(due + 7 * 3_600_000).getUTCDay();
    expect(localDay).toBe(1); // Monday
    // A Tuesday deadline stays next-day.
    const monday = Date.UTC(2026, 6, 13, 4, 0, 0);
    expect(nextBusinessDayDue(monday) - monday).toBe(DAY);
  });
});

describe("service recovery: public-review safeguards", () => {
  test("an open recovery case suppresses the positive review invitation", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "recovery-suppress");
    const owner = await ownerOf(t, placeId, "owner-recovery-suppress");
    const contactId = await insertContact(t, "+66809990004");
    // Two bookings: one with negative feedback (opens case), then positive
    // feedback on a second booking for the SAME booking is what matters —
    // use one booking: first negative opens the case, then positive on the
    // same booking must be suppressed by the open case.
    const bookingId = await insertBooking(t, placeId, contactId);
    await owner.mutation(api.retention.recordSatisfactionFeedback, {
      placeId,
      bookingId,
      rating: 2,
    });
    const positive = await owner.mutation(
      api.retention.recordSatisfactionFeedback,
      { placeId, bookingId, rating: 5 }
    );
    // The review_request run for this booking is already suppressed by the
    // negative branch, so the positive branch reports already-handled and no
    // message exists.
    expect(["suppressed", "review_already_handled"]).toContain(positive.outcome);
    const notifications = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect()
    );
    expect(
      notifications.filter((n) => n.type === "review_request")
    ).toHaveLength(0);
  });

  test("open case on a different booking still suppresses that booking's invite", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "recovery-suppress-cross");
    const owner = await ownerOf(t, placeId, "owner-recovery-suppress-cross");
    const contactId = await insertContact(t, "+66809990005");
    const bookingId = await insertBooking(t, placeId, contactId);
    // Open a recovery case directly against this booking (e.g. a complaint),
    // without consuming the review_request dedupe key.
    await t.run(async (ctx) =>
      ctx.db.insert("customerServiceCases", {
        placeId,
        contactId,
        bookingId,
        type: "complaint",
        priority: "high",
        status: "open",
        summary: "Water stain complaint",
        createdAt: Date.now(),
      })
    );
    const positive = await owner.mutation(
      api.retention.recordSatisfactionFeedback,
      { placeId, bookingId, rating: 5 }
    );
    expect(positive.outcome).toBe("suppressed");
    const runs = await t.run(async (ctx) =>
      ctx.db
        .query("automationRuns")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect()
    );
    expect(
      runs.find((r) => r.rule === "review_request")!
    ).toMatchObject({ status: "suppressed", reason: "open_recovery_case" });
  });

  test("passport merchants need a configured destination; with one the invite names it", async () => {
    const t = convexTest(schema, modules);
    // No destination → suppressed.
    const placeA = await seedPlace(t, "recovery-nodest");
    const ownerA = await ownerOf(t, placeA, "owner-recovery-nodest", {
      enablePassport: true,
    });
    const contactA = await insertContact(t, "+66809990006");
    const bookingA = await insertBooking(t, placeA, contactA);
    const suppressed = await ownerA.mutation(
      api.retention.recordSatisfactionFeedback,
      { placeId: placeA, bookingId: bookingA, rating: 5 }
    );
    expect(suppressed.outcome).toBe("suppressed");
    const runsA = await t.run(async (ctx) =>
      ctx.db
        .query("automationRuns")
        .withIndex("by_place", (q) => q.eq("placeId", placeA))
        .collect()
    );
    expect(runsA.find((r) => r.rule === "review_request")!).toMatchObject({
      status: "suppressed",
      reason: "no_review_destination",
    });

    // Destination configured → the invitation carries the https link.
    const placeB = await seedPlace(t, "recovery-dest");
    const ownerB = await ownerOf(t, placeB, "owner-recovery-dest", {
      enablePassport: true,
      destination: true,
    });
    const contactB = await insertContact(t, "+66809990007");
    const bookingB = await insertBooking(t, placeB, contactB);
    const sent = await ownerB.mutation(api.retention.recordSatisfactionFeedback, {
      placeId: placeB,
      bookingId: bookingB,
      rating: 5,
    });
    expect(sent.outcome).toBe("review_requested");
    const notifications = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_place", (q) => q.eq("placeId", placeB))
        .collect()
    );
    const invite = notifications.find((n) => n.type === "review_request")!;
    expect(invite.message).toContain("https://g.page/demo");
  });

  test("public token flow: invitation appears only when eligible and click is tracked once", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "recovery-token");
    await ownerOf(t, placeId, "owner-recovery-token", {
      enablePassport: true,
      destination: true,
    });
    const contactId = await insertContact(t, "+66809990008");
    const bookingId = await insertBooking(t, placeId, contactId);
    const reviewToken = "review_test_token_1";
    await t.run(async (ctx) =>
      ctx.db.insert("reviews", {
        placeId,
        bookingId,
        contactId,
        channel: "internal",
        token: reviewToken,
        status: "requested",
        createdAt: Date.now(),
      })
    );

    // Before submission: no invitation.
    const before = await t.query(api.marketplace.getReviewByToken, {
      token: reviewToken,
    });
    expect(before!.publicReviewInvitation).toBeNull();

    await t.mutation(api.marketplace.submitInternalReview, {
      token: reviewToken,
      rating: 5,
      comment: "Great work",
    });
    const after = await t.query(api.marketplace.getReviewByToken, {
      token: reviewToken,
    });
    expect(after!.publicReviewInvitation).toMatchObject({
      label: "Google",
      url: "https://g.page/demo",
    });

    // Click tracking records once and never flips to "posted".
    await t.mutation(api.marketplace.trackReviewDestinationClick, {
      token: reviewToken,
    });
    const clickedAt = await t.run(async (ctx) => {
      const review = await ctx.db
        .query("reviews")
        .withIndex("by_token", (q) => q.eq("token", reviewToken))
        .first();
      return review!.destinationClickedAt;
    });
    expect(clickedAt).toBeTruthy();
    await t.mutation(api.marketplace.trackReviewDestinationClick, {
      token: reviewToken,
    });
    const clickedAgain = await t.run(async (ctx) => {
      const review = await ctx.db
        .query("reviews")
        .withIndex("by_token", (q) => q.eq("token", reviewToken))
        .first();
      return review!.destinationClickedAt;
    });
    expect(clickedAgain).toBe(clickedAt);
  });

  test("a low public-token score opens an owned case and hides the invitation", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "recovery-token-low");
    await ownerOf(t, placeId, "owner-recovery-token-low", {
      enablePassport: true,
      destination: true,
    });
    const contactId = await insertContact(t, "+66809990009");
    const bookingId = await insertBooking(t, placeId, contactId);
    const reviewToken = "review_test_token_2";
    await t.run(async (ctx) =>
      ctx.db.insert("reviews", {
        placeId,
        bookingId,
        contactId,
        channel: "internal",
        token: reviewToken,
        status: "requested",
        createdAt: Date.now(),
      })
    );
    await t.mutation(api.marketplace.submitInternalReview, {
      token: reviewToken,
      rating: 2,
    });
    const detail = await t.query(api.marketplace.getReviewByToken, {
      token: reviewToken,
    });
    expect(detail!.publicReviewInvitation).toBeNull();

    const cases = await t.run(async (ctx) =>
      ctx.db
        .query("customerServiceCases")
        .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
        .collect()
    );
    expect(cases).toHaveLength(1);
    expect(cases[0]!.ownerUserId).toBeTruthy();
    expect(cases[0]!.responseDueAt).toBeTruthy();

    // An ineligible review (low score) can never record a destination click.
    const clicked = await t.mutation(
      api.marketplace.trackReviewDestinationClick,
      { token: reviewToken }
    );
    expect(clicked).toBeNull();
    const review = await t.run(async (ctx) =>
      ctx.db
        .query("reviews")
        .withIndex("by_token", (q) => q.eq("token", reviewToken))
        .first()
    );
    expect(review!.destinationClickedAt).toBeUndefined();
  });
});
