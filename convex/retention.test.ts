import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}
const modules = import.meta.glob("./**/*.*s");

const OWNER = { subject: "owner-r", name: "Owner", email: "owner-r@example.com" };

async function seedPlace(t: ReturnType<typeof convexTest>): Promise<Id<"places">> {
  return t.run(async (ctx) =>
    ctx.db.insert("places", {
      name: "Retain Co",
      slug: "retain-co",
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

async function ownerOf(t: ReturnType<typeof convexTest>, placeId: Id<"places">) {
  const owner = t.withIdentity(OWNER);
  await owner.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId });
  return owner;
}

async function completedBooking(
  t: ReturnType<typeof convexTest>,
  placeId: Id<"places">,
  contactId?: Id<"contacts">
): Promise<Id<"bookings">> {
  return t.run(async (ctx) =>
    ctx.db.insert("bookings", {
      placeId,
      contactId,
      customerName: "Nok",
      customerContact: "nok@example.com",
      contactChannel: "email",
      scheduledDate: "2026-08-01",
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "11:00",
      arrivalWindowLabel: "Morning",
      durationMinutes: 120,
      priceTotal: 1000,
      currency: "THB",
      bookingModel: "request",
      status: "completed",
      recurrence: "one_off",
      inputSummary: "AC cleaning",
      createdAt: Date.now(),
    })
  );
}

// Drive the shared scheduler through completeJob by assigning + finishing a job.
async function completeThroughJob(
  t: ReturnType<typeof convexTest>,
  owner: ReturnType<ReturnType<typeof convexTest>["withIdentity"]>,
  placeId: Id<"places">,
  bookingId: Id<"bookings">
) {
  const tech = await owner.mutation(api.scheduling.upsertTechnician, {
    placeId,
    name: "Ann",
    skills: [],
  });
  const { jobId } = await owner.mutation(api.scheduling.assignTechnician, {
    placeId,
    bookingId,
    technicianId: tech,
  });
  const job = await t.run(async (ctx) => ctx.db.get(jobId));
  await owner.mutation(api.fieldService.saveJobProgress, {
    placeId,
    jobId,
    beforePhotoUrl: "b.jpg",
    afterPhotoUrl: "a.jpg",
    checklistDone: (job!.checklist as string[]).map((_, i) => i),
  });
  return owner.mutation(api.fieldService.completeJob, {
    placeId,
    jobId,
    completionSummary: "done",
  });
}

describe("retention: completion follow-up idempotency", () => {
  test("reprocessing a completion never schedules a duplicate follow-up", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await t.run(async (ctx) =>
      ctx.db.insert("bookings", {
        placeId,
        customerName: "Nok",
        customerContact: "nok@example.com",
        contactChannel: "email",
        scheduledDate: "2026-08-01",
        arrivalWindowStart: "09:00",
        arrivalWindowEnd: "11:00",
        arrivalWindowLabel: "Morning",
        durationMinutes: 120,
        priceTotal: 1000,
        currency: "THB",
        bookingModel: "request",
        status: "confirmed",
        recurrence: "one_off",
        inputSummary: "AC cleaning",
        createdAt: Date.now(),
      })
    );

    const first = await completeThroughJob(t, owner, placeId, bookingId);
    expect(first.retention?.scheduled).toBe(true);

    // Re-run completion on the same (already completed) job — no duplicate.
    const job = await t.run(async (ctx) =>
      ctx.db
        .query("jobs")
        .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
        .first()
    );
    await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId: job!._id,
      completionSummary: "done again",
    });

    const runs = await t.run(async (ctx) =>
      ctx.db
        .query("automationRuns")
        .withIndex("by_dedupe", (q) =>
          q.eq("placeId", placeId).eq("dedupeKey", `satisfaction_follow_up:${bookingId}`)
        )
        .collect()
    );
    expect(runs.length).toBe(1);

    const followUps = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
        .collect()
    );
    expect(followUps.filter((n) => n.type === "satisfaction_follow_up").length).toBe(1);
  });

  test("opt-out contact suppresses the follow-up", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    await ownerOf(t, placeId);
    const contactId = await t.run(async (ctx) =>
      ctx.db.insert("contacts", {
        name: "Nok",
        email: "nok@example.com",
        firstSeenAt: Date.now(),
        lastSeenAt: Date.now(),
        bookingCount: 1,
        optOut: true,
        optOutAt: Date.now(),
      })
    );
    const bookingId = await completedBooking(t, placeId, contactId);

    const result = await t.run(async (ctx) => {
      const { scheduleCompletionFollowups } = await import("./retention");
      const booking = (await ctx.db.get(bookingId))!;
      return scheduleCompletionFollowups(ctx, booking);
    });
    expect(result.suppressed).toBe(true);
    expect(result.scheduled).toBe(false);
  });
});

describe("retention: negative feedback routing", () => {
  test("negative feedback opens a recovery case and suppresses the review request", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await completedBooking(t, placeId);

    const res = await owner.mutation(api.retention.recordSatisfactionFeedback, {
      placeId,
      bookingId,
      rating: 2,
      comment: "late and rushed",
    });
    expect(res.outcome).toBe("recovery");

    const cases = await t.run(async (ctx) =>
      ctx.db
        .query("customerServiceCases")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect()
    );
    expect(cases.some((c) => c.type === "bad_review" && c.priority === "high" && c.status === "open")).toBe(true);

    // No review-request notification was queued; the review automation is suppressed.
    const notes = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
        .collect()
    );
    expect(notes.some((n) => n.type === "review_request")).toBe(false);
    const runs = await t.run(async (ctx) =>
      ctx.db
        .query("automationRuns")
        .withIndex("by_dedupe", (q) =>
          q.eq("placeId", placeId).eq("dedupeKey", `review_request:${bookingId}`)
        )
        .collect()
    );
    expect(runs[0]?.status).toBe("suppressed");
    expect(runs[0]?.reason).toBe("negative_feedback");
  });

  test("positive feedback releases the review request exactly once", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await completedBooking(t, placeId);

    const res = await owner.mutation(api.retention.recordSatisfactionFeedback, {
      placeId,
      bookingId,
      rating: 5,
    });
    expect(res.outcome).toBe("review_requested");

    // A duplicate submission does not send a second request.
    await owner.mutation(api.retention.recordSatisfactionFeedback, {
      placeId,
      bookingId,
      rating: 5,
    });
    const notes = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
        .collect()
    );
    expect(notes.filter((n) => n.type === "review_request").length).toBe(1);
  });
});

describe("retention: referral without customer-data exposure", () => {
  test("referral code links a lead without merging customers and blocks self-referral", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);

    const referrer = await t.run(async (ctx) =>
      ctx.db.insert("contacts", {
        name: "Referrer",
        email: "ref@example.com",
        firstSeenAt: Date.now(),
        lastSeenAt: Date.now(),
        bookingCount: 1,
      })
    );
    const { code } = await owner.mutation(api.retention.generateReferralCode, {
      placeId,
      contactId: referrer,
    });
    expect(code).toMatch(/^REF-/);

    // A new lead (different contact) can be attributed to the code.
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        placeId,
        customerName: "Newcomer",
        customerContact: "new@example.com",
        contactChannel: "email",
        problem: "AC install",
        status: "new",
        createdAt: Date.now(),
      })
    );
    await owner.mutation(api.retention.attachReferralLead, { placeId, leadId, code });
    const lead = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(lead?.source).toBe(`referral:${code}`);

    // Self-referral (a lead whose contact IS the referrer) is rejected.
    const selfLead = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        placeId,
        contactId: referrer,
        customerName: "Referrer",
        customerContact: "ref@example.com",
        contactChannel: "email",
        problem: "again",
        status: "new",
        createdAt: Date.now(),
      })
    );
    await expect(
      owner.mutation(api.retention.attachReferralLead, { placeId, leadId: selfLead, code })
    ).rejects.toThrow();
  });
});

describe("reporting: reconciliation", () => {
  test("dashboard cards reconcile with independent source queries", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await t.run(async (ctx) =>
      ctx.db.insert("bookings", {
        placeId,
        customerName: "Nok",
        customerContact: "nok@example.com",
        contactChannel: "email",
        scheduledDate: "2026-08-01",
        arrivalWindowStart: "09:00",
        arrivalWindowEnd: "11:00",
        arrivalWindowLabel: "Morning",
        durationMinutes: 120,
        priceTotal: 1000,
        currency: "THB",
        bookingModel: "request",
        status: "confirmed",
        recurrence: "one_off",
        inputSummary: "AC cleaning",
        createdAt: Date.now(),
      })
    );
    const tech = await owner.mutation(api.scheduling.upsertTechnician, { placeId, name: "Ann", skills: [] });
    const { jobId } = await owner.mutation(api.scheduling.assignTechnician, { placeId, bookingId, technicianId: tech });
    const job = await t.run(async (ctx) => ctx.db.get(jobId));
    await owner.mutation(api.fieldService.saveJobProgress, {
      placeId,
      jobId,
      beforePhotoUrl: "b.jpg",
      afterPhotoUrl: "a.jpg",
      checklistDone: (job!.checklist as string[]).map((_, i) => i),
    });
    await owner.mutation(api.fieldService.completeJob, { placeId, jobId, completionSummary: "done" });
    const inv = await owner.mutation(api.fieldService.issueInvoice, { placeId, bookingId });
    await owner.mutation(api.fieldService.recordManualPayment, {
      placeId,
      bookingId,
      invoiceId: inv.invoiceId,
      method: "cash",
    });

    const recon = await owner.query(api.reporting.reconcile, { placeId });
    expect(recon.reconciled).toBe(true);

    const dash = await owner.query(api.reporting.getDashboard, { placeId });
    expect(dash.funnel.completed).toBe(1);
    expect(dash.funnel.paid).toBe(1);
    expect(dash.revenue).toBe(1000);
    expect(dash.invoices.paid).toBe(1);
  });
});
