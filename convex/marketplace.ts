import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import {
  calculateBookingQuote,
  summarizeBookingInput,
  type BookingInput,
} from "../src/lib/booking";
import { nextDeliverableTime } from "./quietHours";
import { requireUnauthenticatedOpsEnabled } from "./demoOps";
import {
  findTreatmentCarePlanForBooking,
  markBookAgainConverted,
} from "./assetCarePlans";
import { resolveCustomerCarePassportSettings } from "./customerCarePassport";
import {
  hasOpenRecoveryCaseForBooking,
  openRecoveryCase,
} from "./serviceRecovery";
import { recordJobAssetCloseouts } from "./passportCloseout";
import {
  assetCloseoutArg,
  type AssetCloseoutInput,
} from "./passportCloseoutArgs";
import { optionalHttpUrl } from "../src/lib/public-url";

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

export async function upsertContact(
  ctx: MutationCtx,
  args: {
    placeId: Id<"places">;
    name?: string;
    customerContact?: string;
    contactChannel?: string;
  }
) {
  const now = Date.now();
  const contactText = args.customerContact?.trim();
  const normalizedEmail = contactText?.includes("@")
    ? normalizeContactEmail(contactText)
    : undefined;
  const normalizedPhone =
    contactText && !contactText.includes("@")
      ? normalizeContactPhone(contactText)
      : undefined;
  const normalizedLine =
    args.contactChannel === "line" && contactText
      ? normalizeContactLine(contactText)
      : undefined;

  const candidates = new Map<string, Doc<"contacts">>();
  const addCandidates = (rows: Doc<"contacts">[]) => {
    for (const row of rows) candidates.set(row._id, row);
  };
  if (normalizedEmail) {
    addCandidates(
      await ctx.db
        .query("contacts")
        .withIndex("by_normalized_email", (q) =>
          q.eq("normalizedEmail", normalizedEmail)
        )
        .collect()
    );
  }
  if (normalizedPhone) {
    addCandidates(
      await ctx.db
        .query("contacts")
        .withIndex("by_normalized_phone", (q) =>
          q.eq("normalizedPhone", normalizedPhone)
        )
        .collect()
    );
  }
  if (normalizedLine) {
    addCandidates(
      await ctx.db
        .query("contacts")
        .withIndex("by_normalized_line", (q) =>
          q.eq("normalizedLine", normalizedLine)
        )
        .collect()
    );
  }
  // Legacy rows may not have normalized keys yet. Exact raw lookups keep them
  // reusable, but only after the merchant relationship check below.
  if (contactText) {
    if (normalizedEmail) {
      const row = await ctx.db
        .query("contacts")
        .withIndex("by_email", (q) => q.eq("email", contactText))
        .first();
      if (row) candidates.set(row._id, row);
    } else {
      const row = await ctx.db
        .query("contacts")
        .withIndex("by_phone", (q) => q.eq("phone", contactText))
        .first();
      if (row) candidates.set(row._id, row);
    }
  }

  let existing: Doc<"contacts"> | null = null;
  for (const candidate of candidates.values()) {
    if (await contactBelongsToPlace(ctx, candidate._id, args.placeId)) {
      existing = candidate;
      break;
    }
  }

  const patch = {
    ...(args.name ? { name: args.name } : {}),
    ...(contactText && /@/.test(contactText) ? { email: contactText } : {}),
    ...(contactText && !/@/.test(contactText) ? { phone: contactText } : {}),
    ...(args.contactChannel === "line" && contactText
      ? { lineUserId: contactText }
      : {}),
    normalizedEmail,
    normalizedPhone,
    normalizedLine,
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

export function normalizeContactEmail(value: string) {
  const normalized = value.trim().toLowerCase();
  return normalized || undefined;
}

export function normalizeContactLine(value: string) {
  const normalized = value.trim();
  return normalized || undefined;
}

export function normalizeContactPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (!digits) return undefined;
  if (digits.startsWith("66")) return `+${digits}`;
  if (digits.startsWith("0")) return `+66${digits.slice(1)}`;
  return `+${digits}`;
}

async function contactBelongsToPlace(
  ctx: MutationCtx,
  contactId: Id<"contacts">,
  placeId: Id<"places">
) {
  const related = await Promise.all([
    ctx.db
      .query("leads")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", placeId).eq("contactId", contactId)
      )
      .first(),
    ctx.db
      .query("bookings")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", placeId).eq("contactId", contactId)
      )
      .first(),
    ctx.db
      .query("quotes")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", placeId).eq("contactId", contactId)
      )
      .first(),
    ctx.db
      .query("payments")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", placeId).eq("contactId", contactId)
      )
      .first(),
    ctx.db
      .query("reviews")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", placeId).eq("contactId", contactId)
      )
      .first(),
    ctx.db
      .query("retentionReminders")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", placeId).eq("contactId", contactId)
      )
      .first(),
    ctx.db
      .query("customerServiceCases")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", placeId).eq("contactId", contactId)
      )
      .first(),
    ctx.db
      .query("customerProperties")
      .withIndex("by_place_contact", (q) =>
        q.eq("placeId", placeId).eq("contactId", contactId)
      )
      .first(),
  ]);
  return related.some(Boolean);
}

type NotificationType = Doc<"notifications">["type"];
type NotificationChannel = Doc<"notifications">["channel"];

// Insert one durable queued notification row. Delivery is deferred to the
// Convex cron sweep (processDueNotifications), so this only records intent and
// never talks to a transport. Callers pass a scheduledAt in the future for
// reminders/follow-ups or `now` for immediate messages.
export async function queueNotification(
  ctx: MutationCtx,
  args: {
    placeId: Id<"places">;
    type: NotificationType;
    channel: NotificationChannel;
    message: string;
    scheduledAt: number;
    bookingId?: Id<"bookings">;
    quoteId?: Id<"quotes">;
    reminderId?: Id<"retentionReminders">;
    reviewId?: Id<"reviews">;
    carePlanId?: Id<"assetCarePlans">;
    contactId?: Id<"contacts">;
  }
) {
  const now = Date.now();
  return ctx.db.insert("notifications", {
    placeId: args.placeId,
    bookingId: args.bookingId,
    quoteId: args.quoteId,
    reminderId: args.reminderId,
    reviewId: args.reviewId,
    carePlanId: args.carePlanId,
    contactId: args.contactId,
    type: args.type,
    channel: args.channel,
    status: "queued",
    scheduledAt: args.scheduledAt,
    message: args.message,
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  });
}

// Queue the first customer acknowledgement. Confirmed bookings also queue
// slot-based reminders; requested bookings wait until the merchant accepts.
async function queueBookingLifecycleNotifications(
  ctx: MutationCtx,
  booking: Doc<"bookings">
) {
  const now = Date.now();
  const when = booking.scheduledDate
    ? `${booking.scheduledDate} ${booking.arrivalWindowLabel}`.trim()
    : "your requested time";

  await queueNotification(ctx, {
    placeId: booking.placeId,
    bookingId: booking._id,
    contactId: booking.contactId,
    type: "booking_confirmation",
    channel: booking.contactChannel,
    scheduledAt: now,
    message:
      booking.status === "requested"
        ? `Booking request received for ${booking.customerName} — ${when}. The merchant will confirm the schedule next.`
        : `Booking confirmed for ${booking.customerName} — ${when}.`,
  });

  if (booking.status !== "confirmed") return;

  if (typeof booking.reminder24hAt === "number") {
    await queueNotification(ctx, {
      placeId: booking.placeId,
      bookingId: booking._id,
      contactId: booking.contactId,
      type: "reminder_24h",
      channel: booking.contactChannel,
      scheduledAt: booking.reminder24hAt,
      message: `Reminder: your service is tomorrow — ${when}.`,
    });
  }

  if (typeof booking.reminderFinalAt === "number") {
    await queueNotification(ctx, {
      placeId: booking.placeId,
      bookingId: booking._id,
      contactId: booking.contactId,
      type: "reminder_final",
      channel: booking.contactChannel,
      scheduledAt: booking.reminderFinalAt,
      message: `Final reminder: your technician arrives soon — ${when}.`,
    });
  }
}

// Queue the first automated acknowledgement for a freshly created lead and
// stamp the lead's automation-response time. Honors messaging suppression
// (contact opt-out) and quiet hours. Returns the queued notification id, or
// null when suppressed. Shared by the public form and manual/phone intake so
// both funnels record the first automation response identically.
export async function queueLeadAcknowledgement(
  ctx: MutationCtx,
  lead: Doc<"leads">
): Promise<Id<"notifications"> | null> {
  const now = Date.now();
  if (lead.contactId) {
    const contact = await ctx.db.get(lead.contactId);
    if (contact?.optOut) return null;
  }
  const notificationId = await queueNotification(ctx, {
    placeId: lead.placeId,
    contactId: lead.contactId,
    type: "lead_acknowledgement",
    channel: lead.contactChannel,
    scheduledAt: nextDeliverableTime(now),
    message: `Thanks ${lead.customerName}! We received your request${
      lead.answers?.service ? ` for ${lead.answers.service}` : ""
    } and our team will reach out shortly.`,
  });
  // Queueing the acknowledgement IS the first automation response. Stamp it
  // once so response-time reporting can separate automated vs human touch.
  if (lead.firstAutomationResponseAt === undefined) {
    await ctx.db.patch(lead._id, { firstAutomationResponseAt: now });
  }
  return notificationId;
}

// Bounds for the public catalog reads below (listPlaces/getPlaceBySlug), which
// are unauthenticated and preloaded on the homepage / place page, so they must
// never perform an unbounded table scan.
//   - MAX_ACTIVE_PLACES: the homepage catalog shows at most this many active
//     merchants. Far beyond any realistic near-term merchant count for this
//     pilot; raise it (and add real pagination) before it becomes limiting.
//   - MAX_ACTIVE_ITEMS_PER_PLACE: each place's active item list is capped
//     separately (via the items.by_place_active index) so one merchant with an
//     unusually large catalog cannot blow up every visitor's payload.
const MAX_ACTIVE_PLACES = 100;
const MAX_ACTIVE_ITEMS_PER_PLACE = 50;

export const listPlaces = query({
  args: {},
  handler: async (ctx) => {
    const places = await ctx.db
      .query("places")
      .withIndex("by_active", (q) => q.eq("isActive", true))
      .take(MAX_ACTIVE_PLACES);

    return Promise.all(
      places.map(async (place) => {
        const items = await ctx.db
          .query("items")
          .withIndex("by_place_active", (q) =>
            q.eq("placeId", place._id).eq("isActive", true)
          )
          .take(MAX_ACTIVE_ITEMS_PER_PLACE);

        return { ...place, items };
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
      .withIndex("by_place_active", (q) =>
        q.eq("placeId", place._id).eq("isActive", true)
      )
      .take(MAX_ACTIVE_ITEMS_PER_PLACE);

    return { ...place, items };
  },
});

export const createMerchantPost = mutation({
  args: {
    placeName: v.string(),
    tagline: v.string(),
    placeDescription: v.string(),
    city: v.string(),
    area: v.string(),
    mapUrl: v.optional(v.string()),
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
    requireUnauthenticatedOpsEnabled();
    const mapUrl = optionalHttpUrl(args.mapUrl, "Map link");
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
      mapUrl,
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
      placeId: args.placeId,
      name: args.customerName,
      customerContact: args.customerContact,
      contactChannel: args.contactChannel,
    });

    const now = Date.now();
    const leadId = await ctx.db.insert("leads", {
      ...args,
      contactId,
      status: "new",
      stageChangedAt: now,
      source: args.attribution?.source,
      campaign: args.attribution?.campaign,
      createdAt: now,
    });

    // Queue the first automated acknowledgement (records first automation
    // response, respects opt-out + quiet hours).
    const lead = await ctx.db.get(leadId);
    if (lead) await queueLeadAcknowledgement(ctx, lead);

    return leadId;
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
    // Present when the customer arrived through a Book Again link; links the
    // new booking back to its care plan or generic reminder as `converted`.
    bookAgainToken: v.optional(v.string()),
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
      placeId: args.placeId,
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

    // Queue confirmation + reminder records so the customer message loop is
    // durable and testable even before a real transport exists.
    const bookingDoc = await ctx.db.get(bookingId);
    if (bookingDoc) {
      await queueBookingLifecycleNotifications(ctx, bookingDoc);
    }

    // Book Again linkage: the care plan (or generic reminder) that produced
    // this booking is marked converted; the booking itself stays an
    // independent commercial record.
    let bookAgainConversion: "care_plan" | "generic_reminder" | null = null;
    if (args.bookAgainToken) {
      bookAgainConversion = await markBookAgainConverted(ctx, {
        token: args.bookAgainToken,
        placeId: args.placeId,
        bookingId,
      });
    }

    return { bookingId, leadId, status, bookingModel: model, bookAgainConversion };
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
    requireUnauthenticatedOpsEnabled();
    const { placeId } = args;
    // Each table is read via its by_place index when a placeId is supplied
    // (true per-merchant scoping), otherwise a bounded global scan. Queries are
    // written per-table so return types stay precise. All reads are capped by
    // DASHBOARD_SCAN_LIMIT so this never does an unbounded full-table collect.
    const [places, items, leads, bookings, quotes, jobs, payments, reviews, reminders, cases, notifications] =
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
        placeId
          ? ctx.db.query("notifications").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(DASHBOARD_SCAN_LIMIT)
          : ctx.db.query("notifications").take(DASHBOARD_SCAN_LIMIT),
      ]);

    const revenue = payments
      .filter((payment) => payment.status === "paid")
      .reduce((sum, payment) => sum + payment.amount, 0);
    const completed = bookings.filter((booking) => booking.status === "completed");
    const paid = payments.filter((payment) => payment.status === "paid");
    const paidBookingIds = new Set(paid.map((payment) => payment.bookingId));
    const now = Date.now();
    // First-response SLA: leads still untouched after this long are "overdue".
    const RESPONSE_SLA_MS = 2 * 60 * 60 * 1000;
    const respondedLeads = leads.filter(
      (lead) => typeof lead.firstResponseAt === "number"
    );
    const avgResponseTimeSec =
      respondedLeads.length > 0
        ? Math.round(
            respondedLeads.reduce(
              (sum, lead) =>
                sum + Math.max(0, (lead.firstResponseAt as number) - lead.createdAt),
              0
            ) /
              respondedLeads.length /
              1000
          )
        : 0;
    const overdueLeads = leads.filter(
      (lead) =>
        lead.status === "new" &&
        lead.firstResponseAt === undefined &&
        now - lead.createdAt > RESPONSE_SLA_MS
    ).length;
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
      const item = booking.itemId ? itemById.get(booking.itemId) : undefined;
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
      notifications: notifications
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, DASHBOARD_LIST_LIMIT),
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
        queuedNotifications: notifications.filter(
          (notification) => notification.status === "queued"
        ).length,
        avgResponseTimeSec,
        overdueLeads,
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

// -----------------------------------------------------------------------------
// LEGACY unauthenticated admin mutations (Task 02/03/04 pre-auth).
//
// These predate the authorized layer and are still wired to the current demo
// admin/tech UI, which has NO auth provider configured yet. They are retained
// so the demo keeps working, but each now has an AUTHORIZED replacement that
// enforces workspace membership + capabilities + audit history. Migrating the
// UI to the authorized calls is blocked ONLY on wiring an identity provider
// (see docs/home-services/operations/hardening-and-launch-runbook.md):
//   updateLeadStatus        -> leadsCrm.transitionLeadStatus
//   classifyLeadPricePath   -> leadsCrm.classifyLeadPricePath
//   markLeadLost            -> leadsCrm.markLeadLost
//   assignJob               -> scheduling.assignTechnician (double-booking safe)
//   updateJobStatus         -> fieldService.transitionJob / completeJob (gated)
//   collectPayment          -> fieldService.recordManualPayment (+ issueInvoice)
//   createQuote             -> fieldService.createQuoteVersion (versioned)
// Do NOT add new callers of the functions below.
// -----------------------------------------------------------------------------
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
    requireUnauthenticatedOpsEnabled();
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new Error("Lead not found.");
    // Any status change other than staying "new" is a merchant response, so
    // stamp the first-response time once for response-time reporting.
    const patch: Partial<Doc<"leads">> = { status: args.status };
    if (args.status !== "new" && lead.firstResponseAt === undefined) {
      patch.firstResponseAt = Date.now();
    }
    await ctx.db.patch(args.leadId, patch);
    return args.leadId;
  },
});

// Operator classifies how a lead should be priced/handled. Recording this is a
// first merchant action, so it also stamps the response time.
export const classifyLeadPricePath = mutation({
  args: {
    leadId: v.id("leads"),
    pricePath: pricePathArg,
  },
  handler: async (ctx, args) => {
    requireUnauthenticatedOpsEnabled();
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new Error("Lead not found.");
    const patch: Partial<Doc<"leads">> = { pricePath: args.pricePath };
    if (lead.firstResponseAt === undefined) {
      patch.firstResponseAt = Date.now();
    }
    await ctx.db.patch(args.leadId, patch);
    return args.leadId;
  },
});

// Explicit lost action so a dead lead leaves the open funnel while staying
// visible for reporting. Also counts as a first response.
export const markLeadLost = mutation({
  args: {
    leadId: v.id("leads"),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    requireUnauthenticatedOpsEnabled();
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new Error("Lead not found.");
    const patch: Partial<Doc<"leads">> = { status: "lost" };
    if (args.reason && args.reason.trim().length > 0) {
      patch.lostReason = args.reason.trim();
    }
    if (lead.firstResponseAt === undefined) {
      patch.firstResponseAt = Date.now();
    }
    await ctx.db.patch(args.leadId, patch);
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
    requireUnauthenticatedOpsEnabled();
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
      token: makeToken("quote"),
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    if (args.leadId) {
      const lead = await ctx.db.get(args.leadId);
      await ctx.db.patch(args.leadId, {
        status: "quoted",
        // Sending a quote is a merchant response; stamp it once.
        ...(lead && lead.firstResponseAt === undefined
          ? { firstResponseAt: now }
          : {}),
      });
    }

    // Queue a follow-up nudge for when the quote goes stale. The cron sweep
    // sends it once followUpAt passes (unless the quote is already resolved).
    const lead = args.leadId ? await ctx.db.get(args.leadId) : null;
    await queueNotification(ctx, {
      placeId: args.placeId,
      quoteId,
      contactId: args.contactId ?? lead?.contactId,
      type: "quote_follow_up",
      channel: lead?.contactChannel ?? "form",
      scheduledAt: now + followUpDays * day,
      message: `Follow up on quote "${args.title}" (THB ${total}).`,
    });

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
    requireUnauthenticatedOpsEnabled();
    await ctx.db.patch(args.quoteId, {
      status: args.status,
      updatedAt: Date.now(),
    });
    return args.quoteId;
  },
});

export const getQuoteByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const quote = await ctx.db
      .query("quotes")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!quote) return null;

    const [place, item] = await Promise.all([
      ctx.db.get(quote.placeId),
      quote.itemId ? ctx.db.get(quote.itemId) : null,
    ]);

    // Surface any booking already created from this quote so a returning
    // customer sees the accepted state instead of a second accept prompt.
    const booking = await ctx.db
      .query("bookings")
      .withIndex("by_quote", (q) => q.eq("quoteId", quote._id))
      .first();

    const isExpired =
      quote.status !== "accepted" &&
      quote.status !== "converted" &&
      typeof quote.validUntil === "number" &&
      quote.validUntil < Date.now();

    return {
      quote,
      isExpired,
      place: place
        ? {
            name: place.name,
            slug: place.slug,
            area: place.area,
            city: place.city,
            phone: place.phone,
            lineUrl: place.lineUrl,
            warrantyLabel: place.warrantyLabel,
          }
        : null,
      item: item ? { title: item.title, category: item.category } : null,
      booking: booking
        ? {
            _id: booking._id,
            status: booking.status,
            scheduledDate: booking.scheduledDate,
            arrivalWindowLabel: booking.arrivalWindowLabel,
          }
        : null,
    };
  },
});

export const markQuoteViewed = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const quote = await ctx.db
      .query("quotes")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!quote) return null;
    // Only advance a freshly sent quote to "viewed"; never overwrite a
    // customer decision (accepted/declined) or an admin state.
    if (quote.status === "sent") {
      await ctx.db.patch(quote._id, {
        status: "viewed",
        viewedAt: quote.viewedAt ?? Date.now(),
        updatedAt: Date.now(),
      });
    }
    return quote._id;
  },
});

export const acceptQuoteByToken = mutation({
  args: {
    token: v.string(),
    // Optional approval evidence captured on the customer approval screen.
    approverName: v.optional(v.string()),
    approverContact: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const quote = await ctx.db
      .query("quotes")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!quote) throw new Error("Quote not found.");

    // A superseded quote must not be accepted — the customer has to approve the
    // current version instead. This enforces "renewed approval" after edits.
    if (quote.supersededByQuoteId) {
      throw new Error("A newer version of this quote was issued. Please review the latest version.");
    }

    // Record approval evidence tied to THIS exact version (never overwritten).
    const approvalEvidence = {
      decision: "accepted" as const,
      decidedAt: Date.now(),
      approverName: args.approverName?.trim(),
      approverContact: args.approverContact?.trim(),
      userAgent: args.userAgent,
      note: args.note?.trim(),
      version: quote.version ?? 1,
    };
    // Idempotent: if this quote already produced a booking, return it instead
    // of creating a duplicate. Preserves the existing booking path.
    const existingBooking = await ctx.db
      .query("bookings")
      .withIndex("by_quote", (q) => q.eq("quoteId", quote._id))
      .first();
    if (existingBooking) {
      if (quote.status === "sent" || quote.status === "viewed") {
        await ctx.db.patch(quote._id, {
          status: "accepted",
          respondedAt: quote.respondedAt ?? Date.now(),
          approval: quote.approval ?? approvalEvidence,
          updatedAt: Date.now(),
        });
      }
      return { bookingId: existingBooking._id, status: "accepted" as const };
    }

    if (quote.status === "declined") {
      throw new Error("This quote was already declined.");
    }
    const now = Date.now();
    if (
      typeof quote.validUntil === "number" &&
      quote.validUntil < now &&
      quote.status !== "accepted" &&
      quote.status !== "converted"
    ) {
      if (quote.status !== "expired") {
        await ctx.db.patch(quote._id, { status: "expired", updatedAt: now });
      }
      throw new Error("This quote has expired. Please ask for a new one.");
    }

    // Resolve lead / contact so the booking preserves attribution and contact.
    const lead = quote.leadId ? await ctx.db.get(quote.leadId) : null;
    const contactId = quote.contactId ?? lead?.contactId;
    const contact = contactId ? await ctx.db.get(contactId) : null;
    const item = quote.itemId ? await ctx.db.get(quote.itemId) : null;

    const customerName =
      lead?.customerName ?? contact?.name ?? "Quote customer";
    const customerContact =
      lead?.customerContact ??
      contact?.phone ??
      contact?.email ??
      contact?.lineUserId ??
      "";
    const contactChannelValue =
      lead?.contactChannel ?? contact?.primaryChannel ?? "form";
    const attribution = lead?.attribution;

    const bookingId = await ctx.db.insert("bookings", {
      placeId: quote.placeId,
      itemId: quote.itemId ?? undefined,
      leadId: quote.leadId,
      contactId: contactId ?? undefined,
      quoteId: quote._id,
      customerName,
      customerContact,
      contactChannel: contactChannelValue,
      scheduledDate: "",
      arrivalWindowStart: "",
      arrivalWindowEnd: "",
      arrivalWindowLabel: "To be scheduled",
      durationMinutes: item?.booking?.durationMinutes ?? 60,
      priceTotal: quote.total,
      currency: quote.currency,
      // Quote-accepted work still needs the merchant to confirm a slot, so it
      // enters the request path.
      bookingModel: "request",
      status: "requested",
      recurrence: "one_off",
      inputSummary: `Accepted quote: ${quote.title} (${quote.currency} ${quote.total})`,
      attribution,
      rescheduleToken: makeToken("reschedule"),
      reminderStatus: "scheduled",
      createdAt: now,
    });

    const bookingDoc = await ctx.db.get(bookingId);
    if (bookingDoc) {
      await queueBookingLifecycleNotifications(ctx, bookingDoc);
    }

    await ctx.db.patch(quote._id, {
      status: "accepted",
      respondedAt: now,
      approval: quote.approval ?? approvalEvidence,
      updatedAt: now,
    });

    // Keep the lead in the funnel and reflect that it moved into the booking
    // path without dropping contact/attribution.
    if (quote.leadId) {
      await ctx.db.patch(quote.leadId, { status: "booked" });
    }

    if (contactId && contact) {
      await ctx.db.patch(contactId, {
        bookingCount: contact.bookingCount + 1,
        lastBookingAt: now,
      });
    }

    return { bookingId, status: "accepted" as const };
  },
});

export const declineQuoteByToken = mutation({
  args: {
    token: v.string(),
    approverName: v.optional(v.string()),
    approverContact: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const quote = await ctx.db
      .query("quotes")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!quote) throw new Error("Quote not found.");
    if (quote.supersededByQuoteId) {
      throw new Error("A newer version of this quote was issued. Please review the latest version.");
    }
    if (quote.status === "accepted" || quote.status === "converted") {
      throw new Error("This quote was already accepted.");
    }
    // Update quote status but leave the lead untouched so it stays visible to
    // admin for a follow-up or re-quote.
    await ctx.db.patch(quote._id, {
      status: "declined",
      respondedAt: Date.now(),
      approval:
        quote.approval ?? {
          decision: "declined" as const,
          decidedAt: Date.now(),
          approverName: args.approverName?.trim(),
          approverContact: args.approverContact?.trim(),
          userAgent: args.userAgent,
          note: args.note?.trim(),
          version: quote.version ?? 1,
        },
      updatedAt: Date.now(),
    });
    return { status: "declined" as const };
  },
});

export const acceptBookingRequest = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    requireUnauthenticatedOpsEnabled();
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
    if (booking.status !== "confirmed") {
      await queueBookingLifecycleNotifications(ctx, {
        ...booking,
        status: "confirmed",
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
    requireUnauthenticatedOpsEnabled();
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

    const item = booking.itemId ? await ctx.db.get(booking.itemId) : null;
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
    // Passport closeout (Phase 2): recorded atomically with the completion.
    assetCloseouts: v.optional(v.array(assetCloseoutArg)),
    completionSummary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    requireUnauthenticatedOpsEnabled();
    const job = await ctx.db.get(args.jobId);
    if (!job) throw new Error("Job not found.");
    // A retried completion is a no-op: completedAt and the recorded asset
    // history must never be rewritten by a second click or a replayed call.
    if (args.status === "completed" && job.status === "completed") {
      return args.jobId;
    }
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
      // Passport evidence gate: closeouts require the completion summary the
      // asset event will preserve as work-performed evidence.
      if (
        args.assetCloseouts &&
        args.assetCloseouts.length > 0 &&
        !(args.completionSummary?.trim() || job.completionSummary)
      ) {
        throw new Error(
          "A completion summary is required when recording serviced assets."
        );
      }
      patch.completedAt = Date.now();
      patch.customerSignoff = true;
      if (args.completionSummary?.trim()) {
        patch.completionSummary = args.completionSummary.trim();
      }
      // The demo console displays the checklist as fully done once completed;
      // persist that so downstream consumers see consistent evidence.
      patch.checklistDone = job.checklist.map((_, index) => index);
      await ctx.db.patch(job.bookingId, { status: "completed" });
    }
    await ctx.db.patch(args.jobId, patch);

    // Passport closeout (Phase 2): only on the transition into completed, in
    // the same transaction as the completion so a retry (already completed →
    // transition rejected) can never duplicate asset history.
    if (
      args.status === "completed" &&
      job.status !== "completed" &&
      args.assetCloseouts &&
      args.assetCloseouts.length > 0
    ) {
      const booking = await ctx.db.get(job.bookingId);
      const place = booking ? await ctx.db.get(booking.placeId) : null;
      const completedJob = await ctx.db.get(args.jobId);
      if (booking && place && completedJob) {
        await recordJobAssetCloseouts(ctx, {
          place,
          booking,
          job: completedJob,
          closeouts: args.assetCloseouts as AssetCloseoutInput[],
          actor: { technicianId: job.technicianId },
        });
      }
    }

    // Queue the en-route notice once, only on the transition into on_the_way
    // (same-status photo updates must not re-queue it).
    if (args.status === "on_the_way" && job.status !== "on_the_way") {
      const booking = await ctx.db.get(job.bookingId);
      if (booking) {
        const eta =
          typeof job.etaMinutes === "number"
            ? ` (about ${job.etaMinutes} min away)`
            : "";
        await queueNotification(ctx, {
          placeId: booking.placeId,
          bookingId: booking._id,
          contactId: booking.contactId,
          type: "en_route",
          channel: booking.contactChannel,
          scheduledAt: Date.now(),
          message: `Your technician ${
            job.technicianName ?? "team"
          } is on the way${eta}.`,
        });
      }
    }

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
    requireUnauthenticatedOpsEnabled();
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    // Workflow guard: payment cannot be collected before the job is completed.
    if (booking.status !== "completed") {
      throw new Error("Cannot collect payment before the job is completed.");
    }
    const now = Date.now();
    // Scoped to one booking via the index first; a booking accumulates at
    // most a handful of payment attempts, so filtering that tiny set by
    // status in memory does not warrant its own compound index.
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
    const reviewId = await ctx.db.insert("reviews", {
      placeId: booking.placeId,
      bookingId: booking._id,
      jobId,
      contactId: booking.contactId,
      channel: "internal",
      token: makeToken("review"),
      status: "requested",
      createdAt: now,
    });

    // Guarded by the !existingReview check above, so the review-request
    // message is queued at most once per booking.
    await queueNotification(ctx, {
      placeId: booking.placeId,
      bookingId: booking._id,
      reviewId,
      contactId: booking.contactId,
      type: "review_request",
      channel: booking.contactChannel,
      scheduledAt: now,
      message: `Thanks ${booking.customerName}! How did we do? Leave a quick review.`,
    });
  }

  const existingRetention = await ctx.db
    .query("retentionReminders")
    .withIndex("by_booking", (q) => q.eq("bookingId", booking._id))
    .first();
  if (existingRetention) return;

  // Reminder-path exclusivity (Passport Phase 3): if this booking's closeout
  // drafted a treatment care plan, the asset path owns the follow-up message
  // and no generic reminder is created for the same work.
  const treatmentPlan = await findTreatmentCarePlanForBooking(
    ctx,
    booking.placeId,
    booking._id
  );
  if (treatmentPlan) return;

  const item = booking.itemId ? await ctx.db.get(booking.itemId) : null;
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

  const dueAt = addMonths(now, interval);
  const serviceLabel = item?.title ?? booking.inputSummary;
  const reminderId = await ctx.db.insert("retentionReminders", {
    placeId: booking.placeId,
    contactId: booking.contactId,
    bookingId: booking._id,
    itemId: booking.itemId,
    serviceLabel,
    dueAt,
    channel: booking.contactChannel,
    status: "scheduled",
    bookAgainToken: makeToken("again"),
    createdAt: now,
  });

  // Book-again reminder is queued for when the service cycle comes due. Guarded
  // by the existingRetention check above so it is queued at most once.
  await queueNotification(ctx, {
    placeId: booking.placeId,
    bookingId: booking._id,
    reminderId,
    contactId: booking.contactId,
    type: "book_again",
    channel: booking.contactChannel,
    scheduledAt: dueAt,
    message: `Time for your next ${serviceLabel}? Book again in one tap.`,
  });
}

// Public-review invitation eligibility (Passport Phase 4): only after a 4–5
// star internal submission, with a configured destination, and never while a
// recovery case for the booking is open. Shared by the read and the
// click-tracking paths so neither can drift.
async function resolveReviewInvitation(
  ctx: QueryCtx | MutationCtx,
  review: Doc<"reviews">
): Promise<{ label: string; url: string } | null> {
  if (review.status !== "submitted" || (review.rating ?? 0) < 4) return null;
  if (
    review.bookingId &&
    (await hasOpenRecoveryCaseForBooking(ctx, review.bookingId))
  ) {
    return null;
  }
  const settings = await resolveCustomerCarePassportSettings(
    ctx,
    review.placeId
  );
  return settings.enabled && settings.reviewDestination
    ? settings.reviewDestination
    : null;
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
    const publicReviewInvitation = await resolveReviewInvitation(ctx, review);
    return { review, place, publicReviewInvitation };
  },
});

// Track that the customer tapped through to the public review destination.
// This records the click only — a posted public review is never inferred —
// and only for a review that is actually eligible for an invitation.
export const trackReviewDestinationClick = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const review = await ctx.db
      .query("reviews")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!review) return null;
    if (!(await resolveReviewInvitation(ctx, review))) return null;
    if (!review.destinationClickedAt) {
      await ctx.db.patch(review._id, { destinationClickedAt: Date.now() });
    }
    return review._id;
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
    if (args.rating >= 4) {
      // Record that an eligible public-review invitation was actually shown
      // (funnel truth for Phase 5); the posted review is never inferred.
      const updated = await ctx.db.get(review._id);
      if (updated && (await resolveReviewInvitation(ctx, updated))) {
        await ctx.db.patch(review._id, { destinationInvitedAt: Date.now() });
      }
    }
    if (args.rating <= 3) {
      // A review has at most a handful of cases ever opened against it, so
      // scoping by the reviewId index and checking status in memory stays
      // cheap while preserving "only skip when an OPEN case already exists".
      const casesForReview = await ctx.db
        .query("customerServiceCases")
        .withIndex("by_review", (q) => q.eq("reviewId", review._id))
        .collect();
      const existingCase = casesForReview.find((c) => c.status === "open");
      if (!existingCase) {
        // Shared opening path (Phase 4): owner + response deadline set
        // immediately, audited.
        await openRecoveryCase(ctx, {
          placeId: review.placeId,
          contactId: review.contactId,
          bookingId: review.bookingId,
          reviewId: review._id,
          type: "bad_review",
          priority: "high",
          summary: `Low review score: ${args.rating}/5`,
          actor: null,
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
    requireUnauthenticatedOpsEnabled();
    await ctx.db.patch(args.reminderId, { status: args.status });
    return args.reminderId;
  },
});

// NOTE: the old code-less resolveCustomerServiceCase demo mutation was
// removed in Phase 4 — a recovery case cannot become resolved without a
// resolution code. Use serviceRecovery.demoRecoveryCaseAction instead.

export const getBookAgainByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    // Asset care plan token (Passport Phase 3): the Book Again screen names
    // the exact asset, its location, and the property it lives at.
    const plan = await ctx.db
      .query("assetCarePlans")
      .withIndex("by_token", (q) => q.eq("bookAgainToken", args.token))
      .first();
    if (plan) {
      const [place, asset, property, event] = await Promise.all([
        ctx.db.get(plan.placeId),
        ctx.db.get(plan.assetId),
        ctx.db.get(plan.propertyId),
        plan.sourceServiceEventId ? ctx.db.get(plan.sourceServiceEventId) : null,
      ]);
      const booking = event?.bookingId ? await ctx.db.get(event.bookingId) : null;
      const item = booking?.itemId ? await ctx.db.get(booking.itemId) : null;
      return {
        kind: "care_plan" as const,
        reminder: {
          _id: plan._id,
          serviceLabel: plan.serviceLabel ?? item?.title ?? "Routine care",
          dueAt: plan.dueAt ?? Date.now(),
          status: plan.status,
        },
        carePlan: {
          id: plan._id,
          asset: asset
            ? { displayName: asset.displayName, location: asset.location, category: asset.category }
            : null,
          property: property
            ? { label: property.label, confirmedAddress: property.confirmedAddress }
            : null,
          lastService: event
            ? { serviceType: event.serviceType, occurredAt: event.occurredAt }
            : null,
        },
        place: place ? { name: place.name, slug: place.slug } : null,
        item,
        booking,
      };
    }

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

    return { kind: "generic" as const, reminder, carePlan: null, place, item, booking };
  },
});

export const getJobDetail = query({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    requireUnauthenticatedOpsEnabled();
    const job = await ctx.db.get(args.jobId);
    if (!job) return null;
    const booking = await ctx.db.get(job.bookingId);
    const place = booking ? await ctx.db.get(booking.placeId) : null;
    const item =
      booking && booking.itemId ? await ctx.db.get(booking.itemId) : null;
    return { job, booking, place, item };
  },
});

// Batch size for one sweep. Bounded so the mutation stays well under Convex
// limits even if a backlog builds up; the cron simply catches up next tick.
const NOTIFICATION_SWEEP_LIMIT = 50;

// Decide the outcome of a simulated delivery. Real transport (e.g. LINE) would
// replace this body; until then every send is a no-op that still records a
// realistic status. Messages tied to a cancelled/no-show booking or a quote
// that has already been resolved are skipped rather than "sent" so operators
// can see the queue reacting to state.
function simulateDelivery(
  notification: Doc<"notifications">,
  booking: Doc<"bookings"> | null,
  quote: Doc<"quotes"> | null
): { status: "sent" | "skipped"; detail: string } {
  if (booking && (booking.status === "cancelled" || booking.status === "no_show")) {
    return { status: "skipped", detail: `booking ${booking.status}` };
  }
  if (
    notification.type === "quote_follow_up" &&
    quote &&
    ["accepted", "declined", "converted", "expired"].includes(quote.status)
  ) {
    return { status: "skipped", detail: `quote ${quote.status}` };
  }
  return { status: "sent", detail: "simulated delivery (no transport configured)" };
}

// Cron entry point. Processes queued notifications whose scheduledAt has
// passed, marking each sent/skipped with a simulated (no-op) transport. Safe to
// run repeatedly: only "queued" rows are touched, and each is stamped
// processed so it is never picked up twice.
export const processDueNotifications = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const due = await ctx.db
      .query("notifications")
      .withIndex("by_due", (q) =>
        q.eq("status", "queued").lte("scheduledAt", now)
      )
      .take(NOTIFICATION_SWEEP_LIMIT);

    let sent = 0;
    let skipped = 0;
    for (const notification of due) {
      const booking = notification.bookingId
        ? await ctx.db.get(notification.bookingId)
        : null;
      const quote = notification.quoteId
        ? await ctx.db.get(notification.quoteId)
        : null;
      const result = simulateDelivery(notification, booking, quote);
      await ctx.db.patch(notification._id, {
        status: result.status,
        attempts: notification.attempts + 1,
        lastResult: result.detail,
        processedAt: now,
        updatedAt: now,
      });
      if (result.status === "sent") sent++;
      else skipped++;
    }

    return { processed: due.length, sent, skipped };
  },
});
