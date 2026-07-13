import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireUnauthenticatedOpsEnabled } from "./demoOps";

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
    await deleteByPlace(ctx, "leads", place._id);
    await deleteByPlace(ctx, "bookings", place._id);
    await deleteByPlace(ctx, "quotes", place._id);
    await deleteByPlace(ctx, "jobs", place._id);
    await deleteByPlace(ctx, "payments", place._id);
    await deleteByPlace(ctx, "reviews", place._id);
    await deleteByPlace(ctx, "retentionReminders", place._id);
    await deleteByPlace(ctx, "customerServiceCases", place._id);
    await deleteByPlace(ctx, "technicians", place._id);
    await deleteByPlace(ctx, "items", place._id);
    await ctx.db.delete(place._id);
  }

  for (const phone of SEED_CONTACT_PHONES) {
    const contact = await ctx.db
      .query("contacts")
      .withIndex("by_phone", (q) => q.eq("phone", phone))
      .first();
    if (contact) await ctx.db.delete(contact._id);
  }
}

export const seedDemoWorkflow = mutation({
  args: {},
  handler: async (ctx) => {
    requireUnauthenticatedOpsEnabled();
    await clearSeed(ctx);
    const now = Date.now();

    // 1. Place (bookable, with availability windows).
    const placeId = await ctx.db.insert("places", {
      name: "Clean Air AC Service (Demo)",
      slug: SEED_SLUG,
      tagline: "Seeded demo merchant for technician + ops QA.",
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

    // 3. Technician.
    await ctx.db.insert("technicians", {
      placeId,
      name: "Somchai (Demo)",
      phone: "081-555-0101",
      skills: ["ac", "cleaning"],
      isActive: true,
      createdAt: now,
    });

    // 4. Contacts.
    const contactA = await ctx.db.insert("contacts", {
      name: "Ploy (Demo)",
      phone: SEED_CONTACT_PHONES[0],
      primaryChannel: "line",
      firstSeenAt: now,
      lastSeenAt: now,
      bookingCount: 1,
      lastBookingAt: now,
      notes: SEED_MARKER,
    });
    const contactB = await ctx.db.insert("contacts", {
      name: "Krit (Demo)",
      phone: SEED_CONTACT_PHONES[1],
      primaryChannel: "phone",
      firstSeenAt: now - 200 * 24 * 60 * 60 * 1000,
      lastSeenAt: now,
      bookingCount: 2,
      lastBookingAt: now,
      notes: SEED_MARKER,
    });

    // 5. Open lead (needs action) + a sent quote for it.
    const leadId = await ctx.db.insert("leads", {
      placeId,
      itemId,
      contactId: contactB,
      customerName: "Krit (Demo)",
      customerContact: SEED_CONTACT_PHONES[1],
      contactChannel: "phone",
      problem:
        "AC not cooling well in the bedroom, some water dripping. Wants a quote and a weekend visit.",
      preferredTime: "Weekend morning",
      status: "new",
      answers: {
        service: "AC repair",
        propertyType: "Condo",
        area: "Rattanathibet",
        urgency: "This week",
        photos: [
          "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80",
        ],
      },
      source: "facebook_ads",
      campaign: "rainy-season-ac",
      createdAt: now - 60 * 60 * 1000,
    });

    await ctx.db.insert("quotes", {
      placeId,
      leadId,
      contactId: contactB,
      itemId,
      title: "AC leak diagnosis + drain cleaning",
      lineItems: [
        { label: "Diagnosis + drain cleaning", qty: 1, unitPrice: 900, total: 900 },
        { label: "Refrigerant top-up check", qty: 1, unitPrice: 300, total: 300 },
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
      technicianName: "Somchai (Demo)",
      status: "assigned",
      checklist,
      beforePhotos: [],
      afterPhotos: [],
      assignedAt: now - 15 * 60 * 1000,
    });

    // 7. Completed history: booking -> completed job (with photos) -> paid
    //    payment -> requested review (token) -> scheduled retention reminder.
    const completedBookingId = await ctx.db.insert("bookings", {
      placeId,
      itemId,
      contactId: contactB,
      customerName: "Krit (Demo)",
      customerContact: SEED_CONTACT_PHONES[1],
      contactChannel: "phone",
      addressNotes: "House, gate code 4455.",
      scheduledDate: isoDateInDays(-3),
      arrivalWindowStart: "13:00",
      arrivalWindowEnd: "16:00",
      arrivalWindowLabel: "Afternoon 13:00-16:00",
      durationMinutes: 60,
      priceTotal: 700,
      currency: "THB",
      bookingModel: "instant",
      status: "completed",
      recurrence: "one_off",
      inputSummary: "1x Wall unit",
      reminderStatus: "scheduled",
      createdAt: now - 4 * 24 * 60 * 60 * 1000,
    });

    const completedJobId = await ctx.db.insert("jobs", {
      placeId,
      bookingId: completedBookingId,
      technicianName: "Somchai (Demo)",
      status: "completed",
      checklist,
      beforePhotos: [
        "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=600&q=80",
      ],
      afterPhotos: [
        "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80",
      ],
      customerSignoff: true,
      assignedAt: now - 4 * 24 * 60 * 60 * 1000,
      checkInAt: now - 3 * 24 * 60 * 60 * 1000,
      completedAt: now - 3 * 24 * 60 * 60 * 1000,
    });

    await ctx.db.insert("payments", {
      placeId,
      bookingId: completedBookingId,
      jobId: completedJobId,
      contactId: contactB,
      method: "promptpay",
      amount: 700,
      currency: "THB",
      status: "paid",
      receiptNo: `RCPT-SEED-${now}`,
      paidAt: now - 3 * 24 * 60 * 60 * 1000,
      createdAt: now - 3 * 24 * 60 * 60 * 1000,
    });

    const reviewToken = makeToken("review");
    await ctx.db.insert("reviews", {
      placeId,
      bookingId: completedBookingId,
      jobId: completedJobId,
      contactId: contactB,
      channel: "internal",
      token: reviewToken,
      status: "requested",
      createdAt: now - 3 * 24 * 60 * 60 * 1000,
    });

    const bookAgainToken = makeToken("again");
    await ctx.db.insert("retentionReminders", {
      placeId,
      contactId: contactB,
      bookingId: completedBookingId,
      itemId,
      serviceLabel: "Wall unit AC deep clean",
      dueAt: now - 24 * 60 * 60 * 1000, // due (in the past) so it shows in needs-action
      channel: "phone",
      status: "scheduled",
      bookAgainToken,
      createdAt: now - 3 * 24 * 60 * 60 * 1000,
    });

    return {
      slug: SEED_SLUG,
      placeId,
      demoJobId: activeJobId,
      completedJobId,
      reviewToken,
      bookAgainToken,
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
    };
  },
});
