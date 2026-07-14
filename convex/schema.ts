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

// Roles a user can hold inside a workspace (a `place`). `owner` administers the
// workspace and members; `dispatcher` runs the lead/sales desk; `technician` is
// read-mostly field staff. Enforcement lives in convex/permissions.ts.
const workspaceRole = v.union(
  v.literal("owner"),
  v.literal("dispatcher"),
  v.literal("technician")
);

const membershipStatus = v.union(
  v.literal("active"),
  v.literal("invited"),
  v.literal("revoked")
);

const passportPropertyType = v.union(
  v.literal("condo"),
  v.literal("house"),
  v.literal("townhome"),
  v.literal("shop"),
  v.literal("office"),
  v.literal("other")
);

const passportAssetCategory = v.union(
  v.literal("hvac_ac_unit"),
  v.literal("plumbing_fixture"),
  v.literal("plumbing_system")
);

const passportAssetDetails = v.union(
  v.object({
    kind: v.literal("hvac_ac_unit"),
    unitType: v.optional(v.string()),
    capacityBtu: v.optional(v.number()),
    refrigerant: v.optional(v.string()),
  }),
  v.object({
    kind: v.literal("plumbing_fixture"),
    fixtureType: v.optional(v.string()),
    material: v.optional(v.string()),
  }),
  v.object({
    kind: v.literal("plumbing_system"),
    systemType: v.optional(v.string()),
    material: v.optional(v.string()),
  })
);

// Structured lost reasons so the funnel can report *why* leads die instead of
// only counting them. `other` carries a free-text note.
const lostReasonCode = v.union(
  v.literal("price_too_high"),
  v.literal("went_with_competitor"),
  v.literal("out_of_area"),
  v.literal("no_response"),
  v.literal("scheduling_conflict"),
  v.literal("duplicate"),
  v.literal("spam"),
  v.literal("not_serviced"),
  v.literal("other")
);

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
    mapUrl: v.optional(v.string()),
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
    // Public catalog reads (listPlaces/getPlaceBySlug) filter to a single
    // place's active items; this compound index lets that run as a direct
    // range scan instead of collecting every item for the place and
    // discarding inactive ones in memory.
    .index("by_place_active", ["placeId", "isActive"]),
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
    // Operator-set pricing classification so the funnel shows how each lead
    // should be handled (fixed price vs estimate vs site visit vs emergency).
    pricePath: v.optional(pricePath),
    // When the merchant first acted on the lead (qualify, classify, quote, or
    // mark lost). Lets the dashboard measure response time and flag leads that
    // have gone too long without a first touch.
    firstResponseAt: v.optional(v.number()),
    // Optional context when a lead is marked lost. `lostReason` remains the
    // human note; `lostReasonCode` is the structured category for reporting.
    lostReason: v.optional(v.string()),
    lostReasonCode: v.optional(lostReasonCode),
    // Separate the first *automated* acknowledgement (queued reply) from the
    // first *human* touch (firstResponseAt) so the funnel can report both.
    firstAutomationResponseAt: v.optional(v.number()),
    // Dispatcher who owns the lead, plus the next committed action.
    assignedToUserId: v.optional(v.id("users")),
    nextActionAt: v.optional(v.number()),
    nextActionNote: v.optional(v.string()),
    // Free-form CRM tags for saved-view style filtering.
    tags: v.optional(v.array(v.string())),
    // When the lead last changed stage (for SLA / stuck-lead reporting).
    stageChangedAt: v.optional(v.number()),
    // Set when a previously-lost/closed lead is reopened.
    reopenedAt: v.optional(v.number()),
    // Idempotency key for public/manual submissions so retries do not create
    // duplicate leads. Scoped per place via the by_idempotency index.
    idempotencyKey: v.optional(v.string()),
    // Soft duplicate hint recorded at creation time (matched by contact).
    duplicateOfLeadId: v.optional(v.id("leads")),
    answers: v.optional(intakeAnswers),
    attribution: v.optional(attribution),
    source: v.optional(v.string()),
    campaign: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"])
    .index("by_status", ["status"])
    .index("by_contact", ["contactId"])
    .index("by_source", ["source"])
    .index("by_assignee", ["assignedToUserId"])
    .index("by_idempotency", ["placeId", "idempotencyKey"]),
  bookings: defineTable({
    placeId: v.id("places"),
    // Optional so an accepted quote (which may be a quote-only listing without
    // a bookable item) can still convert into a booking linked by quoteId.
    itemId: v.optional(v.id("items")),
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
    .index("by_place_scheduled", ["placeId", "scheduledDate"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"])
    .index("by_item", ["itemId"])
    .index("by_status", ["status"])
    .index("by_contact", ["contactId"])
    .index("by_quote", ["quoteId"]),
  contacts: defineTable({
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
    lineUserId: v.optional(v.string()),
    email: v.optional(v.string()),
    normalizedPhone: v.optional(v.string()),
    normalizedEmail: v.optional(v.string()),
    normalizedLine: v.optional(v.string()),
    primaryChannel: v.optional(contactChannel),
    firstSeenAt: v.number(),
    lastSeenAt: v.number(),
    bookingCount: v.number(),
    lastBookingAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    // Messaging suppression. When true the contact has opted out and no
    // automated acknowledgements/reminders are queued to them.
    optOut: v.optional(v.boolean()),
    optOutAt: v.optional(v.number()),
  })
    .index("by_phone", ["phone"])
    .index("by_line_user", ["lineUserId"])
    .index("by_email", ["email"])
    .index("by_normalized_phone", ["normalizedPhone"])
    .index("by_normalized_email", ["normalizedEmail"])
    .index("by_normalized_line", ["normalizedLine"]),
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
    // Tokenized customer link so a quote can be opened, accepted, or declined
    // without an account.
    token: v.optional(v.string()),
    viewedAt: v.optional(v.number()),
    respondedAt: v.optional(v.number()),
    // --- Versioning (Task 04) -------------------------------------------
    // Monotonic version within a quote chain. v1 is the original; each edit
    // creates a new row that supersedes the prior one so the *approved*
    // version is always unambiguous and old approvals cannot apply to changed
    // scope.
    version: v.optional(v.number()),
    // Links within a supersede chain. `supersedesQuoteId` points at the row
    // this version replaced; `supersededByQuoteId` is set on the old row when a
    // newer version is issued (old row also moves to status "expired").
    supersedesQuoteId: v.optional(v.id("quotes")),
    supersededByQuoteId: v.optional(v.id("quotes")),
    supersededAt: v.optional(v.number()),
    // --- Approval evidence (Task 04) ------------------------------------
    // Defensible record of who approved/declined this exact version and how.
    // Captured on the token accept/decline flow. Never overwritten once set.
    approval: v.optional(
      v.object({
        decision: v.union(v.literal("accepted"), v.literal("declined")),
        decidedAt: v.number(),
        // Free-text identity the customer confirmed with (name/phone typed on
        // the approval screen) plus best-effort client evidence.
        approverName: v.optional(v.string()),
        approverContact: v.optional(v.string()),
        userAgent: v.optional(v.string()),
        note: v.optional(v.string()),
        // The version number this evidence attaches to (defensive copy).
        version: v.number(),
      })
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_lead", ["leadId"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"])
    .index("by_status", ["status"])
    .index("by_token", ["token"]),
  technicians: defineTable({
    placeId: v.id("places"),
    // Optional identity link used to scope technician-role users to only their
    // own assigned jobs. Office-only technician records may remain unlinked.
    userId: v.optional(v.id("users")),
    name: v.string(),
    phone: v.optional(v.string()),
    skills: v.array(v.string()),
    isActive: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    // Every lookup of a user's technician profile also scopes to a
    // workspace (a user can hold a technician profile at more than one
    // place), so this compound index replaces a single-field `userId`
    // index + in-memory placeId filter.
    .index("by_user_place", ["userId", "placeId"]),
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
    // Which checklist item indexes the technician has ticked off. Completion
    // gate requires every item checked (unless a permitted override is given).
    checklistDone: v.optional(v.array(v.number())),
    beforePhotos: v.array(v.string()),
    afterPhotos: v.array(v.string()),
    materials: v.optional(v.array(v.string())),
    // Field-service capture (Task 04).
    diagnosis: v.optional(v.string()),
    internalNotes: v.optional(v.string()),
    customerNotes: v.optional(v.string()),
    // Completion record (Task 04). Set when the job is completed.
    completionSummary: v.optional(v.string()),
    warrantyNote: v.optional(v.string()),
    // Populated only when completion gates were bypassed by a permitted actor.
    completionOverrideReason: v.optional(v.string()),
    completionOverrideByUserId: v.optional(v.id("users")),
    // Who assigned the technician (authorized dispatch), for the audit trail.
    assignedByUserId: v.optional(v.id("users")),
    customerSignoff: v.optional(v.boolean()),
    etaMinutes: v.optional(v.number()),
    assignedAt: v.number(),
    checkInAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
  })
    .index("by_place", ["placeId"])
    .index("by_place_completed_at", ["placeId", "completedAt"])
    .index("by_booking", ["bookingId"])
    // Technician "today" boards filter a place's jobs down to the small set
    // of in-flight statuses; this compound index lets that read each status
    // bucket directly instead of collecting every job the place has ever had.
    .index("by_place_status", ["placeId", "status"])
    .index("by_technician", ["technicianId"])
    .index("by_technician_status", ["technicianId", "status"]),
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
    .index("by_status", ["status"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"]),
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
    // Public-review invitation tracking (Passport Phase 4). Request and click
    // are tracked; a posted public review is NEVER inferred from either.
    destinationInvitedAt: v.optional(v.number()),
    destinationClickedAt: v.optional(v.number()),
    createdAt: v.number(),
    submittedAt: v.optional(v.number()),
  })
    .index("by_place", ["placeId"])
    .index("by_place_created_at", ["placeId", "createdAt"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"])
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
    .index("by_place_created_at", ["placeId", "createdAt"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"])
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
    // --- Recovery accountability (Passport Phase 4) ---------------------
    // Owner is assigned when the case opens; first human contact is due
    // within one business day and recorded once in firstRespondedAt.
    ownerUserId: v.optional(v.id("users")),
    assignedAt: v.optional(v.number()),
    responseDueAt: v.optional(v.number()),
    firstRespondedAt: v.optional(v.number()),
    firstRespondedByUserId: v.optional(v.id("users")),
    // A case cannot become resolved without a resolution code.
    resolutionCode: v.optional(
      v.union(
        v.literal("apology"),
        v.literal("redo_visit"),
        v.literal("partial_refund"),
        v.literal("full_refund"),
        v.literal("goodwill_credit"),
        v.literal("no_fault_found"),
        v.literal("customer_unreachable"),
        v.literal("escalated")
      )
    ),
    // Integer minor units, only for refund/goodwill resolutions.
    goodwillAmount: v.optional(v.number()),
    // Customer-visible follow-up note (what the customer was told).
    followUpNote: v.optional(v.string()),
    resolvedByUserId: v.optional(v.id("users")),
    // 7-day outcome check after resolution.
    outcomeCheckAt: v.optional(v.number()),
    outcome: v.optional(
      v.union(
        v.literal("resolved"),
        v.literal("no_response"),
        v.literal("rebooked"),
        v.literal("refunded"),
        v.literal("escalated")
      )
    ),
    outcomeAt: v.optional(v.number()),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
  })
    .index("by_place", ["placeId"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"])
    .index("by_place_status", ["placeId", "status"])
    // Review-eligibility gate: "is there an open recovery case for this
    // booking" must be a direct lookup.
    .index("by_booking", ["bookingId"])
    // Post-payment review submission looks up "is there already an open case
    // for this review" by reviewId; this index makes that a direct lookup
    // instead of scanning every open case across every place.
    .index("by_review", ["reviewId"]),
  // Durable outbound message queue. Every customer-facing message
  // (confirmation, reminders, en-route notice, review request, book-again,
  // quote follow-up) is queued as a row here so delivery is decoupled from the
  // originating mutation, survives restarts, and is processed by the Convex
  // cron sweep. Transport stays simulated until real LINE credentials exist,
  // but the row status (queued/sent/skipped/failed/cancelled) is always
  // visible and testable.
  notifications: defineTable({
    placeId: v.id("places"),
    bookingId: v.optional(v.id("bookings")),
    quoteId: v.optional(v.id("quotes")),
    reminderId: v.optional(v.id("retentionReminders")),
    reviewId: v.optional(v.id("reviews")),
    carePlanId: v.optional(v.id("assetCarePlans")),
    contactId: v.optional(v.id("contacts")),
    type: v.union(
      v.literal("lead_acknowledgement"),
      v.literal("booking_confirmation"),
      v.literal("reminder_24h"),
      v.literal("reminder_final"),
      v.literal("en_route"),
      v.literal("review_request"),
      v.literal("book_again"),
      v.literal("quote_follow_up"),
      // Scheduling change notices (Task 03). `cancellation` is still delivered
      // even though its booking is cancelled (see notificationQueue.claim).
      v.literal("reschedule"),
      v.literal("cancellation"),
      // Satisfaction follow-up 24–48h after completion (Task 05).
      v.literal("satisfaction_follow_up"),
      // Asset-specific care reminder (Passport Phase 3).
      v.literal("asset_care_reminder")
    ),
    channel: contactChannel,
    status: v.union(
      v.literal("queued"),
      v.literal("sending"),
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
      v.literal("cancelled")
    ),
    // When the message becomes due for delivery. The cron sweep only processes
    // queued rows whose scheduledAt has passed.
    scheduledAt: v.number(),
    message: v.string(),
    attempts: v.number(),
    lastResult: v.optional(v.string()),
    processedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_booking", ["bookingId"])
    .index("by_quote", ["quoteId"])
    .index("by_status", ["status"])
    // Composite index lets the sweep fetch due queued rows in scheduledAt order
    // without a full-table scan.
    .index("by_due", ["status", "scheduledAt"]),
  // Authenticated principals. `subject` is the stable identity id from the auth
  // provider (Convex `ctx.auth.getUserIdentity().subject`). Users are
  // auto-provisioned on first authenticated call; invited-but-not-yet-signed-in
  // people get a placeholder subject (`invite:<email>`) that is relinked when
  // they authenticate with a matching email.
  users: defineTable({
    subject: v.string(),
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_subject", ["subject"])
    .index("by_email", ["email"]),
  // A user's role within one workspace (`place`). The (userId, placeId) pair is
  // unique; this table is the single source of truth for tenant boundaries.
  memberships: defineTable({
    userId: v.id("users"),
    placeId: v.id("places"),
    role: workspaceRole,
    status: membershipStatus,
    invitedByUserId: v.optional(v.id("users")),
    invitedEmail: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_place", ["placeId"])
    .index("by_user_place", ["userId", "placeId"]),
  // Append-only activity/event log. Rows are never updated or deleted; the
  // timeline for any entity is reconstructed by reading these in order. Also the
  // backbone for lead stage history and export/authorization audit trails.
  auditEvents: defineTable({
    placeId: v.id("places"),
    contactId: v.optional(v.id("contacts")),
    propertyId: v.optional(v.id("customerProperties")),
    assetId: v.optional(v.id("serviceAssets")),
    sourceKey: v.optional(v.string()),
    actorUserId: v.optional(v.id("users")),
    actorName: v.optional(v.string()),
    // The entity this event is about, e.g. ("leads", <leadId>).
    entityTable: v.string(),
    entityId: v.string(),
    // Dotted action name, e.g. "lead.created", "lead.stage_changed".
    action: v.string(),
    summary: v.string(),
    // Structured payload (e.g. { from: "new", to: "qualified" }).
    data: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId", "createdAt"])
    .index("by_entity", ["entityTable", "entityId"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"])
    .index("by_place_source", ["placeId", "sourceKey"]),
  // Follow-up tasks attached to a lead/customer (call back, send photos, etc.).
  leadTasks: defineTable({
    placeId: v.id("places"),
    leadId: v.id("leads"),
    title: v.string(),
    note: v.optional(v.string()),
    dueAt: v.optional(v.number()),
    status: v.union(
      v.literal("open"),
      v.literal("done"),
      v.literal("cancelled")
    ),
    assignedToUserId: v.optional(v.id("users")),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_place", ["placeId"])
    .index("by_lead", ["leadId"])
    .index("by_place_status", ["placeId", "status"])
    .index("by_assignee", ["assignedToUserId"]),
  // Technician time-off / unavailability (Task 03). A slot or assignment that
  // overlaps an absence window excludes that technician. Windows are stored as
  // absolute timestamps so timezone math stays in one place.
  technicianAbsences: defineTable({
    placeId: v.id("places"),
    technicianId: v.id("technicians"),
    startAt: v.number(),
    endAt: v.number(),
    reason: v.optional(v.string()),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_technician", ["technicianId"]),
  // Issued financial documents (Task 04). Separate from `payments` (which
  // records money movement) so an invoice can be issued, printed, and voided
  // independently of collection. Numbering is unique per place; issuance is
  // idempotent per (placeId, idempotencyKey) so a retried "issue" click never
  // mints a second number.
  invoices: defineTable({
    placeId: v.id("places"),
    bookingId: v.optional(v.id("bookings")),
    jobId: v.optional(v.id("jobs")),
    quoteId: v.optional(v.id("quotes")),
    contactId: v.optional(v.id("contacts")),
    number: v.string(),
    // Monotonic per-place sequence backing `number` (for gap detection).
    sequence: v.number(),
    status: v.union(
      v.literal("draft"),
      v.literal("issued"),
      v.literal("paid"),
      v.literal("void")
    ),
    // Snapshot of the billed lines at issue time (integer minor units).
    lineItems: v.array(
      v.object({
        label: v.string(),
        qty: v.number(),
        unitPrice: v.number(),
        total: v.number(),
      })
    ),
    subtotal: v.number(),
    discount: v.optional(v.number()),
    taxRate: v.optional(v.number()),
    taxAmount: v.number(),
    total: v.number(),
    currency: v.string(),
    idempotencyKey: v.optional(v.string()),
    issuedByUserId: v.optional(v.id("users")),
    issuedAt: v.optional(v.number()),
    voidedByUserId: v.optional(v.id("users")),
    voidReason: v.optional(v.string()),
    voidedAt: v.optional(v.number()),
    paidAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_booking", ["bookingId"])
    .index("by_number", ["placeId", "number"])
    .index("by_idempotency", ["placeId", "idempotencyKey"])
    .index("by_status", ["status"])
    // Next invoice sequence is the current max for the place; ordering this
    // index descending and taking one row keeps that an O(1) lookup instead
    // of collecting every invoice the place has ever issued.
    .index("by_place_sequence", ["placeId", "sequence"]),
  // Retention automation run ledger (Task 05). One row per (rule, trigger
  // entity) so reprocessing a completion event is idempotent: a second run for
  // the same dedupe key short-circuits instead of scheduling duplicate
  // follow-ups. Also the audit surface for automation health.
  automationRuns: defineTable({
    placeId: v.id("places"),
    rule: v.union(
      v.literal("satisfaction_follow_up"),
      v.literal("review_request"),
      v.literal("maintenance_reminder"),
      v.literal("referral_invite"),
      // Asset-specific care reminder (Passport Phase 3); dedupe key is
      // `asset_care_reminder:<carePlanId>` so a plan messages at most once.
      v.literal("asset_care_reminder")
    ),
    // Stable dedupe key, e.g. `satisfaction_follow_up:<bookingId>`.
    dedupeKey: v.string(),
    bookingId: v.optional(v.id("bookings")),
    jobId: v.optional(v.id("jobs")),
    contactId: v.optional(v.id("contacts")),
    status: v.union(
      v.literal("scheduled"),
      v.literal("sent"),
      v.literal("suppressed"),
      v.literal("cancelled"),
      v.literal("failed")
    ),
    // Why a run was suppressed (opt_out / quiet_hours_deferred / negative_feedback).
    reason: v.optional(v.string()),
    notificationId: v.optional(v.id("notifications")),
    scheduledAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_dedupe", ["placeId", "dedupeKey"])
    .index("by_booking", ["bookingId"])
    // Referral code lookup (`reason` holds the opaque code for
    // rule="referral_invite" rows) as a direct point lookup instead of
    // collecting every automation run ever issued for the rule.
    .index("by_rule_reason", ["placeId", "rule", "reason"]),
  // Customer Care Passport configuration. Exactly one row per place (enforced by
  // the upsert in convex/customerCarePassport.ts); a place with no row is simply
  // disabled and reads back the defaults. Locale/timezone are pinned literals
  // for the Thailand pilot rather than free strings, so a widening of the
  // supported set has to go through a schema change.
  customerCarePassportSettings: defineTable({
    placeId: v.id("places"),
    enabled: v.boolean(),
    customerMessageLocale: v.literal("th"),
    fallbackLocale: v.literal("en"),
    timezone: v.literal("Asia/Bangkok"),
    // Share of eligible customers routed to the treatment arm, 0–100 integer.
    treatmentAllocationPercent: v.number(),
    // Where a satisfied customer is sent to leave a review. `url` is always
    // https (validated on write).
    reviewDestination: v.optional(
      v.object({ label: v.string(), url: v.string() })
    ),
    updatedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_place", ["placeId"]),
  customerProperties: defineTable({
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    label: v.string(),
    confirmedAddress: v.string(),
    area: v.optional(v.string()),
    propertyType: passportPropertyType,
    accessNotes: v.optional(v.string()),
    createdByUserId: v.optional(v.id("users")),
    updatedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
    archivedAt: v.optional(v.number()),
    archivedByUserId: v.optional(v.id("users")),
  })
    .index("by_place", ["placeId"])
    .index("by_place_contact", ["placeId", "contactId"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"]),
  serviceAssets: defineTable({
    placeId: v.id("places"),
    propertyId: v.id("customerProperties"),
    contactId: v.id("contacts"),
    category: passportAssetCategory,
    displayName: v.string(),
    location: v.string(),
    status: v.union(
      v.literal("active"),
      v.literal("inactive"),
      v.literal("retired")
    ),
    manufacturer: v.optional(v.string()),
    model: v.optional(v.string()),
    serialNumber: v.optional(v.string()),
    installedAt: v.optional(v.number()),
    warrantyEndsAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    details: passportAssetDetails,
    createdByUserId: v.optional(v.id("users")),
    updatedByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
    archivedAt: v.optional(v.number()),
    archivedByUserId: v.optional(v.id("users")),
  })
    .index("by_place", ["placeId"])
    .index("by_property", ["propertyId"])
    .index("by_place_property", ["placeId", "propertyId"])
    .index("by_place_contact_created", ["placeId", "contactId", "createdAt"]),
  assetServiceEvents: defineTable({
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    propertyId: v.id("customerProperties"),
    assetId: v.id("serviceAssets"),
    bookingId: v.optional(v.id("bookings")),
    jobId: v.optional(v.id("jobs")),
    paymentId: v.optional(v.id("payments")),
    serviceType: v.string(),
    diagnosis: v.optional(v.string()),
    workPerformed: v.string(),
    materials: v.optional(v.array(v.string())),
    beforePhotoUrls: v.array(v.string()),
    afterPhotoUrls: v.array(v.string()),
    recommendation: v.optional(v.string()),
    actorUserId: v.optional(v.id("users")),
    actorTechnicianId: v.optional(v.id("technicians")),
    amendmentOfEventId: v.optional(v.id("assetServiceEvents")),
    dedupeKey: v.string(),
    sourceTable: v.string(),
    sourceId: v.string(),
    occurredAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_asset_occurred", ["assetId", "occurredAt"])
    .index("by_place_contact_occurred", ["placeId", "contactId", "occurredAt"])
    .index("by_place_dedupe", ["placeId", "dedupeKey"])
    // Reminder-path exclusivity checks look up a booking's asset events.
    .index("by_booking", ["bookingId"]),
  // Phase 3 storage contract only. Phase 1 never inserts rows or messages.
  assetCarePlans: defineTable({
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    propertyId: v.id("customerProperties"),
    assetId: v.id("serviceAssets"),
    sourceServiceEventId: v.optional(v.id("assetServiceEvents")),
    cadence: v.union(
      v.literal("default"),
      v.literal("custom_date"),
      v.literal("no_follow_up")
    ),
    // Human-readable service the plan reminds about (e.g. "AC deep clean");
    // reminder copy names the asset + this label.
    serviceLabel: v.optional(v.string()),
    dueAt: v.optional(v.number()),
    status: v.union(
      v.literal("draft"),
      v.literal("scheduled"),
      v.literal("sent"),
      v.literal("converted"),
      v.literal("dismissed"),
      v.literal("paused"),
      v.literal("cancelled")
    ),
    experimentPath: v.union(v.literal("treatment"), v.literal("control")),
    assignmentKey: v.string(),
    dedupeKey: v.string(),
    bookAgainToken: v.optional(v.string()),
    convertedBookingId: v.optional(v.id("bookings")),
    // Funnel timestamps (Phase 3/5): when the reminder message went out and
    // when the customer converted it into a booking.
    sentAt: v.optional(v.number()),
    convertedAt: v.optional(v.number()),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_place", ["placeId"])
    .index("by_asset", ["assetId"])
    .index("by_place_contact_due", ["placeId", "contactId", "dueAt"])
    .index("by_place_dedupe", ["placeId", "dedupeKey"])
    // The reminder sweep reads due scheduled plans directly.
    .index("by_status_due", ["status", "dueAt"])
    .index("by_place_status", ["placeId", "status"])
    .index("by_token", ["bookAgainToken"]),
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
