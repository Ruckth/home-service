import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { v } from "convex/values";
import {
  calculateBookingQuote,
  summarizeBookingInput,
  type BookingInput,
} from "../src/lib/booking";

const fallbackCover =
  "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=1200&q=80";

const contactChannel = v.union(
  v.literal("phone"),
  v.literal("line"),
  v.literal("facebook"),
  v.literal("email"),
  v.literal("form"),
  v.literal("call"),
  v.literal("messenger"),
  v.literal("whatsapp"),
  v.literal("qr")
);

const attributionArg = v.optional(
  v.object({
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
    utmContent: v.optional(v.string()),
    utmTerm: v.optional(v.string()),
    gclid: v.optional(v.string()),
    fbclid: v.optional(v.string()),
    referrer: v.optional(v.string()),
    landingUrl: v.optional(v.string()),
    device: v.optional(v.string()),
    source: v.optional(v.string()),
    campaign: v.optional(v.string()),
    capturedAt: v.optional(v.number()),
  })
);

const bookingModelArg = v.union(
  v.literal("quote"),
  v.literal("instant"),
  v.literal("request"),
  v.literal("survey")
);

const pricePathArg = v.union(
  v.literal("fixed_price"),
  v.literal("estimate_range"),
  v.literal("site_assessment_required"),
  v.literal("emergency_callout")
);

const priceUnitArg = v.union(
  v.literal("flat"),
  v.literal("per_unit"),
  v.literal("per_room"),
  v.literal("per_sqft"),
  v.literal("per_hour")
);

const intakeAnswersArg = v.optional(
  v.object({
    service: v.optional(v.string()),
    units: v.optional(v.number()),
    propertyType: v.optional(v.string()),
    area: v.optional(v.string()),
    preferredDate: v.optional(v.string()),
    urgency: v.optional(v.string()),
    photos: v.optional(v.array(v.string())),
  })
);

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function makeToken(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

function addMonths(timestamp: number, months: number) {
  const date = new Date(timestamp);
  date.setMonth(date.getMonth() + months);
  return date.getTime();
}

async function upsertContact(
  ctx: MutationCtx,
  args: {
    name?: string;
    customerContact?: string;
    contactChannel?: string;
  }
) {
  const now = Date.now();
  const contactText = args.customerContact?.trim();
  let existing: Doc<"contacts"> | null = null;

  if (contactText && /@/.test(contactText)) {
    existing = await ctx.db
      .query("contacts")
      .withIndex("by_email", (q) => q.eq("email", contactText))
      .first();
  }
  if (!existing && contactText) {
    existing = await ctx.db
      .query("contacts")
      .withIndex("by_phone", (q) => q.eq("phone", contactText))
      .first();
  }
  if (!existing && args.contactChannel === "line" && contactText) {
    existing = await ctx.db
      .query("contacts")
      .withIndex("by_line_user", (q) => q.eq("lineUserId", contactText))
      .first();
  }

  const patch = {
    ...(args.name ? { name: args.name } : {}),
    ...(contactText && /@/.test(contactText) ? { email: contactText } : {}),
    ...(contactText && !/@/.test(contactText) ? { phone: contactText } : {}),
    ...(args.contactChannel === "line" && contactText
      ? { lineUserId: contactText }
      : {}),
    ...(args.contactChannel ? { primaryChannel: args.contactChannel as never } : {}),
    lastSeenAt: now,
  };

  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }

  return ctx.db.insert("contacts", {
    ...patch,
    firstSeenAt: now,
    bookingCount: 0,
  });
}

export const listPlaces = query({
  args: {},
  handler: async (ctx) => {
    const places = await ctx.db
      .query("places")
      .withIndex("by_active", (q) => q.eq("isActive", true))
      .collect();

    return Promise.all(
      places.map(async (place) => {
        const items = await ctx.db
          .query("items")
          .withIndex("by_place", (q) => q.eq("placeId", place._id))
          .collect();

        return {
          ...place,
          items: items.filter((item) => item.isActive),
        };
      })
    );
  },
});

export const getPlaceBySlug = query({
  args: {
    slug: v.string(),
  },
  handler: async (ctx, args) => {
    const place = await ctx.db
      .query("places")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();

    if (!place || !place.isActive) {
      return null;
    }

    const items = await ctx.db
      .query("items")
      .withIndex("by_place", (q) => q.eq("placeId", place._id))
      .collect();

    return {
      ...place,
      items: items.filter((item) => item.isActive),
    };
  },
});

export const createMerchantPost = mutation({
  args: {
    placeName: v.string(),
    tagline: v.string(),
    placeDescription: v.string(),
    city: v.string(),
    area: v.string(),
    phone: v.optional(v.string()),
    lineUrl: v.optional(v.string()),
    facebookUrl: v.optional(v.string()),
    coverImageUrl: v.optional(v.string()),
    galleryImageUrls: v.array(v.string()),
    itemTitle: v.string(),
    itemDescription: v.string(),
    category: v.string(),
    priceLabel: v.string(),
    itemImageUrl: v.optional(v.string()),
    bookingModel: v.optional(bookingModelArg),
    pricePath: v.optional(pricePathArg),
    priceUnit: v.optional(priceUnitArg),
    basePrice: v.optional(v.number()),
    durationMinutes: v.optional(v.number()),
    serviceIntervalMonths: v.optional(v.number()),
    warrantyLabel: v.optional(v.string()),
    checklistText: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const baseSlug = slugify(args.placeName) || `place-${now}`;
    let slug = baseSlug;
    let suffix = 2;

    while (
      await ctx.db
        .query("places")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique()
    ) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }

    const gallery =
      args.galleryImageUrls.length > 0
        ? args.galleryImageUrls
        : [args.coverImageUrl || args.itemImageUrl || fallbackCover];
    const bookableModel =
      args.bookingModel === "instant" || args.bookingModel === "request"
        ? args.bookingModel
        : undefined;
    const isBookable = Boolean(bookableModel);
    const checklist = (args.checklistText ?? "")
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean);

    const placeId = await ctx.db.insert("places", {
      name: args.placeName,
      slug,
      tagline: args.tagline,
      description: args.placeDescription,
      city: args.city,
      area: args.area,
      phone: args.phone,
      lineUrl: args.lineUrl,
      facebookUrl: args.facebookUrl,
      coverImageUrl: args.coverImageUrl || gallery[0] || fallbackCover,
      galleryImageUrls: gallery,
      ...(isBookable
        ? {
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
          }
        : {}),
      isActive: true,
      createdAt: now,
    });

    const itemBase = {
      placeId,
      title: args.itemTitle,
      description: args.itemDescription,
      category: args.category,
      priceLabel: args.priceLabel,
      imageUrl: args.itemImageUrl || args.coverImageUrl || gallery[0] || fallbackCover,
      isActive: true,
      createdAt: now,
    };

    const itemId = bookableModel
      ? await ctx.db.insert("items", {
          ...itemBase,
          booking: {
            bookingModel: bookableModel,
            pricePath: args.pricePath ?? "fixed_price",
            priceUnit: args.priceUnit ?? "flat",
            basePrice: Math.max(0, args.basePrice ?? 0),
            currency: "THB",
            durationMinutes: Math.max(15, args.durationMinutes ?? 60),
            recurringEnabled: Boolean(args.serviceIntervalMonths),
            ...(args.serviceIntervalMonths
              ? { serviceIntervalMonths: args.serviceIntervalMonths }
              : {}),
            ...(args.warrantyLabel ? { warrantyLabel: args.warrantyLabel } : {}),
            ...(checklist.length > 0 ? { checklist } : {}),
          },
        })
      : await ctx.db.insert("items", itemBase);

    return { placeId, itemId, slug };
  },
});

export const createLead = mutation({
  args: {
    placeId: v.id("places"),
    itemId: v.optional(v.id("items")),
    customerName: v.string(),
    customerContact: v.string(),
    contactChannel,
    problem: v.string(),
    preferredTime: v.optional(v.string()),
    answers: intakeAnswersArg,
    attribution: attributionArg,
  },
  handler: async (ctx, args) => {
    const contactId = await upsertContact(ctx, {
      name: args.customerName,
      customerContact: args.customerContact,
      contactChannel: args.contactChannel,
    });

    return ctx.db.insert("leads", {
      ...args,
      contactId,
      status: "new",
      source: args.attribution?.source,
      campaign: args.attribution?.campaign,
      createdAt: Date.now(),
    });
  },
});

export const createBooking = mutation({
  args: {
    placeId: v.id("places"),
    itemId: v.id("items"),
    customerName: v.string(),
    customerContact: v.string(),
    contactChannel,
    addressNotes: v.optional(v.string()),
    scheduledDate: v.string(),
    arrivalWindowStart: v.string(),
    arrivalWindowEnd: v.string(),
    arrivalWindowLabel: v.string(),
    bookingInput: v.object({
      unitTypeKey: v.optional(v.string()),
      unitCount: v.optional(v.number()),
      bedrooms: v.optional(v.number()),
      bathrooms: v.optional(v.number()),
      sqft: v.optional(v.number()),
      hours: v.optional(v.number()),
      addOnKeys: v.optional(v.array(v.string())),
    }),
    recurrence: v.union(
      v.literal("one_off"),
      v.literal("weekly"),
      v.literal("biweekly"),
      v.literal("monthly")
    ),
    attribution: attributionArg,
  },
  handler: async (ctx, args) => {
    const place = await ctx.db.get(args.placeId);
    if (!place || !place.isActive) {
      throw new Error("Place not found.");
    }

    const item = await ctx.db.get(args.itemId);
    if (!item || item.placeId !== args.placeId) {
      throw new Error("Item not found for this place.");
    }

    const booking = item.booking;
    const model = booking?.bookingModel;
    if (!booking || (model !== "instant" && model !== "request")) {
      throw new Error("This service is not bookable.");
    }

    if (args.recurrence !== "one_off" && !booking.recurringEnabled) {
      throw new Error("Recurring bookings are not enabled for this service.");
    }

    const configuredWindows = place.availability?.arrivalWindows ?? [];
    if (
      configuredWindows.length > 0 &&
      !configuredWindows.some(
        (window) =>
          window.start === args.arrivalWindowStart &&
          window.end === args.arrivalWindowEnd &&
          window.label === args.arrivalWindowLabel
      )
    ) {
      throw new Error("Arrival window is not available for this place.");
    }

    const quote = calculateBookingQuote(booking, args.bookingInput);
    const inputSummary = summarizeBookingInput(
      booking,
      args.bookingInput as BookingInput
    );

    // Model A (instant) confirms immediately; Model B (request) waits for the
    // merchant to accept. Also mirror an off-platform lead so the merchant's
    // existing inbox still sees the job (preserves the lead/quote flow).
    const status = model === "instant" ? "confirmed" : "requested";
    const now = Date.now();
    const contactId = await upsertContact(ctx, {
      name: args.customerName,
      customerContact: args.customerContact,
      contactChannel: args.contactChannel,
    });

    const leadId = await ctx.db.insert("leads", {
      placeId: args.placeId,
      itemId: args.itemId,
      contactId,
      customerName: args.customerName,
      customerContact: args.customerContact,
      contactChannel: args.contactChannel,
      problem: `Booking (${model}) — ${item.title}. ${inputSummary}. ${args.scheduledDate} ${args.arrivalWindowLabel}.`,
      preferredTime: `${args.scheduledDate} ${args.arrivalWindowLabel}`,
      status: model === "instant" ? "booked" : "new",
      answers: {
        service: item.title,
        preferredDate: args.scheduledDate,
      },
      attribution: args.attribution,
      source: args.attribution?.source,
      campaign: args.attribution?.campaign,
      createdAt: now,
    });

    const bookingId = await ctx.db.insert("bookings", {
      placeId: args.placeId,
      itemId: args.itemId,
      leadId,
      contactId,
      customerName: args.customerName,
      customerContact: args.customerContact,
      contactChannel: args.contactChannel,
      addressNotes: args.addressNotes,
      scheduledDate: args.scheduledDate,
      arrivalWindowStart: args.arrivalWindowStart,
      arrivalWindowEnd: args.arrivalWindowEnd,
      arrivalWindowLabel: args.arrivalWindowLabel,
      durationMinutes: quote.durationMinutes,
      priceTotal: quote.total,
      currency: quote.currency,
      bookingModel: model,
      status,
      recurrence: args.recurrence,
      inputSummary,
      attribution: args.attribution,
      rescheduleToken: makeToken("reschedule"),
      reminder24hAt: new Date(`${args.scheduledDate}T09:00:00+07:00`).getTime() - 24 * 60 * 60 * 1000,
      reminderFinalAt: new Date(`${args.scheduledDate}T${args.arrivalWindowStart}:00+07:00`).getTime() - 60 * 60 * 1000,
      reminderStatus: "scheduled",
      createdAt: now,
    });

    const contact = await ctx.db.get(contactId);
    if (contact) {
      await ctx.db.patch(contactId, {
        bookingCount: contact.bookingCount + 1,
        lastBookingAt: now,
      });
    }

    return { bookingId, leadId, status, bookingModel: model };
  },
});

// Cap on rows read per table. Metrics stay correct at demo/small scale, and
// the query no longer does an unbounded full-table collect that would grow
// dangerous as records accumulate. Pass `placeId` for true per-merchant
// scoping in production.
const DASHBOARD_SCAN_LIMIT = 1000;
const DASHBOARD_LIST_LIMIT = 50;

export const getOpsDashboard = query({
  args: {
    // Optional place scoping. Current single-merchant/demo callers omit it and
    // get a bounded global view; production can pass a placeId to read only
    // that merchant's rows via the by_place index.
    placeId: v.optional(v.id("places")),
  },
  handler: async (ctx, args) => {
    const { placeId } = args;
    // Each table is read via its by_place index when a placeId is supplied
    // (true per-merchant scoping), otherwise a bounded global scan. Queries are
    // written per-table so return types stay precise. All reads are capped by
    // DASHBOARD_SCAN_LIMIT so this never does an unbounded full-table collect.
    const [places, items, leads, bookings, quotes, jobs, payments, reviews, reminders, cases] =
      await Promise.all([
        placeId
          ? ctx.db.get(placeId).then((place) => (place ? [place] : []))
          : ctx.db.query("places").take(DASHBOARD_SCAN_LIMIT),
        placeId
          ? ctx.db.query("items").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("items").take(DASHBOARD_SCAN_LIMIT),
        placeId
          ? ctx.db.query("leads").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("leads").take(DASHBOARD_SCAN_LIMIT),
        placeId
          ? ctx.db.query("bookings").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("bookings").take(DASHBOARD_SCAN_LIMIT),
        placeId
          ? ctx.db.query("quotes").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("quotes").take(DASHBOARD_SCAN_LIMIT),
        placeId
          ? ctx.db.query("jobs").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("jobs").take(DASHBOARD_SCAN_LIMIT),
        placeId
          ? ctx.db.query("payments").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("payments").take(DASHBOARD_SCAN_LIMIT),
        placeId
          ? ctx.db.query("reviews").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("reviews").take(DASHBOARD_SCAN_LIMIT),
        placeId
          ? ctx.db.query("retentionReminders").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("retentionReminders").take(DASHBOARD_SCAN_LIMIT),
        placeId
          ? ctx.db.query("customerServiceCases").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("customerServiceCases").take(DASHBOARD_SCAN_LIMIT),
      ]);

    const revenue = payments
      .filter((payment) => payment.status === "paid")
      .reduce((sum, payment) => sum + payment.amount, 0);
    const completed = bookings.filter((booking) => booking.status === "completed");
    const paid = payments.filter((payment) => payment.status === "paid");
    const paidBookingIds = new Set(paid.map((payment) => payment.bookingId));
    const now = Date.now();
    const itemById = new Map(items.map((item) => [item._id, item]));
    const enrichedLeads = leads.map((lead) => {
      const item = lead.itemId ? itemById.get(lead.itemId) : undefined;
      return {
        ...lead,
        itemTitle: item?.title,
        itemCategory: item?.category,
      };
    });
    const enrichedBookings = bookings.map((booking) => {
      const item = itemById.get(booking.itemId);
      return {
        ...booking,
        itemTitle: item?.title,
        itemCategory: item?.category,
        source: booking.attribution?.source,
        campaign: booking.attribution?.campaign,
      };
    });

    return {
      places,
      leads: enrichedLeads.sort((a, b) => b.createdAt - a.createdAt).slice(0, DASHBOARD_LIST_LIMIT),
      bookings: enrichedBookings.sort((a, b) => b.createdAt - a.createdAt).slice(0, DASHBOARD_LIST_LIMIT),
      quotes: quotes.sort((a, b) => b.createdAt - a.createdAt).slice(0, DASHBOARD_LIST_LIMIT),
      jobs: jobs.sort((a, b) => b.assignedAt - a.assignedAt).slice(0, DASHBOARD_LIST_LIMIT),
      payments: payments.sort((a, b) => b.createdAt - a.createdAt).slice(0, DASHBOARD_LIST_LIMIT),
      reviews: reviews.sort((a, b) => b.createdAt - a.createdAt).slice(0, DASHBOARD_LIST_LIMIT),
      reminders: reminders.sort((a, b) => a.dueAt - b.dueAt).slice(0, DASHBOARD_LIST_LIMIT),
      cases: cases.sort((a, b) => b.createdAt - a.createdAt).slice(0, DASHBOARD_LIST_LIMIT),
      metrics: {
        leads: leads.length,
        quotes: quotes.length,
        booked: bookings.filter((booking) => booking.status !== "cancelled").length,
        assigned: jobs.length,
        completed: completed.length,
        paid: paid.length,
        reviews: reviews.length,
        repeatCustomers: reminders.filter((reminder) => reminder.status === "converted").length,
        openLeads: leads.filter((lead) =>
          ["new", "qualified"].includes(lead.status)
        ).length,
        pendingQuotes: quotes.filter((quote) =>
          ["sent", "viewed"].includes(quote.status)
        ).length,
        requestedBookings: bookings.filter(
          (booking) => booking.status === "requested"
        ).length,
        assignedJobs: jobs.filter((job) =>
          ["assigned", "accepted", "on_the_way", "arrived", "working"].includes(
            job.status
          )
        ).length,
        unpaidCompleted: completed.filter(
          (booking) => !paidBookingIds.has(booking._id)
        ).length,
        openCases: cases.filter((item) => item.status === "open").length,
        dueReminders: reminders.filter(
          (reminder) => reminder.status === "scheduled" && reminder.dueAt <= now
        ).length,
        revenue,
        avgJobValue: paid.length > 0 ? Math.round(revenue / paid.length) : 0,
        quoteAcceptanceRate:
          quotes.length > 0
            ? Math.round(
                (quotes.filter((quote) =>
                  ["accepted", "converted"].includes(quote.status)
                ).length /
                  quotes.length) *
                  100
              )
            : 0,
        completionRate:
          bookings.length > 0 ? Math.round((completed.length / bookings.length) * 100) : 0,
      },
    };
  },
});

export const updateLeadStatus = mutation({
  args: {
    leadId: v.id("leads"),
    status: v.union(
      v.literal("new"),
      v.literal("qualified"),
      v.literal("quoted"),
      v.literal("booked"),
      v.literal("completed"),
      v.literal("review_requested"),
      v.literal("lost")
    ),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.leadId, { status: args.status });
    return args.leadId;
  },
});

export const createQuote = mutation({
  args: {
    placeId: v.id("places"),
    leadId: v.optional(v.id("leads")),
    contactId: v.optional(v.id("contacts")),
    itemId: v.optional(v.id("items")),
    title: v.string(),
    lineItems: v.array(
      v.object({
        label: v.string(),
        qty: v.number(),
        unitPrice: v.number(),
      })
    ),
    discount: v.optional(v.number()),
    // Optional validity + follow-up windows (in days) from the quote builder.
    // Defaults preserve the previous 7-day validity / 1-day follow-up behavior.
    validDays: v.optional(v.number()),
    followUpDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const lineItems = args.lineItems
      .filter((line) => line.label.trim().length > 0)
      .map((line) => ({
        ...line,
        label: line.label.trim(),
        qty: Math.max(0, line.qty),
        unitPrice: Math.max(0, line.unitPrice),
        total: Math.max(0, line.qty) * Math.max(0, line.unitPrice),
      }));
    if (lineItems.length === 0) {
      throw new Error("A quote needs at least one line item.");
    }
    const subtotal = lineItems.reduce((sum, line) => sum + line.total, 0);
    const total = Math.max(0, subtotal - (args.discount ?? 0));
    const validDays = args.validDays && args.validDays > 0 ? args.validDays : 7;
    const followUpDays =
      args.followUpDays && args.followUpDays > 0 ? args.followUpDays : 1;
    const quoteId = await ctx.db.insert("quotes", {
      placeId: args.placeId,
      leadId: args.leadId,
      contactId: args.contactId,
      itemId: args.itemId,
      title: args.title,
      lineItems,
      discount: args.discount,
      subtotal,
      total,
      currency: "THB",
      status: "sent",
      validUntil: now + validDays * day,
      followUpAt: now + followUpDays * day,
      createdAt: now,
      updatedAt: now,
    });

    if (args.leadId) {
      await ctx.db.patch(args.leadId, { status: "quoted" });
    }
    return quoteId;
  },
});

export const updateQuoteStatus = mutation({
  args: {
    quoteId: v.id("quotes"),
    status: v.union(
      v.literal("draft"),
      v.literal("sent"),
      v.literal("viewed"),
      v.literal("accepted"),
      v.literal("declined"),
      v.literal("expired"),
      v.literal("converted")
    ),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.quoteId, {
      status: args.status,
      updatedAt: Date.now(),
    });
    return args.quoteId;
  },
});

export const acceptBookingRequest = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    await ctx.db.patch(args.bookingId, { status: "confirmed" });
    if (booking.leadId) {
      await ctx.db.patch(booking.leadId, { status: "booked" });
    }
    if (booking.quoteId) {
      await ctx.db.patch(booking.quoteId, {
        status: "converted",
        updatedAt: Date.now(),
      });
    }
    return args.bookingId;
  },
});

export const assignJob = mutation({
  args: {
    bookingId: v.id("bookings"),
    technicianName: v.string(),
  },
  handler: async (ctx, args) => {
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    const existingJob = await ctx.db
      .query("jobs")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .first();
    if (existingJob) return existingJob._id;

    const samePlaceJobs = await ctx.db
      .query("jobs")
      .withIndex("by_place", (q) => q.eq("placeId", booking.placeId))
      .collect();

    let hasConflict = false;
    for (const job of samePlaceJobs) {
      if (!isActiveTechnicianJob(job, booking, args.technicianName)) continue;
      const jobBooking = await ctx.db.get(job.bookingId);
      if (jobBooking && bookingsOverlap(booking, jobBooking)) {
        hasConflict = true;
        break;
      }
    }

    if (hasConflict) {
      throw new Error("Technician already has a job in this arrival window.");
    }

    const item = await ctx.db.get(booking.itemId);
    const jobId = await ctx.db.insert("jobs", {
      placeId: booking.placeId,
      bookingId: args.bookingId,
      quoteId: booking.quoteId,
      technicianName: args.technicianName,
      status: "assigned",
      checklist:
        item?.booking?.checklist ??
        ["Confirm scope", "Take before photos", "Complete work", "Take after photos"],
      beforePhotos: [],
      afterPhotos: [],
      assignedAt: Date.now(),
    });

    await ctx.db.patch(args.bookingId, { status: "assigned" });
    return jobId;
  },
});

function isActiveTechnicianJob(
  job: Doc<"jobs">,
  booking: Doc<"bookings">,
  technicianName: string
) {
  return (
    job.technicianName === technicianName &&
    job.status !== "completed" &&
    job.status !== "cancelled" &&
    job.bookingId !== booking._id
  );
}

function bookingsOverlap(first: Doc<"bookings">, second: Doc<"bookings">) {
  if (first.scheduledDate !== second.scheduledDate) return false;

  const firstStart = timeToMinutes(first.arrivalWindowStart);
  const firstEnd = timeToMinutes(first.arrivalWindowEnd);
  const secondStart = timeToMinutes(second.arrivalWindowStart);
  const secondEnd = timeToMinutes(second.arrivalWindowEnd);

  return firstStart < secondEnd && secondStart < firstEnd;
}

function timeToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

const JOB_STATUS_ORDER = [
  "assigned",
  "accepted",
  "on_the_way",
  "arrived",
  "working",
  "completed",
] as const;

type JobStatus = Doc<"jobs">["status"];

// Enforce a forward-only job lifecycle. Allows staying on the same status
// (repeated photo uploads while "working"), forward progress, and cancelling
// any not-yet-completed job. Rejects backward jumps and reviving a finished job.
function assertJobTransition(current: JobStatus, next: JobStatus) {
  if (current === next) return;
  if (next === "cancelled") {
    if (current === "completed") {
      throw new Error("A completed job cannot be cancelled.");
    }
    return;
  }
  if (current === "completed" || current === "cancelled") {
    throw new Error(`Job is already ${current} and cannot change status.`);
  }
  const currentIndex = JOB_STATUS_ORDER.indexOf(current as never);
  const nextIndex = JOB_STATUS_ORDER.indexOf(next as never);
  if (nextIndex === -1) {
    throw new Error(`Unknown job status: ${next}.`);
  }
  if (nextIndex < currentIndex) {
    throw new Error(`Cannot move job from ${current} back to ${next}.`);
  }
}

export const updateJobStatus = mutation({
  args: {
    jobId: v.id("jobs"),
    status: v.union(
      v.literal("assigned"),
      v.literal("accepted"),
      v.literal("on_the_way"),
      v.literal("arrived"),
      v.literal("working"),
      v.literal("completed"),
      v.literal("cancelled")
    ),
    beforePhotoUrl: v.optional(v.string()),
    afterPhotoUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job) throw new Error("Job not found.");
    // Workflow guard: jobs move forward through the status order (or cancel).
    // Same-status updates are allowed so photo uploads during "working" work.
    assertJobTransition(job.status, args.status);
    const patch: Partial<Doc<"jobs">> = { status: args.status };
    const beforePhotos = args.beforePhotoUrl
      ? [...job.beforePhotos, args.beforePhotoUrl]
      : job.beforePhotos;
    const afterPhotos = args.afterPhotoUrl
      ? [...job.afterPhotos, args.afterPhotoUrl]
      : job.afterPhotos;

    if (args.beforePhotoUrl) {
      patch.beforePhotos = beforePhotos;
    }
    if (args.afterPhotoUrl) {
      patch.afterPhotos = afterPhotos;
    }
    if (args.status === "arrived" && !job.checkInAt) {
      patch.checkInAt = Date.now();
    }
    if (args.status === "completed") {
      if (beforePhotos.length === 0 || afterPhotos.length === 0) {
        throw new Error("Before and after photos are required before completion.");
      }
      patch.completedAt = Date.now();
      patch.customerSignoff = true;
      await ctx.db.patch(job.bookingId, { status: "completed" });
    }
    await ctx.db.patch(args.jobId, patch);
    return args.jobId;
  },
});

export const collectPayment = mutation({
  args: {
    bookingId: v.id("bookings"),
    jobId: v.optional(v.id("jobs")),
    method: v.union(
      v.literal("promptpay"),
      v.literal("cash"),
      v.literal("transfer"),
      v.literal("card")
    ),
    amount: v.optional(v.number()),
    taxInvoiceRequested: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    // Workflow guard: payment cannot be collected before the job is completed.
    if (booking.status !== "completed") {
      throw new Error("Cannot collect payment before the job is completed.");
    }
    const now = Date.now();
    const existingPaidPayment = await ctx.db
      .query("payments")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .filter((q) => q.eq(q.field("status"), "paid"))
      .first();

    if (existingPaidPayment) {
      await ensurePostPaymentRecords(ctx, booking, args.jobId, now);
      return existingPaidPayment._id;
    }

    const paymentId = await ctx.db.insert("payments", {
      placeId: booking.placeId,
      bookingId: args.bookingId,
      jobId: args.jobId,
      contactId: booking.contactId,
      method: args.method,
      amount: args.amount ?? booking.priceTotal,
      currency: booking.currency,
      status: "paid",
      receiptNo: `RCPT-${now}`,
      taxInvoiceRequested: args.taxInvoiceRequested,
      paidAt: now,
      createdAt: now,
    });

    await ensurePostPaymentRecords(ctx, booking, args.jobId, now);

    return paymentId;
  },
});

async function ensurePostPaymentRecords(
  ctx: MutationCtx,
  booking: Doc<"bookings">,
  jobId: Doc<"jobs">["_id"] | undefined,
  now: number
) {
  const existingReview = await ctx.db
    .query("reviews")
    .withIndex("by_booking", (q) => q.eq("bookingId", booking._id))
    .first();

  if (!existingReview) {
    await ctx.db.insert("reviews", {
      placeId: booking.placeId,
      bookingId: booking._id,
      jobId,
      contactId: booking.contactId,
      channel: "internal",
      token: makeToken("review"),
      status: "requested",
      createdAt: now,
    });
  }

  const existingRetention = await ctx.db
    .query("retentionReminders")
    .withIndex("by_booking", (q) => q.eq("bookingId", booking._id))
    .first();
  if (existingRetention) return;

  const item = await ctx.db.get(booking.itemId);
  const interval =
    item?.booking?.serviceIntervalMonths ??
    (booking.recurrence === "weekly"
      ? 1
      : booking.recurrence === "biweekly"
        ? 1
        : booking.recurrence === "monthly"
          ? 1
          : item?.category.toLowerCase().includes("air")
            ? 6
            : 12);

  await ctx.db.insert("retentionReminders", {
    placeId: booking.placeId,
    contactId: booking.contactId,
    bookingId: booking._id,
    itemId: booking.itemId,
    serviceLabel: item?.title ?? booking.inputSummary,
    dueAt: addMonths(now, interval),
    channel: booking.contactChannel,
    status: "scheduled",
    bookAgainToken: makeToken("again"),
    createdAt: now,
  });
}

export const getReviewByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const review = await ctx.db
      .query("reviews")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!review) return null;
    const place = await ctx.db.get(review.placeId);
    return { review, place };
  },
});

export const submitInternalReview = mutation({
  args: {
    token: v.string(),
    rating: v.number(),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const review = await ctx.db
      .query("reviews")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!review) throw new Error("Review not found.");
    if (args.rating < 1 || args.rating > 5) {
      throw new Error("Rating must be between 1 and 5.");
    }
    await ctx.db.patch(review._id, {
      rating: args.rating,
      comment: args.comment,
      status: "submitted",
      submittedAt: Date.now(),
    });
    if (args.rating <= 3) {
      const existingCase = await ctx.db
        .query("customerServiceCases")
        .withIndex("by_status", (q) => q.eq("status", "open"))
        .filter((q) => q.eq(q.field("reviewId"), review._id))
        .first();
      if (!existingCase) {
        await ctx.db.insert("customerServiceCases", {
          placeId: review.placeId,
          contactId: review.contactId,
          bookingId: review.bookingId,
          reviewId: review._id,
          type: "bad_review",
          priority: "high",
          status: "open",
          summary: `Low review score: ${args.rating}/5`,
          createdAt: Date.now(),
        });
      }
    }
    return review._id;
  },
});

export const updateRetentionReminderStatus = mutation({
  args: {
    reminderId: v.id("retentionReminders"),
    status: v.union(
      v.literal("scheduled"),
      v.literal("sent"),
      v.literal("converted"),
      v.literal("dismissed")
    ),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.reminderId, { status: args.status });
    return args.reminderId;
  },
});

export const resolveCustomerServiceCase = mutation({
  args: { caseId: v.id("customerServiceCases") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.caseId, {
      status: "resolved",
      resolvedAt: Date.now(),
    });
    return args.caseId;
  },
});

export const getBookAgainByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const reminder = await ctx.db
      .query("retentionReminders")
      .withIndex("by_token", (q) => q.eq("bookAgainToken", args.token))
      .first();
    if (!reminder) return null;

    const [place, item, booking] = await Promise.all([
      ctx.db.get(reminder.placeId),
      reminder.itemId ? ctx.db.get(reminder.itemId) : null,
      reminder.bookingId ? ctx.db.get(reminder.bookingId) : null,
    ]);

    return { reminder, place, item, booking };
  },
});

export const getJobDetail = query({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job) return null;
    const booking = await ctx.db.get(job.bookingId);
    const place = booking ? await ctx.db.get(booking.placeId) : null;
    const item = booking ? await ctx.db.get(booking.itemId) : null;
    return { job, booking, place, item };
  },
});
