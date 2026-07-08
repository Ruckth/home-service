import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const bookingModel = v.union(
  v.literal("instant"),
  v.literal("request"),
  v.literal("quote"),
  v.literal("survey")
);

const pricePath = v.union(
  v.literal("fixed_price"),
  v.literal("estimate_range"),
  v.literal("site_assessment_required"),
  v.literal("emergency_callout")
);

const priceUnit = v.union(
  v.literal("flat"),
  v.literal("per_unit"),
  v.literal("per_room"),
  v.literal("per_sqft"),
  v.literal("per_hour")
);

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

const attribution = v.object({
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
});

const intakeAnswers = v.object({
  service: v.optional(v.string()),
  units: v.optional(v.number()),
  propertyType: v.optional(v.string()),
  area: v.optional(v.string()),
  preferredDate: v.optional(v.string()),
  urgency: v.optional(v.string()),
  photos: v.optional(v.array(v.string())),
});

// Optional booking metadata on an item. When present the item is bookable
// (Model A/B); when absent the item stays a lead/quote-only listing.
const bookingConfig = v.object({
  bookingModel,
  pricePath: v.optional(pricePath),
  priceUnit,
  basePrice: v.number(),
  currency: v.optional(v.string()),
  perBedroom: v.optional(v.number()),
  perBathroom: v.optional(v.number()),
  perSqft: v.optional(v.number()),
  hourlyRate: v.optional(v.number()),
  minUnits: v.optional(v.number()),
  durationMinutes: v.number(),
  durationPerUnit: v.optional(v.number()),
  unitTypes: v.optional(
    v.array(
      v.object({
        key: v.string(),
        label: v.string(),
        priceMultiplier: v.optional(v.number()),
        durationMinutes: v.optional(v.number()),
      })
    )
  ),
  addOns: v.optional(
    v.array(
      v.object({
        key: v.string(),
        label: v.string(),
        price: v.number(),
        durationMinutes: v.optional(v.number()),
      })
    )
  ),
  requiresSiteVisit: v.optional(v.boolean()),
  recurringEnabled: v.optional(v.boolean()),
  serviceIntervalMonths: v.optional(v.number()),
  warrantyLabel: v.optional(v.string()),
  checklist: v.optional(v.array(v.string())),
});

// Merchant availability used to generate selectable arrival windows.
const availabilityConfig = v.object({
  weekdays: v.array(v.number()),
  arrivalWindows: v.array(
    v.object({
      start: v.string(),
      end: v.string(),
      label: v.string(),
    })
  ),
  leadTimeDays: v.optional(v.number()),
  horizonDays: v.optional(v.number()),
});

export default defineSchema({
  places: defineTable({
    name: v.string(),
    slug: v.string(),
    tagline: v.string(),
    description: v.string(),
    city: v.string(),
    area: v.string(),
    phone: v.optional(v.string()),
    lineUrl: v.optional(v.string()),
    facebookUrl: v.optional(v.string()),
    coverImageUrl: v.string(),
    galleryImageUrls: v.array(v.string()),
    availability: v.optional(availabilityConfig),
    // Customer-facing trust content. Previously demo-only; now first-class so
    // live places can carry warranty, FAQs, and review proof too.
    warrantyLabel: v.optional(v.string()),
    faqs: v.optional(
      v.array(v.object({ question: v.string(), answer: v.string() }))
    ),
    reviews: v.optional(
      v.array(
        v.object({
          author: v.string(),
          rating: v.number(),
          comment: v.string(),
          service: v.string(),
        })
      )
    ),
    isActive: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_active", ["isActive"]),
  items: defineTable({
    placeId: v.id("places"),
    title: v.string(),
    description: v.string(),
    category: v.string(),
    priceLabel: v.string(),
    imageUrl: v.string(),
    booking: v.optional(bookingConfig),
    isActive: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_active", ["isActive"]),
  leads: defineTable({
    placeId: v.id("places"),
    itemId: v.optional(v.id("items")),
    contactId: v.optional(v.id("contacts")),
    customerName: v.string(),
    customerContact: v.string(),
    contactChannel,
    problem: v.string(),
    preferredTime: v.optional(v.string()),
    status: v.union(
      v.literal("new"),
      v.literal("qualified"),
      v.literal("quoted"),
      v.literal("booked"),
      v.literal("completed"),
      v.literal("review_requested"),
      v.literal("lost")
    ),
    answers: v.optional(intakeAnswers),
    attribution: v.optional(attribution),
    source: v.optional(v.string()),
    campaign: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_status", ["status"])
    .index("by_contact", ["contactId"])
    .index("by_source", ["source"]),
  bookings: defineTable({
    placeId: v.id("places"),
    itemId: v.id("items"),
    leadId: v.optional(v.id("leads")),
    contactId: v.optional(v.id("contacts")),
    quoteId: v.optional(v.id("quotes")),
    customerName: v.string(),
    customerContact: v.string(),
    contactChannel,
    addressNotes: v.optional(v.string()),
    scheduledDate: v.string(),
    arrivalWindowStart: v.string(),
    arrivalWindowEnd: v.string(),
    arrivalWindowLabel: v.string(),
    durationMinutes: v.number(),
    priceTotal: v.number(),
    currency: v.string(),
    bookingModel: v.union(v.literal("instant"), v.literal("request")),
    status: v.union(
      v.literal("requested"),
      v.literal("confirmed"),
      v.literal("assigned"),
      v.literal("en_route"),
      v.literal("in_progress"),
      v.literal("completed"),
      v.literal("cancelled"),
      v.literal("no_show")
    ),
    recurrence: v.union(
      v.literal("one_off"),
      v.literal("weekly"),
      v.literal("biweekly"),
      v.literal("monthly")
    ),
    inputSummary: v.string(),
    attribution: v.optional(attribution),
    rescheduleToken: v.optional(v.string()),
    reminder24hAt: v.optional(v.number()),
    reminderFinalAt: v.optional(v.number()),
    reminderStatus: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_item", ["itemId"])
    .index("by_status", ["status"])
    .index("by_contact", ["contactId"])
    .index("by_quote", ["quoteId"]),
  contacts: defineTable({
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
    lineUserId: v.optional(v.string()),
    email: v.optional(v.string()),
    primaryChannel: v.optional(contactChannel),
    firstSeenAt: v.number(),
    lastSeenAt: v.number(),
    bookingCount: v.number(),
    lastBookingAt: v.optional(v.number()),
    notes: v.optional(v.string()),
  })
    .index("by_phone", ["phone"])
    .index("by_line_user", ["lineUserId"])
    .index("by_email", ["email"]),
  conversations: defineTable({
    contactId: v.optional(v.id("contacts")),
    leadId: v.optional(v.id("leads")),
    channel: contactChannel,
    currentStep: v.optional(v.string()),
    handoff: v.boolean(),
    firstInboundAt: v.optional(v.number()),
    firstReplyAt: v.optional(v.number()),
    messages: v.array(
      v.object({
        role: v.union(v.literal("user"), v.literal("bot"), v.literal("admin")),
        text: v.string(),
        at: v.number(),
      })
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_contact", ["contactId"])
    .index("by_lead", ["leadId"]),
  quotes: defineTable({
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
        total: v.number(),
      })
    ),
    extras: v.optional(
      v.array(v.object({ label: v.string(), price: v.number() }))
    ),
    discount: v.optional(v.number()),
    subtotal: v.number(),
    total: v.number(),
    currency: v.string(),
    status: v.union(
      v.literal("draft"),
      v.literal("sent"),
      v.literal("viewed"),
      v.literal("accepted"),
      v.literal("declined"),
      v.literal("expired"),
      v.literal("converted")
    ),
    validUntil: v.optional(v.number()),
    followUpAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_lead", ["leadId"])
    .index("by_status", ["status"]),
  technicians: defineTable({
    placeId: v.id("places"),
    name: v.string(),
    phone: v.optional(v.string()),
    skills: v.array(v.string()),
    isActive: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_active", ["isActive"]),
  jobs: defineTable({
    placeId: v.id("places"),
    bookingId: v.id("bookings"),
    quoteId: v.optional(v.id("quotes")),
    technicianId: v.optional(v.id("technicians")),
    technicianName: v.optional(v.string()),
    status: v.union(
      v.literal("assigned"),
      v.literal("accepted"),
      v.literal("on_the_way"),
      v.literal("arrived"),
      v.literal("working"),
      v.literal("completed"),
      v.literal("cancelled")
    ),
    checklist: v.array(v.string()),
    beforePhotos: v.array(v.string()),
    afterPhotos: v.array(v.string()),
    materials: v.optional(v.array(v.string())),
    customerSignoff: v.optional(v.boolean()),
    etaMinutes: v.optional(v.number()),
    assignedAt: v.number(),
    checkInAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
  })
    .index("by_place", ["placeId"])
    .index("by_booking", ["bookingId"])
    .index("by_status", ["status"])
    .index("by_technician", ["technicianId"]),
  payments: defineTable({
    placeId: v.id("places"),
    bookingId: v.id("bookings"),
    jobId: v.optional(v.id("jobs")),
    contactId: v.optional(v.id("contacts")),
    method: v.union(
      v.literal("promptpay"),
      v.literal("cash"),
      v.literal("transfer"),
      v.literal("card")
    ),
    amount: v.number(),
    currency: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("paid"),
      v.literal("refunded")
    ),
    receiptNo: v.optional(v.string()),
    taxInvoiceRequested: v.optional(v.boolean()),
    paidAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_booking", ["bookingId"])
    .index("by_status", ["status"]),
  reviews: defineTable({
    placeId: v.id("places"),
    bookingId: v.optional(v.id("bookings")),
    jobId: v.optional(v.id("jobs")),
    contactId: v.optional(v.id("contacts")),
    channel: v.union(
      v.literal("google"),
      v.literal("facebook"),
      v.literal("internal")
    ),
    token: v.optional(v.string()),
    rating: v.optional(v.number()),
    comment: v.optional(v.string()),
    status: v.union(v.literal("requested"), v.literal("submitted")),
    createdAt: v.number(),
    submittedAt: v.optional(v.number()),
  })
    .index("by_place", ["placeId"])
    .index("by_booking", ["bookingId"])
    .index("by_token", ["token"])
    .index("by_status", ["status"]),
  retentionReminders: defineTable({
    placeId: v.id("places"),
    contactId: v.optional(v.id("contacts")),
    bookingId: v.optional(v.id("bookings")),
    itemId: v.optional(v.id("items")),
    serviceLabel: v.string(),
    dueAt: v.number(),
    channel: contactChannel,
    status: v.union(
      v.literal("scheduled"),
      v.literal("sent"),
      v.literal("converted"),
      v.literal("dismissed")
    ),
    bookAgainToken: v.string(),
    convertedBookingId: v.optional(v.id("bookings")),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_booking", ["bookingId"])
    .index("by_due", ["dueAt"])
    .index("by_token", ["bookAgainToken"])
    .index("by_status", ["status"]),
  customerServiceCases: defineTable({
    placeId: v.id("places"),
    contactId: v.optional(v.id("contacts")),
    bookingId: v.optional(v.id("bookings")),
    reviewId: v.optional(v.id("reviews")),
    type: v.union(
      v.literal("complaint"),
      v.literal("bad_review"),
      v.literal("callback"),
      v.literal("general")
    ),
    priority: v.union(v.literal("low"), v.literal("normal"), v.literal("high")),
    status: v.union(v.literal("open"), v.literal("resolved")),
    summary: v.string(),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
  })
    .index("by_place", ["placeId"])
    .index("by_status", ["status"]),
  dashboardMetrics: defineTable({
    placeId: v.optional(v.id("places")),
    period: v.string(),
    source: v.optional(v.string()),
    campaign: v.optional(v.string()),
    leads: v.number(),
    quotes: v.number(),
    booked: v.number(),
    assigned: v.number(),
    completed: v.number(),
    paid: v.number(),
    reviews: v.number(),
    repeatCustomers: v.number(),
    revenue: v.number(),
    avgJobValue: v.number(),
    avgResponseTimeSec: v.number(),
    createdAt: v.number(),
  })
    .index("by_period", ["period"])
    .index("by_place", ["placeId"]),
});
