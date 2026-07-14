import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";

import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { isCustomerCarePassportEnabled } from "./customerCarePassport";

declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}

const modules = import.meta.glob("./**/*.*s");
const OWNER = {
  subject: "passport-owner",
  name: "Passport Owner",
  email: "passport-owner@example.com",
};

async function insertPlace(
  t: ReturnType<typeof convexTest>,
  slug: string
): Promise<Id<"places">> {
  return t.run((ctx) =>
    ctx.db.insert("places", {
      name: slug,
      slug,
      tagline: "",
      description: "",
      city: "Bangkok",
      area: "Central",
      coverImageUrl: "https://example.com/cover.jpg",
      galleryImageUrls: [],
      isActive: true,
      createdAt: 1,
    })
  );
}

async function ownerOf(
  t: ReturnType<typeof convexTest>,
  placeId: Id<"places">,
  identity = OWNER
) {
  const owner = t.withIdentity(identity);
  await owner.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId });
  return owner;
}

describe("Customer Care Passport settings", () => {
  test("an unconfigured merchant is disabled and resolves all defaults", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, "passport-defaults");
    const owner = await ownerOf(t, placeId);

    await expect(
      t.query(api.customerCarePassport.getCustomerCarePassportSettings, {
        placeId,
      })
    ).rejects.toThrow();

    expect(
      await owner.query(
        api.customerCarePassport.getCustomerCarePassportSettings,
        { placeId }
      )
    ).toEqual({
      enabled: false,
      customerMessageLocale: "th",
      fallbackLocale: "en",
      timezone: "Asia/Bangkok",
      treatmentAllocationPercent: 50,
      reviewDestination: null,
    });
    expect(
      await t.run((ctx) => isCustomerCarePassportEnabled(ctx, placeId))
    ).toBe(false);
  });

  test("only an owner can update settings and every update is audited", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, "passport-owner-update");
    const otherPlaceId = await insertPlace(t, "passport-other-place");
    const owner = await ownerOf(t, placeId);
    await ownerOf(t, otherPlaceId, {
      subject: "other-owner",
      name: "Other Owner",
      email: "other-owner@example.com",
    });
    await owner.mutation(api.workspace.inviteMember, {
      placeId,
      email: "passport-dispatch@example.com",
      role: "dispatcher",
    });
    const dispatcher = t.withIdentity({
      subject: "passport-dispatch",
      name: "Dispatcher",
      email: "passport-dispatch@example.com",
    });
    await dispatcher.mutation(api.workspace.ensureUser, {});

    const updated = await owner.mutation(
      api.customerCarePassport.updateCustomerCarePassportSettings,
      {
        placeId,
        enabled: true,
        treatmentAllocationPercent: 50,
        reviewDestination: {
          label: "Google Reviews",
          url: "https://example.com/review",
        },
      }
    );
    expect(updated.enabled).toBe(true);
    expect(updated.reviewDestination?.url).toBe(
      "https://example.com/review"
    );
    expect(
      await t.run((ctx) => isCustomerCarePassportEnabled(ctx, placeId))
    ).toBe(true);

    const cleared = await owner.mutation(
      api.customerCarePassport.updateCustomerCarePassportSettings,
      {
        placeId,
        enabled: false,
        treatmentAllocationPercent: 25,
      }
    );
    expect(cleared).toMatchObject({
      enabled: false,
      treatmentAllocationPercent: 25,
      reviewDestination: null,
    });

    await expect(
      dispatcher.mutation(
        api.customerCarePassport.updateCustomerCarePassportSettings,
        {
          placeId,
          enabled: false,
          treatmentAllocationPercent: 50,
        }
      )
    ).rejects.toThrow();
    expect(
      await dispatcher.query(
        api.customerCarePassport.getCustomerCarePassportSettings,
        { placeId }
      )
    ).toMatchObject({ enabled: false });
    await expect(
      owner.query(api.customerCarePassport.getCustomerCarePassportSettings, {
        placeId: otherPlaceId,
      })
    ).rejects.toThrow();

    const auditRows = await t.run((ctx) =>
      ctx.db
        .query("auditEvents")
        .withIndex("by_entity", (q) =>
          q.eq("entityTable", "customerCarePassportSettings")
        )
        .collect()
    );
    expect(auditRows).toHaveLength(2);
    expect(auditRows.map((row) => row.action).sort()).toEqual([
      "customer_care_passport.settings_created",
      "customer_care_passport.settings_updated",
    ]);
    const settingsRows = await t.run((ctx) =>
      ctx.db
        .query("customerCarePassportSettings")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect()
    );
    expect(settingsRows).toHaveLength(1);
  });

  test("rejects invalid rollout percentages and non-HTTPS destinations", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, "passport-validation");
    const owner = await ownerOf(t, placeId);

    for (const treatmentAllocationPercent of [-1, 10.5, 101]) {
      await expect(
        owner.mutation(
          api.customerCarePassport.updateCustomerCarePassportSettings,
          {
            placeId,
            enabled: true,
            treatmentAllocationPercent,
          }
        )
      ).rejects.toThrow("whole number between 0 and 100");
    }
    await expect(
      owner.mutation(
        api.customerCarePassport.updateCustomerCarePassportSettings,
        {
          placeId,
          enabled: true,
          treatmentAllocationPercent: 50,
          reviewDestination: {
            label: "Unsafe",
            url: "http://example.com/review",
          },
        }
      )
    ).rejects.toThrow("must use https");
  });
});

describe("Customer Care Passport baseline", () => {
  test("returns auditable null rates for an empty window and validates bounds", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, "passport-empty-baseline");
    const otherPlaceId = await insertPlace(t, "passport-baseline-other");
    const owner = await ownerOf(t, placeId);

    const baseline = await owner.query(
      api.customerCarePassport.getCustomerCarePassportBaseline,
      { placeId, from: 100, to: 200 }
    );
    expect(baseline.completedJobs).toEqual({ count: 0 });
    expect(baseline.internalFeedbackResponse).toEqual({
      numerator: 0,
      denominator: 0,
      rate: null,
    });
    expect(baseline.genericReminderConversion).toEqual({
      numerator: 0,
      denominator: 0,
      rate: null,
    });
    expect(baseline.repeatCustomers).toEqual({
      numerator: 0,
      denominator: 0,
      rate: null,
    });
    expect(baseline.recoveryFirstResponse.availability).toBe(
      "unavailable_until_phase_4"
    );
    await expect(
      owner.query(api.customerCarePassport.getCustomerCarePassportBaseline, {
        placeId,
        from: 201,
        to: 200,
      })
    ).rejects.toThrow("from before or equal to to");
    await expect(
      owner.query(api.customerCarePassport.getCustomerCarePassportBaseline, {
        placeId: otherPlaceId,
        from: 100,
        to: 200,
      })
    ).rejects.toThrow();
  });

  test("uses inclusive completion and creation windows for every metric", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, "passport-metric-window");
    const owner = await ownerOf(t, placeId);

    await t.run(async (ctx) => {
      const contactA = await ctx.db.insert("contacts", {
        name: "Repeat customer",
        firstSeenAt: 1,
        lastSeenAt: 2_000,
        bookingCount: 2,
      });
      const contactB = await ctx.db.insert("contacts", {
        name: "Single customer",
        firstSeenAt: 1,
        lastSeenAt: 2_000,
        bookingCount: 1,
      });

      async function addCompletion(
        contactId: Id<"contacts">,
        completedAt: number
      ) {
        const bookingId = await ctx.db.insert("bookings", {
          placeId,
          contactId,
          customerName: "Customer",
          customerContact: "0800000000",
          contactChannel: "phone",
          scheduledDate: "2026-01-01",
          arrivalWindowStart: "09:00",
          arrivalWindowEnd: "12:00",
          arrivalWindowLabel: "Morning",
          durationMinutes: 60,
          priceTotal: 1_000,
          currency: "THB",
          bookingModel: "request",
          status: "completed",
          recurrence: "one_off",
          inputSummary: "Service",
          createdAt: completedAt - 1,
        });
        await ctx.db.insert("jobs", {
          placeId,
          bookingId,
          status: "completed",
          checklist: [],
          beforePhotos: [],
          afterPhotos: [],
          assignedAt: completedAt - 1,
          completedAt,
        });
        return bookingId;
      }

      const boundaryBooking = await addCompletion(contactA, 1_000);
      await addCompletion(contactB, 1_500);
      await addCompletion(contactA, 2_000);
      await addCompletion(contactB, 999);

      await ctx.db.insert("reviews", {
        placeId,
        bookingId: boundaryBooking,
        contactId: contactA,
        channel: "internal",
        rating: 5,
        status: "submitted",
        createdAt: 1_000,
        submittedAt: 1_001,
      });
      await ctx.db.insert("reviews", {
        placeId,
        contactId: contactB,
        channel: "internal",
        status: "requested",
        createdAt: 2_000,
      });
      await ctx.db.insert("reviews", {
        placeId,
        channel: "google",
        status: "submitted",
        createdAt: 1_500,
      });
      await ctx.db.insert("reviews", {
        placeId,
        channel: "internal",
        status: "submitted",
        createdAt: 999,
      });

      const reminderBase = {
        placeId,
        serviceLabel: "Generic service",
        dueAt: 3_000,
        channel: "phone" as const,
      };
      await ctx.db.insert("retentionReminders", {
        ...reminderBase,
        status: "sent",
        bookAgainToken: "sent-in-window",
        createdAt: 1_000,
      });
      await ctx.db.insert("retentionReminders", {
        ...reminderBase,
        status: "converted",
        bookAgainToken: "converted-in-window",
        createdAt: 2_000,
      });
      await ctx.db.insert("retentionReminders", {
        ...reminderBase,
        status: "scheduled",
        bookAgainToken: "scheduled-in-window",
        createdAt: 1_500,
      });
      await ctx.db.insert("retentionReminders", {
        ...reminderBase,
        status: "converted",
        bookAgainToken: "converted-outside-window",
        createdAt: 999,
      });
    });

    const baseline = await owner.query(
      api.customerCarePassport.getCustomerCarePassportBaseline,
      { placeId, from: 1_000, to: 2_000 }
    );
    expect(baseline.completedJobs).toEqual({ count: 3 });
    expect(baseline.internalFeedbackResponse).toEqual({
      numerator: 1,
      denominator: 2,
      rate: 0.5,
    });
    expect(baseline.genericReminderConversion).toEqual({
      numerator: 1,
      denominator: 2,
      rate: 0.5,
    });
    expect(baseline.repeatCustomers).toEqual({
      numerator: 1,
      denominator: 2,
      rate: 0.5,
    });
  });
});

describe("Customer Care Passport demo fixture", () => {
  test("reseeding is idempotent and preserves two histories per household", async () => {
    const t = convexTest(schema, modules);
    const previousFlag = process.env.ALLOW_UNAUTHENTICATED_OPS;
    process.env.ALLOW_UNAUTHENTICATED_OPS = "1";

    try {
      await t.mutation(api.seed.seedDemoWorkflow, {});
      const second = await t.mutation(api.seed.seedDemoWorkflow, { reset: true });
      const seedInfo = await t.query(api.seed.getSeedInfo, {});
      if (!seedInfo.seeded || !seedInfo.passportContactId) {
        throw new Error("Seed Passport contact missing.");
      }
      const demoPassport = await t.query(
        api.customerPassport.getDemoCustomerPassport,
        { contactId: seedInfo.passportContactId }
      );
      expect(demoPassport.properties).toHaveLength(1);
      const unrelatedContactId = await t.run((ctx) =>
        ctx.db.insert("contacts", {
          name: "Unrelated",
          normalizedPhone: "+66819999999",
          firstSeenAt: 1,
          lastSeenAt: 1,
          bookingCount: 0,
        })
      );
      await expect(
        t.query(api.customerPassport.getDemoCustomerPassport, {
          contactId: unrelatedContactId,
        })
      ).rejects.toThrow();

      const snapshot = await t.run(async (ctx) => {
        const places = (await ctx.db.query("places").collect()).filter(
          (place) => place.slug === "demo-seed-ac"
        );
        const place = places[0];
        if (!place) throw new Error("Demo place missing.");
        const settings = await ctx.db
          .query("customerCarePassportSettings")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .collect();
        const bookings = await ctx.db
          .query("bookings")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .collect();
        const jobs = await ctx.db
          .query("jobs")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .collect();
        const notifications = await ctx.db
          .query("notifications")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .collect();
        const properties = await ctx.db
          .query("customerProperties")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .collect();
        const assets = await ctx.db
          .query("serviceAssets")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .collect();
        const serviceEvents = await ctx.db
          .query("assetServiceEvents")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .collect();
        const carePlans = await ctx.db
          .query("assetCarePlans")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .collect();
        const seedContacts = (await ctx.db.query("contacts").collect()).filter(
          (contact) => contact.notes === "seed:home-service-demo"
        );
        const bookingById = new Map(
          bookings.map((booking) => [booking._id, booking])
        );
        const completedByContact = new Map<string, number>();
        const contextsByContact = new Map<string, Set<string>>();
        for (const job of jobs) {
          if (job.status !== "completed") continue;
          const booking = bookingById.get(job.bookingId);
          const contactId = booking?.contactId;
          if (!contactId) continue;
          completedByContact.set(
            contactId,
            (completedByContact.get(contactId) ?? 0) + 1
          );
          const contexts = contextsByContact.get(contactId) ?? new Set<string>();
          contexts.add(`${booking.addressNotes}|${booking.inputSummary}`);
          contextsByContact.set(contactId, contexts);
        }
        return {
          placeCount: places.length,
          settingsCount: settings.length,
          enabled: settings[0]?.enabled,
          contactCount: seedContacts.length,
          jobCount: jobs.length,
          completedCounts: [...completedByContact.values()].sort(),
          distinctContextCounts: [...contextsByContact.values()]
            .map((contexts) => contexts.size)
            .sort(),
          notificationCount: notifications.length,
          propertyCount: properties.length,
          assetCount: assets.length,
          serviceEventCount: serviceEvents.length,
          eventCountsByContact: [...new Map(
            seedContacts.map((contact) => [
              contact._id,
              serviceEvents.filter((event) => event.contactId === contact._id).length,
            ])
          ).values()].sort(),
          carePlanCount: carePlans.length,
        };
      });

      expect(second.placeId).toBeDefined();
      expect(snapshot).toEqual({
        placeCount: 1,
        settingsCount: 1,
        enabled: true,
        contactCount: 2,
        jobCount: 5,
        completedCounts: [2, 2],
        distinctContextCounts: [2, 2],
        notificationCount: 0,
        propertyCount: 2,
        assetCount: 4,
        serviceEventCount: 4,
        eventCountsByContact: [2, 2],
        // Phase 3 fixture: one scheduled, slightly overdue AC care plan.
        carePlanCount: 1,
      });

      const seedOwner = await ownerOf(t, second.placeId, {
        subject: "seed-reconcile-owner",
        name: "Seed Reconcile Owner",
        email: "seed-reconcile-owner@example.com",
      });
      const reconciliation = await seedOwner.query(api.reporting.reconcile, {
        placeId: second.placeId,
      });
      expect(reconciliation.reconciled).toBe(true);
    } finally {
      if (previousFlag === undefined) {
        delete process.env.ALLOW_UNAUTHENTICATED_OPS;
      } else {
        process.env.ALLOW_UNAUTHENTICATED_OPS = previousFlag;
      }
    }
  });
});
