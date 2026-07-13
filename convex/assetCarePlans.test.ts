import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";

import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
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
  subject: string,
  treatmentAllocationPercent = 100
) {
  const owner = t.withIdentity({
    subject,
    name: subject,
    email: `${subject}@example.com`,
  });
  await owner.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId });
  await owner.mutation(
    api.customerCarePassport.updateCustomerCarePassportSettings,
    { placeId, enabled: true, treatmentAllocationPercent }
  );
  return owner;
}

async function insertContact(
  t: ReturnType<typeof convexTest>,
  phone: string,
  over: Partial<Record<string, unknown>> = {}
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
      ...over,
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
      addressNotes: "Condo 12/3",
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

// Direct fixture: property + asset + event + draft plan + the generic reminder
// the same booking created, without walking the full job flow each time.
async function seedCareFixture(
  t: ReturnType<typeof convexTest>,
  placeId: Id<"places">,
  contactId: Id<"contacts">,
  over: Partial<Doc<"assetCarePlans">> = {}
) {
  const bookingId = await insertBooking(t, placeId, contactId);
  return t.run(async (ctx) => {
    const now = Date.now();
    const propertyId = await ctx.db.insert("customerProperties", {
      placeId,
      contactId,
      label: "Ploy condo",
      confirmedAddress: "Condo 12/3, Nonthaburi",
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
      bookingId,
      serviceType: "AC deep clean",
      workPerformed: "Deep cleaned",
      beforePhotoUrls: [],
      afterPhotoUrls: [],
      dedupeKey: `closeout:test:${assetId}`,
      sourceTable: "jobs",
      sourceId: "job-test",
      occurredAt: now - 180 * DAY,
      createdAt: now,
    });
    const reminderId = await ctx.db.insert("retentionReminders", {
      placeId,
      contactId,
      bookingId,
      serviceLabel: "AC deep clean",
      dueAt: now + 10 * DAY,
      channel: "phone",
      status: "scheduled",
      bookAgainToken: `again_${assetId}`,
      createdAt: now,
    });
    const genericNotificationId = await ctx.db.insert("notifications", {
      placeId,
      bookingId,
      reminderId,
      contactId,
      type: "book_again",
      channel: "phone",
      status: "queued",
      scheduledAt: now + 10 * DAY,
      message: "generic reminder",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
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
      status: "draft",
      experimentPath: "treatment",
      assignmentKey: contactId,
      dedupeKey: `care:closeout:test:${assetId}`,
      createdAt: now,
      updatedAt: now,
      ...over,
    });
    return { bookingId, propertyId, assetId, eventId, reminderId, genericNotificationId, planId };
  });
}

describe("asset care plans: schedule + send", () => {
  test("scheduling suppresses the generic reminder and the sweep sends exactly once", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "care-core");
    const owner = await ownerOf(t, placeId, "owner-care-core");
    const contactId = await insertContact(t, "+66801110001");
    const fx = await seedCareFixture(t, placeId, contactId);

    // Office edits the due date before saving (yesterday → due now).
    const dueAt = Date.now() - 60_000;
    const scheduled = await owner.mutation(api.assetCarePlans.scheduleCarePlan, {
      placeId,
      planId: fx.planId,
      dueAt,
    });
    expect(scheduled.status).toBe("scheduled");
    expect(scheduled.dueAt).toBe(dueAt);
    expect(scheduled.bookAgainToken).toBeTruthy();

    // One reminder path per completed service: generic reminder dismissed and
    // its queued book-again message cancelled.
    const generic = await t.run(async (ctx) => ({
      reminder: await ctx.db.get(fx.reminderId),
      notification: await ctx.db.get(fx.genericNotificationId),
    }));
    expect(generic.reminder!.status).toBe("dismissed");
    expect(generic.notification!.status).toBe("cancelled");

    // Sweep delivers once; the second run dedupes via the automation ledger.
    const first = await t.mutation(internal.assetCarePlans.processDueCarePlans, {});
    expect(first).toMatchObject({ sent: 1, suppressed: 0 });
    const second = await t.mutation(internal.assetCarePlans.processDueCarePlans, {});
    expect(second.sent).toBe(0);

    const state = await t.run(async (ctx) => {
      const plan = await ctx.db.get(fx.planId);
      const runs = await ctx.db
        .query("automationRuns")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect();
      const notifications = await ctx.db
        .query("notifications")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect();
      return { plan, runs, notifications };
    });
    expect(state.plan!.status).toBe("sent");
    expect(state.plan!.sentAt).toBeTruthy();
    const careRuns = state.runs.filter((r) => r.rule === "asset_care_reminder");
    expect(careRuns).toHaveLength(1);
    const careNotifications = state.notifications.filter(
      (n) => n.type === "asset_care_reminder"
    );
    expect(careNotifications).toHaveLength(1);
    // The message names the asset, its location, and the service.
    expect(careNotifications[0]!.message).toContain("Master bedroom AC");
    expect(careNotifications[0]!.message).toContain("Master bedroom");
    expect(careNotifications[0]!.message).toContain("AC deep clean");
    expect(careNotifications[0]!.message).toContain("/book-again/");
    // Quiet hours: delivery is never scheduled in the past.
    expect(careNotifications[0]!.scheduledAt).toBeGreaterThanOrEqual(
      state.plan!.sentAt! - 1000
    );
  });

  test("control-cohort plans never message; the generic path remains", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "care-control");
    const owner = await ownerOf(t, placeId, "owner-care-control", 0);
    const contactId = await insertContact(t, "+66801110002");
    const fx = await seedCareFixture(t, placeId, contactId, {
      experimentPath: "control",
    });

    await expect(
      owner.mutation(api.assetCarePlans.scheduleCarePlan, {
        placeId,
        planId: fx.planId,
      })
    ).rejects.toThrow(/control/i);

    // Force-set a control plan to scheduled to prove the sweep still refuses.
    await t.run(async (ctx) =>
      ctx.db.patch(fx.planId, { status: "scheduled", dueAt: Date.now() - 1000 })
    );
    const sweep = await t.mutation(internal.assetCarePlans.processDueCarePlans, {});
    expect(sweep.sent).toBe(0);

    const generic = await t.run(async (ctx) => ctx.db.get(fx.reminderId));
    expect(generic!.status).toBe("scheduled");
  });

  test("opt-out suppresses with a ledger entry and no notification", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "care-optout");
    const owner = await ownerOf(t, placeId, "owner-care-optout");
    const contactId = await insertContact(t, "+66801110003", { optOut: true });
    const fx = await seedCareFixture(t, placeId, contactId);

    await owner.mutation(api.assetCarePlans.scheduleCarePlan, {
      placeId,
      planId: fx.planId,
      dueAt: Date.now() - 1000,
    });
    const sweep = await t.mutation(internal.assetCarePlans.processDueCarePlans, {});
    expect(sweep).toMatchObject({ sent: 0, suppressed: 1 });

    const state = await t.run(async (ctx) => {
      const plan = await ctx.db.get(fx.planId);
      const runs = await ctx.db
        .query("automationRuns")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect();
      const notifications = await ctx.db
        .query("notifications")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect();
      return { plan, runs, notifications };
    });
    expect(state.plan!.status).toBe("dismissed");
    expect(
      state.runs.find((r) => r.rule === "asset_care_reminder")!.status
    ).toBe("suppressed");
    expect(
      state.notifications.filter((n) => n.type === "asset_care_reminder")
    ).toHaveLength(0);
  });

  test("send now delivers immediately and later sweeps dedupe", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "care-sendnow");
    const owner = await ownerOf(t, placeId, "owner-care-sendnow");
    const contactId = await insertContact(t, "+66801110004");
    const fx = await seedCareFixture(t, placeId, contactId);

    await owner.mutation(api.assetCarePlans.scheduleCarePlan, {
      placeId,
      planId: fx.planId,
      dueAt: Date.now() + 30 * DAY,
    });
    const res = await owner.mutation(api.assetCarePlans.sendCarePlanReminderNow, {
      placeId,
      planId: fx.planId,
    });
    expect(res.outcome).toBe("sent");

    // Even if the plan were somehow rescheduled into the past, the ledger
    // prevents a second message.
    await t.run(async (ctx) =>
      ctx.db.patch(fx.planId, { status: "scheduled", dueAt: Date.now() - 1000 })
    );
    const sweep = await t.mutation(internal.assetCarePlans.processDueCarePlans, {});
    expect(sweep.sent).toBe(0);
  });
});

describe("asset care plans: lifecycle + dashboard", () => {
  test("pause blocks the sweep; dismiss cancels the queued message", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "care-lifecycle");
    const owner = await ownerOf(t, placeId, "owner-care-lifecycle");
    const contactId = await insertContact(t, "+66801110005");
    const fx = await seedCareFixture(t, placeId, contactId);

    await owner.mutation(api.assetCarePlans.scheduleCarePlan, {
      placeId,
      planId: fx.planId,
      dueAt: Date.now() - 1000,
    });
    await owner.mutation(api.assetCarePlans.updateCarePlanLifecycle, {
      placeId,
      planId: fx.planId,
      action: "pause",
    });
    const sweep = await t.mutation(internal.assetCarePlans.processDueCarePlans, {});
    expect(sweep.sent).toBe(0);

    await owner.mutation(api.assetCarePlans.updateCarePlanLifecycle, {
      placeId,
      planId: fx.planId,
      action: "resume",
    });
    await t.mutation(internal.assetCarePlans.processDueCarePlans, {});
    const plan = await t.run(async (ctx) => ctx.db.get(fx.planId));
    expect(plan!.status).toBe("sent");

    // Dismissing after send cancels any still-queued care notification.
    await owner.mutation(api.assetCarePlans.updateCarePlanLifecycle, {
      placeId,
      planId: fx.planId,
      action: "dismiss",
    });
    const notifications = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect()
    );
    const care = notifications.filter((n) => n.type === "asset_care_reminder");
    expect(care).toHaveLength(1);
    expect(care[0]!.status).toBe("cancelled");
  });

  test("callback opens an owned case and pauses the plan", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "care-callback");
    const owner = await ownerOf(t, placeId, "owner-care-callback");
    const contactId = await insertContact(t, "+66801110006");
    const fx = await seedCareFixture(t, placeId, contactId);

    await owner.mutation(api.assetCarePlans.updateCarePlanLifecycle, {
      placeId,
      planId: fx.planId,
      action: "callback",
      note: "Customer prefers a call",
    });
    const state = await t.run(async (ctx) => ({
      plan: await ctx.db.get(fx.planId),
      cases: await ctx.db
        .query("customerServiceCases")
        .withIndex("by_place_contact_created", (q) =>
          q.eq("placeId", placeId).eq("contactId", contactId)
        )
        .collect(),
    }));
    expect(state.plan!.status).toBe("paused");
    expect(state.cases).toHaveLength(1);
    expect(state.cases[0]!).toMatchObject({ type: "callback", status: "open" });
  });

  test("care due listing requires reports access and returns buckets", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "care-list");
    const owner = await ownerOf(t, placeId, "owner-care-list");
    const contactId = await insertContact(t, "+66801110007");
    const fx = await seedCareFixture(t, placeId, contactId);
    await owner.mutation(api.assetCarePlans.scheduleCarePlan, {
      placeId,
      planId: fx.planId,
      dueAt: Date.now() - 1000,
    });

    const list = await owner.query(api.assetCarePlans.listCareDuePlans, { placeId });
    expect(list.enabled).toBe(true);
    expect(list.counts!.overdue).toBe(1);
    expect(list.plans[0]).toMatchObject({
      status: "scheduled",
      serviceLabel: "AC deep clean",
    });
    expect(list.plans[0]!.asset!.displayName).toBe("Master bedroom AC");

    const stranger = t.withIdentity({ subject: "stranger-care" });
    await expect(
      stranger.query(api.assetCarePlans.listCareDuePlans, { placeId })
    ).rejects.toThrow();
  });
});

describe("asset care plans: Book Again conversion", () => {
  test("a booking created from a care token converts the plan exactly once", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "care-convert");
    const owner = await ownerOf(t, placeId, "owner-care-convert");
    const contactId = await insertContact(t, "+66801110008");
    const fx = await seedCareFixture(t, placeId, contactId);
    const plan = await owner.mutation(api.assetCarePlans.scheduleCarePlan, {
      placeId,
      planId: fx.planId,
      dueAt: Date.now() + DAY,
    });
    const token = plan.bookAgainToken!;

    // The Book Again screen names the asset and property for this token.
    const detail = await t.query(api.marketplace.getBookAgainByToken, { token });
    expect(detail).toMatchObject({ kind: "care_plan" });
    expect(detail!.carePlan!.asset!.displayName).toBe("Master bedroom AC");
    expect(detail!.carePlan!.property!.label).toBe("Ploy condo");

    // Public booking flow carries the token; the plan converts and links.
    const itemId = await t.run(async (ctx) =>
      ctx.db.insert("items", {
        placeId,
        title: "AC deep clean",
        category: "Air conditioning",
        description: "",
        priceLabel: "From THB 900",
        imageUrl: "https://example.com/item.jpg",
        isActive: true,
        createdAt: Date.now(),
        booking: {
          bookingModel: "instant",
          pricePath: "fixed_price",
          priceUnit: "per_unit",
          basePrice: 900,
          currency: "THB",
          durationMinutes: 90,
          recurringEnabled: false,
        },
      })
    );
    const result = await t.mutation(api.marketplace.createBooking, {
      placeId,
      itemId,
      customerName: "Ploy",
      customerContact: "+66801110008",
      contactChannel: "phone",
      scheduledDate: "2026-08-15",
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "12:00",
      arrivalWindowLabel: "Morning 09:00-12:00",
      bookingInput: { unitCount: 1 },
      recurrence: "one_off",
      bookAgainToken: token,
    });
    expect(result.bookAgainConversion).toBe("care_plan");

    const converted = await t.run(async (ctx) => ctx.db.get(fx.planId));
    expect(converted!.status).toBe("converted");
    expect(converted!.convertedBookingId).toBe(result.bookingId);
    expect(converted!.convertedAt).toBeTruthy();

    // A second booking with the same token does not flip anything again.
    const repeat = await t.mutation(api.marketplace.createBooking, {
      placeId,
      itemId,
      customerName: "Ploy",
      customerContact: "+66801110008",
      contactChannel: "phone",
      scheduledDate: "2026-08-16",
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "12:00",
      arrivalWindowLabel: "Morning 09:00-12:00",
      bookingInput: { unitCount: 1 },
      recurrence: "one_off",
      bookAgainToken: token,
    });
    expect(repeat.bookAgainConversion).toBe("care_plan");
    const still = await t.run(async (ctx) => ctx.db.get(fx.planId));
    expect(still!.convertedBookingId).toBe(result.bookingId);
  });

  test("a generic reminder token still converts the retention reminder", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "care-convert-generic");
    await ownerOf(t, placeId, "owner-care-convert-generic");
    const contactId = await insertContact(t, "+66801110009");
    const fx = await seedCareFixture(t, placeId, contactId);
    const reminder = await t.run(async (ctx) => ctx.db.get(fx.reminderId));

    const itemId = await t.run(async (ctx) =>
      ctx.db.insert("items", {
        placeId,
        title: "AC deep clean",
        category: "Air conditioning",
        description: "",
        priceLabel: "From THB 900",
        imageUrl: "https://example.com/item.jpg",
        isActive: true,
        createdAt: Date.now(),
        booking: {
          bookingModel: "instant",
          pricePath: "fixed_price",
          priceUnit: "per_unit",
          basePrice: 900,
          currency: "THB",
          durationMinutes: 90,
          recurringEnabled: false,
        },
      })
    );
    const result = await t.mutation(api.marketplace.createBooking, {
      placeId,
      itemId,
      customerName: "Ploy",
      customerContact: "+66801110009",
      contactChannel: "phone",
      scheduledDate: "2026-08-15",
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "12:00",
      arrivalWindowLabel: "Morning 09:00-12:00",
      bookingInput: { unitCount: 1 },
      recurrence: "one_off",
      bookAgainToken: reminder!.bookAgainToken,
    });
    expect(result.bookAgainConversion).toBe("generic_reminder");
    const converted = await t.run(async (ctx) => ctx.db.get(fx.reminderId));
    expect(converted!.status).toBe("converted");
    expect(converted!.convertedBookingId).toBe(result.bookingId);
  });
});
