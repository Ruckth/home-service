import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { requireUnauthenticatedOpsEnabled } from "./demoOps";
import { recordEvent } from "./audit";

// Deterministic demo/seed workflow data so the technician route
// (/tech/jobs/[id]) and the full merchant funnel can be reviewed and tested
// without manually creating live records. Everything created here is scoped to
// a single, stable seed place so re-running the seed is idempotent.

const SEED_SLUG = "demo-seed-ac";
const SEED_MARKER = "seed:home-service-demo";
const SEED_CONTACT_PHONES = ["080-000-0001", "080-000-0002"];

function makeToken(prefix: string) {
  return `${prefix}_seed_${Math.random().toString(36).slice(2, 10)}`;
}

function isoDateInDays(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function deleteByPlace(
  ctx: MutationCtx,
  table:
    | "items"
    | "leads"
    | "bookings"
    | "quotes"
    | "jobs"
    | "payments"
    | "reviews"
    | "retentionReminders"
    | "customerServiceCases"
    | "customerCarePassportSettings"
    | "customerProperties"
    | "serviceAssets"
    | "assetServiceEvents"
    | "assetCarePlans"
    | "auditEvents"
    | "technicians",
  placeId: Id<"places">
) {
  const rows = await ctx.db
    .query(table)
    .withIndex("by_place", (q) => q.eq("placeId", placeId))
    .collect();
  await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
}

async function clearSeed(ctx: MutationCtx) {
  const place = await ctx.db
    .query("places")
    .withIndex("by_slug", (q) => q.eq("slug", SEED_SLUG))
    .unique();

  if (place) {
    await deleteByPlace(ctx, "assetCarePlans", place._id);
    await deleteByPlace(ctx, "assetServiceEvents", place._id);
    await deleteByPlace(ctx, "serviceAssets", place._id);
    await deleteByPlace(ctx, "customerProperties", place._id);
    await deleteByPlace(ctx, "auditEvents", place._id);
    await deleteByPlace(ctx, "leads", place._id);
    await deleteByPlace(ctx, "bookings", place._id);
    await deleteByPlace(ctx, "quotes", place._id);
    await deleteByPlace(ctx, "jobs", place._id);
    await deleteByPlace(ctx, "payments", place._id);
    await deleteByPlace(ctx, "reviews", place._id);
    await deleteByPlace(ctx, "retentionReminders", place._id);
    await deleteByPlace(ctx, "customerServiceCases", place._id);
    await deleteByPlace(ctx, "customerCarePassportSettings", place._id);
    await deleteByPlace(ctx, "technicians", place._id);
    await deleteByPlace(ctx, "items", place._id);
    await ctx.db.delete(place._id);
  }

  for (const phone of SEED_CONTACT_PHONES) {
    const contacts = await ctx.db
      .query("contacts")
      .withIndex("by_phone", (q) => q.eq("phone", phone))
      .collect();
    await Promise.all(contacts.map((contact) => ctx.db.delete(contact._id)));
  }
}

export const seedDemoWorkflow = mutation({
  args: { reset: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    requireUnauthenticatedOpsEnabled();
    const existingPlace = await ctx.db
      .query("places")
      .withIndex("by_slug", (q) => q.eq("slug", SEED_SLUG))
      .unique();
    if (existingPlace && !args.reset) {
      const [jobs, review, reminder, property] = await Promise.all([
        ctx.db
          .query("jobs")
          .withIndex("by_place", (q) => q.eq("placeId", existingPlace._id))
          .collect(),
        ctx.db
          .query("reviews")
          .withIndex("by_place", (q) => q.eq("placeId", existingPlace._id))
          .first(),
        ctx.db
          .query("retentionReminders")
          .withIndex("by_place", (q) => q.eq("placeId", existingPlace._id))
          .first(),
        ctx.db
          .query("customerProperties")
          .withIndex("by_place", (q) => q.eq("placeId", existingPlace._id))
          .first(),
      ]);
      const active = jobs
        .filter((job) => job.status !== "completed" && job.status !== "cancelled")
        .sort((a, b) => b.assignedAt - a.assignedAt)[0];
      const completed = jobs
        .filter((job) => job.status === "completed")
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))[0];
      return {
        slug: SEED_SLUG,
        placeId: existingPlace._id,
        demoJobId: active?._id ?? jobs[0]?._id,
        completedJobId: completed?._id,
        reviewToken: review?.token,
        bookAgainToken: reminder?.bookAgainToken,
        passportContactId: property?.contactId,
        techRoute: "/tech/jobs/demo",
      };
    }
    await clearSeed(ctx);
    const now = Date.now();

    // 1. Place (bookable, with availability windows).
    const placeId = await ctx.db.insert("places", {
      name: "Clean Air & Pipe Home Service (Demo)",
      slug: SEED_SLUG,
      tagline: "Seeded HVAC and plumbing merchant for technician + ops QA.",
      description:
        "Deterministic demo place used to exercise the full workflow: lead, quote, booking, dispatch, technician job, payment, review, and retention.",
      city: "Nonthaburi",
      area: "Rattanathibet, Bang Yai",
      mapUrl: "https://maps.google.com/?q=Rattanathibet+Nonthaburi",
      phone: "089-555-0188",
      lineUrl: "https://line.me/R/ti/p/@cleanair",
      coverImageUrl:
        "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=1200&q=80",
      galleryImageUrls: [
        "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=1200&q=80",
        "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=1200&q=80",
      ],
      warrantyLabel: "14-day airflow and drain follow-up",
      faqs: [
        {
          question: "How often should I clean my AC?",
          answer:
            "Every 6 months for most homes, or every 3 months with heavy daily use.",
        },
        {
          question: "Do you take before and after photos?",
          answer: "Yes. Technicians must add before/after photos before completing a job.",
        },
      ],
      reviews: [
        {
          author: "Krit",
          rating: 5,
          service: "AC deep clean",
          comment: "Clear price before booking and photos sent after cleaning.",
        },
        {
          author: "Ploy",
          rating: 5,
          service: "AC drain cleaning",
          comment: "Fixed the water leak and reminded me about the next service cycle.",
        },
      ],
      availability: {
        weekdays: [1, 2, 3, 4, 5, 6],
        arrivalWindows: [
          { start: "09:00", end: "12:00", label: "Morning 09:00-12:00" },
          { start: "13:00", end: "16:00", label: "Afternoon 13:00-16:00" },
          { start: "16:00", end: "19:00", label: "Evening 16:00-19:00" },
        ],
        leadTimeDays: 1,
        horizonDays: 14,
      },
      isActive: true,
      createdAt: now,
    });

    // Phase 0 rollout is explicit for the deterministic demo only. Every real
    // merchant without a settings row remains disabled by default.
    await ctx.db.insert("customerCarePassportSettings", {
      placeId,
      enabled: true,
      customerMessageLocale: "th",
      fallbackLocale: "en",
      timezone: "Asia/Bangkok",
      treatmentAllocationPercent: 50,
      createdAt: now,
      updatedAt: now,
    });

    // 2. Bookable item + a quote-only repair item.
    const checklist = [
      "Protect floor and wall area",
      "Disassemble cover and filters",
      "Wash coil, filter, tray, and drain line",
      "Take after photos and test airflow",
    ];
    const itemId = await ctx.db.insert("items", {
      placeId,
      title: "Wall unit AC deep clean",
      description:
        "Disassemble, wash filters and drain tray, clear drainage, and check airflow before leaving.",
      category: "Air conditioning",
      priceLabel: "From THB 700 / unit",
      imageUrl:
        "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=900&q=80",
      booking: {
        bookingModel: "instant",
        priceUnit: "per_unit",
        basePrice: 700,
        currency: "THB",
        minUnits: 1,
        durationMinutes: 15,
        durationPerUnit: 45,
        recurringEnabled: true,
        serviceIntervalMonths: 6,
        warrantyLabel: "14-day airflow and drain follow-up",
        checklist,
      },
      isActive: true,
      createdAt: now,
    });

    await ctx.db.insert("items", {
      placeId,
      title: "AC not cooling / leaking - repair",
      description:
        "Diagnose weak cooling, water leaks, or noise. We review photos, then quote parts and labour.",
      category: "Air conditioning",
      priceLabel: "Quote after diagnosis",
      imageUrl:
        "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=900&q=80",
      isActive: true,
      createdAt: now,
    });

    const plumbingChecklist = [
      "Protect the work area",
      "Confirm and photograph the leak source",
      "Complete the repair",
      "Pressure-test and photograph the result",
    ];
    const plumbingItemId = await ctx.db.insert("items", {
      placeId,
      title: "Plumbing diagnosis and repair",
      description:
        "Diagnose a fixture or water-system issue, agree the repair, test it, and record the result.",
      category: "Plumbing",
      priceLabel: "From THB 900",
      imageUrl:
        "https://images.unsplash.com/photo-1585704032915-c3400ca199e7?auto=format&fit=crop&w=900&q=80",
      booking: {
        bookingModel: "request",
        priceUnit: "flat",
        basePrice: 900,
        currency: "THB",
        durationMinutes: 90,
        recurringEnabled: false,
        checklist: plumbingChecklist,
      },
      isActive: true,
      createdAt: now,
    });

    // 3. Technician.
    const technicianId = await ctx.db.insert("technicians", {
      placeId,
      name: "Somchai (Demo)",
      phone: "081-555-0101",
      skills: ["ac", "cleaning", "plumbing"],
      isActive: true,
      createdAt: now,
    });

    // 4. Contacts.
    const contactA = await ctx.db.insert("contacts", {
      name: "Ploy (Demo)",
      phone: SEED_CONTACT_PHONES[0],
      normalizedPhone: "+66800000001",
      primaryChannel: "line",
      firstSeenAt: now - 200 * 24 * 60 * 60 * 1000,
      lastSeenAt: now,
      bookingCount: 3,
      lastBookingAt: now,
      notes: SEED_MARKER,
    });
    const contactB = await ctx.db.insert("contacts", {
      name: "Krit (Demo)",
      phone: SEED_CONTACT_PHONES[1],
      normalizedPhone: "+66800000002",
      primaryChannel: "phone",
      firstSeenAt: now - 200 * 24 * 60 * 60 * 1000,
      lastSeenAt: now,
      bookingCount: 2,
      lastBookingAt: now,
      notes: SEED_MARKER,
    });

    // Phase 1 Passport fixture: office-confirmed properties and two assets per
    // household. These are explicit records, never parsed from booking notes.
    const ployPropertyId = await ctx.db.insert("customerProperties", {
      placeId,
      contactId: contactA,
      label: "Ploy condo",
      confirmedAddress: "Condo 12/3, Rattanathibet Road, Nonthaburi",
      area: "Rattanathibet",
      propertyType: "condo",
      accessNotes: "Check in at reception; small dog in the unit.",
      createdAt: now - 200 * 24 * 60 * 60 * 1000,
      updatedAt: now,
    });
    const kritPropertyId = await ctx.db.insert("customerProperties", {
      placeId,
      contactId: contactB,
      label: "Krit house",
      confirmedAddress: "House 88, Bang Yai, Nonthaburi",
      area: "Bang Yai",
      propertyType: "house",
      accessNotes: "Call before arrival for the gate code.",
      createdAt: now - 200 * 24 * 60 * 60 * 1000,
      updatedAt: now,
    });

    const assetIds = [
      await ctx.db.insert("serviceAssets", {
        placeId,
        propertyId: ployPropertyId,
        contactId: contactA,
        category: "hvac_ac_unit",
        displayName: "Master bedroom AC",
        location: "Master bedroom",
        status: "active",
        manufacturer: "Daikin",
        model: "FTKQ12",
        details: { kind: "hvac_ac_unit", unitType: "wall", capacityBtu: 12000 },
        createdAt: now - 200 * 24 * 60 * 60 * 1000,
        updatedAt: now,
      }),
      await ctx.db.insert("serviceAssets", {
        placeId,
        propertyId: ployPropertyId,
        contactId: contactA,
        category: "hvac_ac_unit",
        displayName: "Living room AC",
        location: "Living room",
        status: "active",
        manufacturer: "Mitsubishi Electric",
        details: { kind: "hvac_ac_unit", unitType: "wall", capacityBtu: 18000 },
        createdAt: now - 200 * 24 * 60 * 60 * 1000,
        updatedAt: now,
      }),
      await ctx.db.insert("serviceAssets", {
        placeId,
        propertyId: kritPropertyId,
        contactId: contactB,
        category: "plumbing_fixture",
        displayName: "Kitchen sink",
        location: "Kitchen cabinet",
        status: "active",
        details: { kind: "plumbing_fixture", fixtureType: "sink", material: "stainless steel" },
        createdAt: now - 200 * 24 * 60 * 60 * 1000,
        updatedAt: now,
      }),
      await ctx.db.insert("serviceAssets", {
        placeId,
        propertyId: kritPropertyId,
        contactId: contactB,
        category: "plumbing_system",
        displayName: "Water heater supply",
        location: "Utility room",
        status: "active",
        details: { kind: "plumbing_system", systemType: "hot water", material: "copper" },
        createdAt: now - 200 * 24 * 60 * 60 * 1000,
        updatedAt: now,
      }),
    ];

    // 5. Open lead (needs action) + a sent quote for it.
    const leadId = await ctx.db.insert("leads", {
      placeId,
      itemId: plumbingItemId,
      contactId: contactB,
      customerName: "Krit (Demo)",
      customerContact: SEED_CONTACT_PHONES[1],
      contactChannel: "phone",
      problem:
        "Kitchen sink is leaking under the cabinet. Wants a quote and a weekend visit.",
      preferredTime: "Weekend morning",
      status: "new",
      answers: {
        service: "Kitchen sink leak repair",
        propertyType: "House",
        area: "Rattanathibet",
        urgency: "This week",
        photos: [
          "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80",
        ],
      },
      source: "facebook_ads",
      campaign: "home-plumbing-care",
      createdAt: now - 60 * 60 * 1000,
    });

    await ctx.db.insert("quotes", {
      placeId,
      leadId,
      contactId: contactB,
      itemId: plumbingItemId,
      title: "Kitchen sink leak diagnosis + repair",
      lineItems: [
        { label: "Leak diagnosis", qty: 1, unitPrice: 500, total: 500 },
        { label: "Trap and seal replacement", qty: 1, unitPrice: 700, total: 700 },
      ],
      discount: 0,
      subtotal: 1200,
      total: 1200,
      currency: "THB",
      status: "sent",
      validUntil: now + 7 * 24 * 60 * 60 * 1000,
      followUpAt: now + 24 * 60 * 60 * 1000,
      createdAt: now - 30 * 60 * 1000,
      updatedAt: now - 30 * 60 * 1000,
    });

    // 6. Active booking + assigned job = the technician QA target.
    const scheduledDate = isoDateInDays(1);
    const activeBookingId = await ctx.db.insert("bookings", {
      placeId,
      itemId,
      contactId: contactA,
      customerName: "Ploy (Demo)",
      customerContact: SEED_CONTACT_PHONES[0],
      contactChannel: "line",
      addressNotes: "Condo 12/3, 8th floor. Reception has spare key. One small dog.",
      scheduledDate,
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "12:00",
      arrivalWindowLabel: "Morning 09:00-12:00",
      durationMinutes: 105,
      priceTotal: 1400,
      currency: "THB",
      bookingModel: "instant",
      status: "assigned",
      recurrence: "one_off",
      inputSummary: "2x Wall unit",
      rescheduleToken: makeToken("reschedule"),
      reminderStatus: "scheduled",
      createdAt: now - 20 * 60 * 1000,
    });

    const activeJobId = await ctx.db.insert("jobs", {
      placeId,
      bookingId: activeBookingId,
      technicianId,
      technicianName: "Somchai (Demo)",
      status: "assigned",
      checklist,
      beforePhotos: [],
      afterPhotos: [],
      assignedAt: now - 15 * 60 * 1000,
    });

    // 7. Two completed HVAC visits for Ploy and two plumbing visits for Krit.
    // These are legacy job records with asset-like context in the existing
    // fields; Phase 1 will migrate that context into Passport asset rows.
    const completedHistories = [
      {
        contactId: contactA,
        itemId,
        customerName: "Ploy (Demo)",
        customerContact: SEED_CONTACT_PHONES[0],
        contactChannel: "line" as const,
        addressNotes: "Condo 12/3, 8th floor. Master bedroom wall unit.",
        inputSummary: "Master bedroom AC — deep clean and drain flush",
        diagnosis: "Dust-loaded coil and slow condensate drain",
        completionSummary: "Deep-cleaned the master bedroom unit and flushed the drain line.",
        materials: ["Drain-safe cleaner"],
        warrantyNote: "14-day airflow and drain follow-up",
        daysAgo: 180,
        priceTotal: 700,
        checklist,
      },
      {
        contactId: contactA,
        itemId,
        customerName: "Ploy (Demo)",
        customerContact: SEED_CONTACT_PHONES[0],
        contactChannel: "line" as const,
        addressNotes: "Condo 12/3, 8th floor. Living room wall unit.",
        inputSummary: "Living room AC — deep clean and airflow check",
        diagnosis: "Restricted filter and dust on evaporator coil",
        completionSummary: "Cleaned the living room unit, filter, coil, tray, and tested airflow.",
        materials: ["Coil cleaner"],
        warrantyNote: "14-day airflow follow-up",
        daysAgo: 30,
        priceTotal: 900,
        checklist,
      },
      {
        contactId: contactB,
        itemId: plumbingItemId,
        customerName: "Krit (Demo)",
        customerContact: SEED_CONTACT_PHONES[1],
        contactChannel: "phone" as const,
        addressNotes: "House, gate code 4455. Kitchen sink cabinet.",
        inputSummary: "Kitchen sink — leaking trap and failed seal",
        diagnosis: "Cracked P-trap and deteriorated compression seal",
        completionSummary: "Replaced the kitchen P-trap and seals, then leak-tested the cabinet.",
        materials: ["PVC P-trap", "Compression seals"],
        warrantyNote: "30-day workmanship warranty",
        daysAgo: 90,
        priceTotal: 1200,
        checklist: plumbingChecklist,
      },
      {
        contactId: contactB,
        itemId: plumbingItemId,
        customerName: "Krit (Demo)",
        customerContact: SEED_CONTACT_PHONES[1],
        contactChannel: "phone" as const,
        addressNotes: "House, utility room. Wall-mounted water heater.",
        inputSummary: "Utility-room water heater — relief valve inspection",
        diagnosis: "Relief valve weeping under pressure",
        completionSummary: "Replaced the relief valve and verified stable pressure with no leaks.",
        materials: ["Pressure relief valve", "Thread seal tape"],
        warrantyNote: "90-day replacement-part warranty",
        daysAgo: 20,
        priceTotal: 1500,
        checklist: plumbingChecklist,
      },
    ];

    const historyIds: Array<{
      bookingId: Id<"bookings">;
      jobId: Id<"jobs">;
      paymentId: Id<"payments">;
      eventId: Id<"assetServiceEvents">;
      completedAt: number;
    }> = [];

    for (const [index, history] of completedHistories.entries()) {
      const completedAt = now - history.daysAgo * 24 * 60 * 60 * 1000;
      const bookingId = await ctx.db.insert("bookings", {
        placeId,
        itemId: history.itemId,
        contactId: history.contactId,
        customerName: history.customerName,
        customerContact: history.customerContact,
        contactChannel: history.contactChannel,
        addressNotes: history.addressNotes,
        scheduledDate: isoDateInDays(-history.daysAgo),
        arrivalWindowStart: "13:00",
        arrivalWindowEnd: "16:00",
        arrivalWindowLabel: "Afternoon 13:00-16:00",
        durationMinutes: 90,
        priceTotal: history.priceTotal,
        currency: "THB",
        bookingModel:
          history.itemId === plumbingItemId ? "request" : "instant",
        status: "completed",
        recurrence: "one_off",
        inputSummary: history.inputSummary,
        reminderStatus: "scheduled",
        createdAt: completedAt - 24 * 60 * 60 * 1000,
      });
      const jobId = await ctx.db.insert("jobs", {
        placeId,
        bookingId,
        technicianId,
        technicianName: "Somchai (Demo)",
        status: "completed",
        checklist: history.checklist,
        checklistDone: history.checklist.map((_, checklistIndex) => checklistIndex),
        beforePhotos: [
          "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=600&q=80",
        ],
        afterPhotos: [
          "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80",
        ],
        diagnosis: history.diagnosis,
        materials: history.materials,
        completionSummary: history.completionSummary,
        warrantyNote: history.warrantyNote,
        customerSignoff: true,
        assignedAt: completedAt - 2 * 60 * 60 * 1000,
        checkInAt: completedAt - 90 * 60 * 1000,
        completedAt,
      });

      const paymentId = await ctx.db.insert("payments", {
        placeId,
        bookingId,
        jobId,
        contactId: history.contactId,
        method: "promptpay",
        amount: history.priceTotal,
        currency: "THB",
        status: "paid",
        receiptNo: `RCPT-SEED-${now}-${index + 1}`,
        paidAt: completedAt,
        createdAt: completedAt,
      });
      const assetId = assetIds[index];
      if (!assetId) throw new Error("Passport demo asset was not created.");
      const propertyId =
        history.contactId === contactA ? ployPropertyId : kritPropertyId;
      const eventId = await ctx.db.insert("assetServiceEvents", {
        placeId,
        contactId: history.contactId,
        propertyId,
        assetId,
        bookingId,
        jobId,
        paymentId,
        serviceType: history.inputSummary,
        diagnosis: history.diagnosis,
        workPerformed: history.completionSummary,
        materials: history.materials,
        beforePhotoUrls: [
          "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=600&q=80",
        ],
        afterPhotoUrls: [
          "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80",
        ],
        recommendation: history.warrantyNote,
        actorTechnicianId: technicianId,
        dedupeKey: `seed:asset-service:${index + 1}`,
        sourceTable: "jobs",
        sourceId: jobId,
        occurredAt: completedAt,
        createdAt: completedAt,
      });
      await recordEvent(ctx, {
        placeId,
        contactId: history.contactId,
        propertyId,
        assetId,
        sourceKey: `seed:asset-service:${index + 1}`,
        actor: null,
        entityTable: "assetServiceEvents",
        entityId: eventId,
        action: "passport.service_evidence.seeded",
        summary: history.completionSummary,
        data: { bookingId, jobId, paymentId, serviceType: history.inputSummary },
        occurredAt: completedAt,
      });
      historyIds.push({ bookingId, jobId, paymentId, eventId, completedAt });
    }

    // Phase 3 fixture: the 180-day-old AC deep clean is due for its 6-month
    // care cycle now. Scheduled + slightly overdue so the Care due queue and
    // the asset-specific Book Again link are demonstrable immediately.
    const acHistory = historyIds[0];
    const acAssetId = assetIds[0];
    if (acHistory && acAssetId) {
      const careToken = makeToken("care");
      await ctx.db.insert("assetCarePlans", {
        placeId,
        contactId: contactA,
        propertyId: ployPropertyId,
        assetId: acAssetId,
        sourceServiceEventId: acHistory.eventId,
        cadence: "default",
        serviceLabel: "AC deep clean",
        dueAt: now - 2 * 24 * 60 * 60 * 1000,
        status: "scheduled",
        experimentPath: "treatment",
        assignmentKey: contactA,
        dedupeKey: `care:seed:asset-service:1`,
        bookAgainToken: careToken,
        createdAt: acHistory.completedAt,
        updatedAt: now,
      });
    }

    const primaryHistory = historyIds[2];
    if (!primaryHistory) throw new Error("Passport demo history was not created.");
    const completedBookingId = primaryHistory.bookingId;
    const completedJobId = primaryHistory.jobId;

    const reviewToken = makeToken("review");
    await ctx.db.insert("reviews", {
      placeId,
      bookingId: completedBookingId,
      jobId: completedJobId,
      contactId: contactB,
      channel: "internal",
      token: reviewToken,
      status: "requested",
      createdAt: primaryHistory.completedAt,
    });

    const bookAgainToken = makeToken("again");
    await ctx.db.insert("retentionReminders", {
      placeId,
      contactId: contactB,
      bookingId: completedBookingId,
      itemId: plumbingItemId,
      serviceLabel: "Kitchen sink leak repair",
      dueAt: now - 24 * 60 * 60 * 1000, // due (in the past) so it shows in needs-action
      channel: "phone",
      status: "scheduled",
      bookAgainToken,
      createdAt: primaryHistory.completedAt,
    });

    return {
      slug: SEED_SLUG,
      placeId,
      demoJobId: activeJobId,
      completedJobId,
      reviewToken,
      bookAgainToken,
      passportContactId: contactB,
      techRoute: "/tech/jobs/demo",
    };
  },
});

// Resolve the stable technician QA job so /tech/jobs/demo always works after
// seeding. Prefers an in-progress (non-completed) job, else the newest job.
export const getDemoJob = query({
  args: {},
  handler: async (ctx) => {
    requireUnauthenticatedOpsEnabled();
    const place = await ctx.db
      .query("places")
      .withIndex("by_slug", (q) => q.eq("slug", SEED_SLUG))
      .unique();
    if (!place) return null;

    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_place", (q) => q.eq("placeId", place._id))
      .collect();
    if (jobs.length === 0) return null;

    const active = jobs
      .filter((job: Doc<"jobs">) => job.status !== "completed" && job.status !== "cancelled")
      .sort((a, b) => b.assignedAt - a.assignedAt)[0];
    const job = active ?? jobs.sort((a, b) => b.assignedAt - a.assignedAt)[0];

    return { jobId: job._id, slug: SEED_SLUG };
  },
});

// Lightweight seed status for admin/QA surfaces.
export const getSeedInfo = query({
  args: {},
  handler: async (ctx) => {
    requireUnauthenticatedOpsEnabled();
    const place = await ctx.db
      .query("places")
      .withIndex("by_slug", (q) => q.eq("slug", SEED_SLUG))
      .unique();
    if (!place) return { seeded: false as const };

    const jobs = await ctx.db
      .query("jobs")
      .withIndex("by_place", (q) => q.eq("placeId", place._id))
      .collect();
    const active = jobs
      .filter((job) => job.status !== "completed" && job.status !== "cancelled")
      .sort((a, b) => b.assignedAt - a.assignedAt)[0];

    return {
      seeded: true as const,
      slug: SEED_SLUG,
      placeSlug: place.slug,
      demoJobId: (active ?? jobs[0])?._id ?? null,
      passportContactId: (
        await ctx.db
          .query("customerProperties")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .order("desc")
          .first()
      )?.contactId ?? null,
    };
  },
});
