import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { computeExperimentPath, defaultCareDue } from "./passportCloseout";
import schema from "./schema";

declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}
const modules = import.meta.glob("./**/*.*s");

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
  { enablePassport = true } = {}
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
      { placeId, enabled: true, treatmentAllocationPercent: 50 }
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
  contactId: Id<"contacts">,
  over: Partial<Record<string, unknown>> = {}
): Promise<Id<"bookings">> {
  return t.run(async (ctx) =>
    ctx.db.insert("bookings", {
      placeId,
      contactId,
      customerName: "Ploy",
      customerContact: "080-000-0001",
      contactChannel: "phone",
      addressNotes: "Condo 12/3 Rattanathibet, reception desk",
      scheduledDate: "2026-08-01",
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "11:00",
      arrivalWindowLabel: "Morning",
      durationMinutes: 120,
      priceTotal: 1500,
      currency: "THB",
      bookingModel: "request",
      status: "confirmed",
      recurrence: "one_off",
      inputSummary: "AC cleaning",
      createdAt: Date.now(),
      ...over,
    })
  );
}

async function readyJob(
  t: ReturnType<typeof convexTest>,
  owner: ReturnType<ReturnType<typeof convexTest>["withIdentity"]>,
  placeId: Id<"places">,
  bookingId: Id<"bookings">
): Promise<Id<"jobs">> {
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
    beforePhotoUrl: "https://img/before.jpg",
    afterPhotoUrl: "https://img/after.jpg",
    checklistDone: (job!.checklist as string[]).map((_, i) => i),
  });
  return jobId;
}

const MONTH = 30 * 24 * 60 * 60 * 1000;

describe("passport closeout: events + draft care plans", () => {
  test("completion records events once, drafts plans from explicit choices, and retries dedupe", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "closeout-core");
    const owner = await ownerOf(t, placeId, "owner-closeout-core");
    const { contactId, propertyId } = await owner.mutation(
      api.customerPassport.createPassportCustomer,
      {
        placeId,
        name: "Ploy",
        phone: "080-111-2222",
        primaryChannel: "phone",
        property: {
          label: "Ploy condo",
          confirmedAddress: "Condo 12/3, Nonthaburi",
          propertyType: "condo",
        },
      }
    );
    const assetId = await owner.mutation(api.customerPassport.createServiceAsset, {
      placeId,
      contactId,
      propertyId,
      category: "hvac_ac_unit",
      displayName: "Master bedroom AC",
      location: "Master bedroom",
      status: "active",
      details: { kind: "hvac_ac_unit", unitType: "wall", capacityBtu: 12000 },
    });
    const bookingId = await insertBooking(t, placeId, contactId);
    const jobId = await readyJob(t, owner, placeId, bookingId);

    const closeouts = [
      {
        assetId,
        serviceType: "AC deep clean",
        nextCare: { choice: "default" as const },
      },
      {
        newAsset: {
          category: "plumbing_fixture" as const,
          displayName: "Kitchen sink",
          location: "Kitchen cabinet",
        },
        serviceType: "Leak repair",
        diagnosis: "Loose trap seal",
        nextCare: { choice: "no_follow_up" as const },
      },
    ];
    const res = await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId,
      completionSummary: "Cleaned AC, fixed sink leak.",
      assetCloseouts: closeouts,
    });
    expect(res.passport).toMatchObject({
      recorded: 2,
      deduped: 0,
      carePlansDrafted: 1,
      skippedReason: null,
    });

    // Retry of the completion returns early and duplicates nothing.
    const retry = await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId,
      completionSummary: "Cleaned AC, fixed sink leak.",
      assetCloseouts: closeouts,
    });
    expect(retry).toMatchObject({ alreadyCompleted: true });

    const state = await t.run(async (ctx) => {
      const events = await ctx.db
        .query("assetServiceEvents")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect();
      const plans = await ctx.db
        .query("assetCarePlans")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect();
      const assets = await ctx.db
        .query("serviceAssets")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect();
      const job = await ctx.db.get(jobId);
      return { events, plans, assets, job };
    });
    expect(state.events).toHaveLength(2);
    expect(state.assets).toHaveLength(2);
    expect(state.plans).toHaveLength(1);

    // Events reference existing job evidence and carry the technician actor.
    for (const event of state.events) {
      expect(event.beforePhotoUrls).toEqual(state.job!.beforePhotos);
      expect(event.afterPhotoUrls).toEqual(state.job!.afterPhotos);
      expect(event.jobId).toBe(jobId);
      expect(event.actorTechnicianId).toBe(state.job!.technicianId);
    }

    // The AC default plan: draft, ~6 months out, cohort assigned by contact.
    const plan = state.plans[0]!;
    expect(plan.status).toBe("draft");
    expect(plan.cadence).toBe("default");
    expect(plan.serviceLabel).toBe("AC deep clean");
    expect(plan.assetId).toBe(assetId);
    expect(plan.assignmentKey).toBe(contactId);
    const dueIn = plan.dueAt! - state.job!.completedAt!;
    expect(dueIn).toBeGreaterThan(5 * MONTH);
    expect(dueIn).toBeLessThan(7 * MONTH);
    expect(
      computeExperimentPath(50, contactId)
    ).toBe(plan.experimentPath);

    // The no-follow-up leak repair drafted no plan (explicit choice).
    const sink = state.assets.find((a) => a.displayName === "Kitchen sink");
    expect(sink).toBeDefined();
    expect(state.plans.some((p) => p.assetId === sink!._id)).toBe(false);
  });

  test("custom date drafts a plan at exactly that date", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "closeout-custom");
    const owner = await ownerOf(t, placeId, "owner-closeout-custom");
    const contactId = await insertContact(t, "+66801112233");
    const bookingId = await insertBooking(t, placeId, contactId);
    const jobId = await readyJob(t, owner, placeId, bookingId);

    const dueAt = Date.now() + 90 * 24 * 60 * 60 * 1000;
    await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId,
      completionSummary: "Replaced heater valve.",
      assetCloseouts: [
        {
          newAsset: {
            category: "plumbing_system",
            displayName: "Water heater",
            location: "Utility room",
          },
          serviceType: "Valve replacement",
          nextCare: { choice: "custom_date", dueAt },
        },
      ],
    });
    const plan = await t.run(async (ctx) =>
      ctx.db
        .query("assetCarePlans")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .first()
    );
    expect(plan).toMatchObject({ cadence: "custom_date", dueAt, status: "draft" });
  });

  test("no property yet → auto-created from booking once, office re-record dedupes", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "closeout-autoprop");
    const owner = await ownerOf(t, placeId, "owner-closeout-autoprop");
    const contactId = await insertContact(t, "+66802223344");
    const bookingId = await insertBooking(t, placeId, contactId);
    const jobId = await readyJob(t, owner, placeId, bookingId);

    const closeout = {
      newAsset: {
        category: "plumbing_fixture" as const,
        displayName: "Bathroom drain",
        location: "2nd floor bathroom",
      },
      serviceType: "Drain unblocking",
      nextCare: { choice: "no_follow_up" as const },
    };
    await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId,
      completionSummary: "Cleared drain.",
      assetCloseouts: [closeout],
    });

    // Office re-records the same job/asset pair → dedupe, no second property.
    const officeRetry = await owner.mutation(
      api.passportCloseout.recordAssetServiceEventForJob,
      { placeId, jobId, closeout }
    );
    expect(officeRetry).toMatchObject({ recorded: 0, deduped: 1 });

    const state = await t.run(async (ctx) => ({
      properties: await ctx.db
        .query("customerProperties")
        .withIndex("by_place_contact", (q) =>
          q.eq("placeId", placeId).eq("contactId", contactId)
        )
        .collect(),
      events: await ctx.db
        .query("assetServiceEvents")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect(),
    }));
    expect(state.properties).toHaveLength(1);
    expect(state.properties[0]!.label).toBe("Service address (from booking)");
    expect(state.properties[0]!.confirmedAddress).toContain("Rattanathibet");
    expect(state.events).toHaveLength(1);
  });

  test("passport disabled → completion succeeds and records nothing", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "closeout-disabled");
    const owner = await ownerOf(t, placeId, "owner-closeout-disabled", {
      enablePassport: false,
    });
    const contactId = await insertContact(t, "+66803334455");
    const bookingId = await insertBooking(t, placeId, contactId);
    const jobId = await readyJob(t, owner, placeId, bookingId);

    const res = await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId,
      completionSummary: "Done.",
      assetCloseouts: [
        {
          newAsset: {
            category: "hvac_ac_unit",
            displayName: "Hallway AC",
            location: "Hallway",
          },
          serviceType: "AC deep clean",
          nextCare: { choice: "default" },
        },
      ],
    });
    expect(res.passport?.skippedReason).toBe("feature_disabled");
    const events = await t.run(async (ctx) =>
      ctx.db
        .query("assetServiceEvents")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .collect()
    );
    expect(events).toHaveLength(0);
    const job = await t.run(async (ctx) => ctx.db.get(jobId));
    expect(job!.status).toBe("completed");
  });
});

describe("passport closeout: technician boundaries", () => {
  test("technician gets context for own job only, without financial fields", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "closeout-tech");
    const owner = await ownerOf(t, placeId, "owner-closeout-tech");
    await owner.mutation(api.workspace.inviteMember, {
      placeId,
      email: "tech-closeout@example.com",
      role: "technician",
    });
    const techUser = t.withIdentity({
      subject: "tech-closeout",
      email: "tech-closeout@example.com",
    });
    const { userId } = await techUser.mutation(api.workspace.ensureUser, {});
    const ownProfile = await owner.mutation(api.scheduling.upsertTechnician, {
      placeId,
      name: "Linked",
      skills: [],
      userId,
    });
    const otherProfile = await owner.mutation(api.scheduling.upsertTechnician, {
      placeId,
      name: "Other",
      skills: [],
    });

    const { contactId, propertyId } = await owner.mutation(
      api.customerPassport.createPassportCustomer,
      {
        placeId,
        name: "Krit",
        phone: "080-999-8877",
        primaryChannel: "phone",
        property: {
          label: "Krit house",
          confirmedAddress: "House 88, Bang Yai",
          propertyType: "house",
          accessNotes: "Call for gate code",
        },
      }
    );
    await owner.mutation(api.customerPassport.createServiceAsset, {
      placeId,
      contactId,
      propertyId,
      category: "plumbing_fixture",
      displayName: "Kitchen sink",
      location: "Kitchen",
      status: "active",
      details: { kind: "plumbing_fixture", fixtureType: "sink" },
    });

    const ownBooking = await insertBooking(t, placeId, contactId);
    const otherBooking = await insertBooking(t, placeId, contactId, {
      scheduledDate: "2026-08-02",
    });
    const own = await owner.mutation(api.scheduling.assignTechnician, {
      placeId,
      bookingId: ownBooking,
      technicianId: ownProfile,
    });
    const other = await owner.mutation(api.scheduling.assignTechnician, {
      placeId,
      bookingId: otherBooking,
      technicianId: otherProfile,
    });

    const context = await techUser.query(
      api.passportCloseout.getJobPassportContext,
      { placeId, jobId: own.jobId }
    );
    expect(context.enabled).toBe(true);
    expect(context.properties).toHaveLength(1);
    expect(context.properties[0]!.accessNotes).toBe("Call for gate code");
    expect(context.properties[0]!.assets[0]!.displayName).toBe("Kitchen sink");
    // Technician-safe payload: no spend, payment, or office-note fields.
    const flat = JSON.stringify(context);
    expect(flat).not.toContain("lifetimePaidSpend");
    expect(flat).not.toContain("priceTotal");
    expect(flat).not.toContain("notes\":");

    await expect(
      techUser.query(api.passportCloseout.getJobPassportContext, {
        placeId,
        jobId: other.jobId,
      })
    ).rejects.toThrow();
  });
});

describe("passport closeout: office amendments", () => {
  test("amendment is append-only, linked, audited, and idempotent per key", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "closeout-amend");
    const owner = await ownerOf(t, placeId, "owner-closeout-amend");
    const contactId = await insertContact(t, "+66804445566");
    const bookingId = await insertBooking(t, placeId, contactId);
    const jobId = await readyJob(t, owner, placeId, bookingId);
    await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId,
      completionSummary: "Initial capture.",
      assetCloseouts: [
        {
          newAsset: {
            category: "hvac_ac_unit",
            displayName: "Living room AC",
            location: "Living room",
          },
          serviceType: "AC deep clean",
          diagnosis: "Dusty filters",
          nextCare: { choice: "no_follow_up" },
        },
      ],
    });
    const original = (await t.run(async (ctx) =>
      ctx.db
        .query("assetServiceEvents")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .first()
    ))!;

    const first = await owner.mutation(
      api.passportCloseout.amendAssetServiceEvent,
      {
        placeId,
        eventId: original._id,
        reason: "Office corrected diagnosis after review",
        diagnosis: "Blocked drain line, not filters",
        idempotencyKey: "fix-1",
      }
    );
    expect(first.deduped).toBe(false);
    const retry = await owner.mutation(
      api.passportCloseout.amendAssetServiceEvent,
      {
        placeId,
        eventId: original._id,
        reason: "Office corrected diagnosis after review",
        diagnosis: "Blocked drain line, not filters",
        idempotencyKey: "fix-1",
      }
    );
    expect(retry).toMatchObject({ eventId: first.eventId, deduped: true });

    const state = await t.run(async (ctx) => ({
      original: await ctx.db.get(original._id),
      amendment: await ctx.db.get(first.eventId),
      audits: await ctx.db
        .query("auditEvents")
        .withIndex("by_entity", (q) =>
          q.eq("entityTable", "assetServiceEvents").eq("entityId", first.eventId)
        )
        .collect(),
    }));
    // Original is untouched; the amendment points back at it.
    expect(state.original!.diagnosis).toBe("Dusty filters");
    expect(state.amendment!.diagnosis).toBe("Blocked drain line, not filters");
    expect(state.amendment!.amendmentOfEventId).toBe(original._id);
    expect(
      state.audits.some((a) => a.action === "passport.service_event.amended")
    ).toBe(true);
  });

  test("technician cannot amend office records", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "closeout-amend-forbidden");
    const owner = await ownerOf(t, placeId, "owner-closeout-amend-forbidden");
    await owner.mutation(api.workspace.inviteMember, {
      placeId,
      email: "tech-amend@example.com",
      role: "technician",
    });
    const techUser = t.withIdentity({
      subject: "tech-amend",
      email: "tech-amend@example.com",
    });
    await techUser.mutation(api.workspace.ensureUser, {});
    const contactId = await insertContact(t, "+66805556677");
    const bookingId = await insertBooking(t, placeId, contactId);
    const jobId = await readyJob(t, owner, placeId, bookingId);
    await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId,
      completionSummary: "Capture.",
      assetCloseouts: [
        {
          newAsset: {
            category: "plumbing_system",
            displayName: "Main shut-off",
            location: "Front yard",
          },
          serviceType: "Valve service",
          nextCare: { choice: "no_follow_up" },
        },
      ],
    });
    const event = (await t.run(async (ctx) =>
      ctx.db
        .query("assetServiceEvents")
        .withIndex("by_place", (q) => q.eq("placeId", placeId))
        .first()
    ))!;
    await expect(
      techUser.mutation(api.passportCloseout.amendAssetServiceEvent, {
        placeId,
        eventId: event._id,
        reason: "tech edit",
        diagnosis: "changed",
      })
    ).rejects.toThrow();
  });
});

describe("passport closeout: defaults table", () => {
  test("cadence defaults follow the plan and warranty dates win for plumbing", () => {
    const completedAt = Date.UTC(2026, 0, 15);
    expect(
      defaultCareDue({
        category: "hvac_ac_unit",
        serviceType: "AC deep clean",
        completedAt,
      })
    ).toMatchObject({ dueAt: Date.UTC(2026, 6, 15), basis: "ac_clean_6_months" });
    expect(
      defaultCareDue({
        category: "hvac_ac_unit",
        serviceType: "Preventive inspection",
        completedAt,
      })
    ).toMatchObject({ basis: "hvac_check_12_months" });
    const warrantyEndsAt = Date.UTC(2026, 5, 1);
    expect(
      defaultCareDue({
        category: "plumbing_fixture",
        serviceType: "Leak repair",
        warrantyEndsAt,
        completedAt,
      })
    ).toMatchObject({ dueAt: warrantyEndsAt, basis: "warranty_inspection" });
    // Emergency fixture repair with no warranty: no automatic plan.
    expect(
      defaultCareDue({
        category: "plumbing_fixture",
        serviceType: "Emergency leak repair",
        completedAt,
      })
    ).toBeNull();
    expect(
      defaultCareDue({
        category: "plumbing_system",
        serviceType: "Water heater maintenance",
        completedAt,
      })
    ).toMatchObject({ basis: "plumbing_maintenance_12_months" });
  });

  test("experiment assignment is deterministic and roughly balanced", () => {
    const a = computeExperimentPath(50, "contact-a");
    expect(computeExperimentPath(50, "contact-a")).toBe(a);
    expect(computeExperimentPath(0, "contact-a")).toBe("control");
    expect(computeExperimentPath(100, "contact-a")).toBe("treatment");
    const buckets = Array.from({ length: 200 }, (_, i) =>
      computeExperimentPath(50, `contact-${i}`)
    );
    const treatment = buckets.filter((b) => b === "treatment").length;
    expect(treatment).toBeGreaterThan(60);
    expect(treatment).toBeLessThan(140);
  });
});

describe("passport closeout: demo ops path", () => {
  test("demo completion records closeouts and demo context is technician-safe", async () => {
    const previousFlag = process.env.ALLOW_UNAUTHENTICATED_OPS;
    process.env.ALLOW_UNAUTHENTICATED_OPS = "1";
    try {
      const t = convexTest(schema, modules);
      const placeId = await seedPlace(t, "closeout-demo");
      const owner = await ownerOf(t, placeId, "owner-closeout-demo");
      const contactId = await insertContact(t, "+66806667788");
      const bookingId = await insertBooking(t, placeId, contactId);
      const jobId = await readyJob(t, owner, placeId, bookingId);
      // Walk the demo status machine to completed with a closeout attached.
      for (const status of ["accepted", "on_the_way", "arrived", "working"] as const) {
        await t.mutation(api.marketplace.updateJobStatus, { jobId, status });
      }
      // The demo evidence gate: closeouts without a summary are rejected.
      await expect(
        t.mutation(api.marketplace.updateJobStatus, {
          jobId,
          status: "completed",
          assetCloseouts: [
            {
              newAsset: {
                category: "hvac_ac_unit",
                displayName: "Bedroom AC",
                location: "Bedroom",
              },
              serviceType: "AC deep clean",
              nextCare: { choice: "default" },
            },
          ],
        })
      ).rejects.toThrow(/completion summary/i);
      await t.mutation(api.marketplace.updateJobStatus, {
        jobId,
        status: "completed",
        completionSummary: "Deep cleaned bedroom AC, drain flushed.",
        assetCloseouts: [
          {
            newAsset: {
              category: "hvac_ac_unit",
              displayName: "Bedroom AC",
              location: "Bedroom",
            },
            serviceType: "AC deep clean",
            nextCare: { choice: "default" },
          },
        ],
      });
      // A replayed completed→completed call is a no-op (idempotent retry).
      const state = await t.run(async (ctx) => ctx.db.get(jobId));
      await t.mutation(api.marketplace.updateJobStatus, {
        jobId,
        status: "completed",
        completionSummary: "replayed",
      });
      const after = await t.run(async (ctx) => ctx.db.get(jobId));
      expect(after!.completedAt).toBe(state!.completedAt);
      expect(after!.completionSummary).toBe(state!.completionSummary);

      const events = await t.run(async (ctx) =>
        ctx.db
          .query("assetServiceEvents")
          .withIndex("by_place", (q) => q.eq("placeId", placeId))
          .collect()
      );
      expect(events).toHaveLength(1);

      const context = await t.query(
        api.passportCloseout.getDemoJobPassportContext,
        { jobId }
      );
      expect(context?.enabled).toBe(true);
      expect(context?.properties?.[0]?.assets?.[0]?.displayName).toBe(
        "Bedroom AC"
      );
    } finally {
      if (previousFlag === undefined) {
        delete process.env.ALLOW_UNAUTHENTICATED_OPS;
      } else {
        process.env.ALLOW_UNAUTHENTICATED_OPS = previousFlag;
      }
    }
  });
});

describe("passport phase 1 regression: legacy property idempotency", () => {
  test("createPropertyFromLegacyBooking retry returns the original property", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t, "legacy-idempotent");
    const owner = await ownerOf(t, placeId, "owner-legacy-idempotent");
    const contactId = await insertContact(t, "+66807778899");
    const bookingId = await insertBooking(t, placeId, contactId);
    const args = {
      placeId,
      contactId,
      bookingId,
      label: "Confirmed condo",
      confirmedAddress: "Condo 12/3, Nonthaburi",
      propertyType: "condo" as const,
    };
    const first = await owner.mutation(
      api.customerPassport.createPropertyFromLegacyBooking,
      args
    );
    const second = await owner.mutation(
      api.customerPassport.createPropertyFromLegacyBooking,
      args
    );
    expect(second).toBe(first);
    const properties = await t.run(async (ctx) =>
      ctx.db
        .query("customerProperties")
        .withIndex("by_place_contact", (q) =>
          q.eq("placeId", placeId).eq("contactId", contactId)
        )
        .collect()
    );
    expect(properties).toHaveLength(1);
  });
});
