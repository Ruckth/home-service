import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { recordEvent } from "./audit";
import { isCustomerCarePassportEnabled } from "./customerCarePassport";
import { requireUnauthenticatedOpsEnabled } from "./demoOps";
import {
  normalizeContactEmail,
  normalizeContactLine,
  normalizeContactPhone,
} from "./marketplace";
import { AuthorizationError, requireMembership } from "./permissions";

const SUMMARY_LIMIT = 500;

const propertyTypeArg = v.union(
  v.literal("condo"),
  v.literal("house"),
  v.literal("townhome"),
  v.literal("shop"),
  v.literal("office"),
  v.literal("other")
);

const assetCategoryArg = v.union(
  v.literal("hvac_ac_unit"),
  v.literal("plumbing_fixture"),
  v.literal("plumbing_system")
);

const assetDetailsArg = v.union(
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

const propertyFields = {
  label: v.string(),
  confirmedAddress: v.string(),
  area: v.optional(v.string()),
  propertyType: propertyTypeArg,
  accessNotes: v.optional(v.string()),
};

const assetFields = {
  category: assetCategoryArg,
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
  details: assetDetailsArg,
};

type PassportCtx = QueryCtx | MutationCtx;

function requiredText(value: string, label: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new ConvexError({ code: "INVALID", message: `${label} is required.` });
  }
  return trimmed;
}

function validateAssetDetails(
  category: Doc<"serviceAssets">["category"],
  details: Doc<"serviceAssets">["details"]
) {
  if (details.kind !== category) {
    throw new ConvexError({
      code: "INVALID",
      message: "Asset details must match the selected category.",
    });
  }
}

async function contactBelongsToPlace(
  ctx: PassportCtx,
  placeId: Id<"places">,
  contactId: Id<"contacts">
) {
  const related = await Promise.all([
    ctx.db
      .query("customerProperties")
      .withIndex("by_place_contact", (q) =>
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
      .query("leads")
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
  ]);
  return related.some(Boolean);
}

async function requirePassportEnabled(ctx: PassportCtx, placeId: Id<"places">) {
  if (!(await isCustomerCarePassportEnabled(ctx, placeId))) {
    throw new ConvexError({
      code: "FEATURE_DISABLED",
      message: "Customer Care Passport is not enabled for this workspace.",
    });
  }
}

async function requireCustomerAccess(
  ctx: PassportCtx,
  placeId: Id<"places">,
  contactId: Id<"contacts">,
  permission: "passport.customer.read" | "passport.customer.write"
) {
  const actor = await requireMembership(ctx as MutationCtx, placeId, permission);
  await requirePassportEnabled(ctx, placeId);
  const contact = await ctx.db.get(contactId);
  if (!contact || !(await contactBelongsToPlace(ctx, placeId, contactId))) {
    throw new AuthorizationError("FORBIDDEN");
  }
  return { ...actor, contact };
}

async function assertPropertyOwnership(
  ctx: PassportCtx,
  placeId: Id<"places">,
  contactId: Id<"contacts">,
  propertyId: Id<"customerProperties">
) {
  const property = await ctx.db.get(propertyId);
  if (
    !property ||
    property.placeId !== placeId ||
    property.contactId !== contactId
  ) {
    throw new AuthorizationError("FORBIDDEN");
  }
  return property;
}


// Phase 4: the customer header shows who owns the latest recovery case, the
// first-response deadline, and how it was resolved — not just a risk flag.
async function describeRecoveryCase(
  ctx: PassportCtx,
  latestCase: Doc<"customerServiceCases"> | null
) {
  if (!latestCase) return null;
  const owner = latestCase.ownerUserId
    ? await ctx.db.get(latestCase.ownerUserId)
    : null;
  return {
    id: latestCase._id,
    status: latestCase.status,
    priority: latestCase.priority,
    summary: latestCase.summary,
    ownerName: owner?.name ?? null,
    responseDueAt: latestCase.responseDueAt ?? null,
    firstRespondedAt: latestCase.firstRespondedAt ?? null,
    resolutionCode: latestCase.resolutionCode ?? null,
    followUpNote: latestCase.followUpNote ?? null,
    outcome: latestCase.outcome ?? null,
    resolvedAt: latestCase.resolvedAt ?? null,
  };
}

export const getCustomerPassport = query({
  args: { placeId: v.id("places"), contactId: v.id("contacts") },
  handler: async (ctx, args) => {
    const { contact } = await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.read"
    );
    const [properties, events, bookings, payments, reminders, reviews, cases] =
      await Promise.all([
        ctx.db
          .query("customerProperties")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", args.placeId).eq("contactId", args.contactId)
          )
          .order("desc")
          .take(SUMMARY_LIMIT + 1),
        ctx.db
          .query("assetServiceEvents")
          .withIndex("by_place_contact_occurred", (q) =>
            q.eq("placeId", args.placeId).eq("contactId", args.contactId)
          )
          .order("desc")
          .take(2),
        ctx.db
          .query("bookings")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", args.placeId).eq("contactId", args.contactId)
          )
          .take(SUMMARY_LIMIT + 1),
        ctx.db
          .query("payments")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", args.placeId).eq("contactId", args.contactId)
          )
          .take(SUMMARY_LIMIT + 1),
        ctx.db
          .query("retentionReminders")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", args.placeId).eq("contactId", args.contactId)
          )
          .take(SUMMARY_LIMIT + 1),
        ctx.db
          .query("reviews")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", args.placeId).eq("contactId", args.contactId)
          )
          .order("desc")
          .take(1),
        ctx.db
          .query("customerServiceCases")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", args.placeId).eq("contactId", args.contactId)
          )
          .order("desc")
          .take(1),
      ]);

    const bookingRows = bookings.slice(0, SUMMARY_LIMIT);
    const paymentRows = payments.slice(0, SUMMARY_LIMIT);
    const reminderRows = reminders.slice(0, SUMMARY_LIMIT);
    const jobs = await Promise.all(
      bookingRows.map((booking) =>
        ctx.db
          .query("jobs")
          .withIndex("by_booking", (q) => q.eq("bookingId", booking._id))
          .first()
      )
    );
    const nextDue = reminderRows
      .filter((row) => row.status === "scheduled")
      .sort((a, b) => a.dueAt - b.dueAt)[0];
    const latestReview = reviews[0];
    const latestCase = cases[0];

    return {
      contact: {
        id: contact._id,
        name: contact.name ?? "Customer",
        phone: contact.phone ?? null,
        email: contact.email ?? null,
        lineUserId: contact.lineUserId ?? null,
        primaryChannel: contact.primaryChannel ?? null,
      },
      properties: properties.slice(0, SUMMARY_LIMIT),
      summary: {
        latestService: events[0] ?? null,
        nextDueAction: nextDue
          ? { reminderId: nextDue._id, dueAt: nextDue.dueAt, label: nextDue.serviceLabel }
          : null,
        satisfaction: latestReview?.rating ?? null,
        recoveryRisk:
          latestCase && latestCase.status === "open"
            ? { level: latestCase.priority, summary: latestCase.summary }
            : null,
        recovery: await describeRecoveryCase(ctx, latestCase ?? null),
        completedJobCount: jobs.filter((job) => job?.status === "completed").length,
        lifetimePaidSpend: paymentRows
          .filter((row) => row.status === "paid")
          .reduce((sum, row) => sum + row.amount, 0),
        currency: paymentRows.find((row) => row.status === "paid")?.currency ?? "THB",
        dataComplete:
          properties.length <= SUMMARY_LIMIT &&
          bookings.length <= SUMMARY_LIMIT &&
          payments.length <= SUMMARY_LIMIT &&
          reminders.length <= SUMMARY_LIMIT,
        calculationCap: SUMMARY_LIMIT,
      },
    };
  },
});

export const listCustomerPassportAssets = query({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.read"
    );
    return ctx.db
      .query("serviceAssets")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", args.placeId).eq("contactId", args.contactId)
      )
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

export const listCustomerPassportTimeline = query({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.read"
    );
    return ctx.db
      .query("auditEvents")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", args.placeId).eq("contactId", args.contactId)
      )
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

const DEMO_SEED_SLUG = "demo-seed-ac";
const DEMO_SEED_MARKER = "seed:home-service-demo";

async function requireDemoPassportCustomer(
  ctx: QueryCtx,
  contactId: Id<"contacts">
) {
  requireUnauthenticatedOpsEnabled();
  const place = await ctx.db
    .query("places")
    .withIndex("by_slug", (q) => q.eq("slug", DEMO_SEED_SLUG))
    .unique();
  const contact = await ctx.db.get(contactId);
  if (
    !place ||
    !contact ||
    contact.notes !== DEMO_SEED_MARKER ||
    !(await isCustomerCarePassportEnabled(ctx, place._id))
  ) {
    throw new AuthorizationError("FORBIDDEN");
  }
  const property = await ctx.db
    .query("customerProperties")
    .withIndex("by_place_contact", (q) =>
      q.eq("placeId", place._id).eq("contactId", contactId)
    )
    .first();
  if (!property) throw new AuthorizationError("FORBIDDEN");
  return { place, contact };
}

// The current admin console is intentionally unauthenticated. These adapters
// accept no placeId, perform no writes, and can resolve only contacts carrying
// the deterministic seed marker under the one known seed merchant.
export const getDemoCustomerPassport = query({
  args: { contactId: v.id("contacts") },
  handler: async (ctx, args) => {
    const { place, contact } = await requireDemoPassportCustomer(
      ctx,
      args.contactId
    );
    const [properties, events, bookings, payments, reminders, reviews, cases] =
      await Promise.all([
        ctx.db
          .query("customerProperties")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", place._id).eq("contactId", contact._id)
          )
          .order("desc")
          .take(SUMMARY_LIMIT + 1),
        ctx.db
          .query("assetServiceEvents")
          .withIndex("by_place_contact_occurred", (q) =>
            q.eq("placeId", place._id).eq("contactId", contact._id)
          )
          .order("desc")
          .take(1),
        ctx.db
          .query("bookings")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", place._id).eq("contactId", contact._id)
          )
          .take(SUMMARY_LIMIT + 1),
        ctx.db
          .query("payments")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", place._id).eq("contactId", contact._id)
          )
          .take(SUMMARY_LIMIT + 1),
        ctx.db
          .query("retentionReminders")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", place._id).eq("contactId", contact._id)
          )
          .take(SUMMARY_LIMIT + 1),
        ctx.db
          .query("reviews")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", place._id).eq("contactId", contact._id)
          )
          .order("desc")
          .take(1),
        ctx.db
          .query("customerServiceCases")
          .withIndex("by_place_contact_created", (q) =>
            q.eq("placeId", place._id).eq("contactId", contact._id)
          )
          .order("desc")
          .take(1),
      ]);
    const nextDue = reminders
      .slice(0, SUMMARY_LIMIT)
      .filter((row) => row.status === "scheduled")
      .sort((a, b) => a.dueAt - b.dueAt)[0];
    const bookingRows = bookings.slice(0, SUMMARY_LIMIT);
    const paymentRows = payments.slice(0, SUMMARY_LIMIT);
    const jobs = await Promise.all(
      bookingRows.map((booking) =>
        ctx.db
          .query("jobs")
          .withIndex("by_booking", (q) => q.eq("bookingId", booking._id))
          .first()
      )
    );
    return {
      place: { id: place._id, name: place.name },
      contact: {
        id: contact._id,
        name: contact.name ?? "Customer",
        phone: contact.phone ?? null,
        email: contact.email ?? null,
        lineUserId: contact.lineUserId ?? null,
        primaryChannel: contact.primaryChannel ?? null,
      },
      properties: properties.slice(0, SUMMARY_LIMIT),
      summary: {
        latestService: events[0] ?? null,
        nextDueAction: nextDue
          ? { reminderId: nextDue._id, dueAt: nextDue.dueAt, label: nextDue.serviceLabel }
          : null,
        satisfaction: reviews[0]?.rating ?? null,
        recoveryRisk:
          cases[0]?.status === "open"
            ? { level: cases[0].priority, summary: cases[0].summary }
            : null,
        recovery: await describeRecoveryCase(ctx, cases[0] ?? null),
        completedJobCount: jobs.filter((job) => job?.status === "completed").length,
        lifetimePaidSpend: paymentRows
          .filter((row) => row.status === "paid")
          .reduce((sum, row) => sum + row.amount, 0),
        currency: paymentRows.find((row) => row.status === "paid")?.currency ?? "THB",
        dataComplete:
          properties.length <= SUMMARY_LIMIT &&
          bookings.length <= SUMMARY_LIMIT &&
          payments.length <= SUMMARY_LIMIT &&
          reminders.length <= SUMMARY_LIMIT,
        calculationCap: SUMMARY_LIMIT,
      },
    };
  },
});

export const listDemoCustomerPassportAssets = query({
  args: { contactId: v.id("contacts"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const { place } = await requireDemoPassportCustomer(ctx, args.contactId);
    return ctx.db
      .query("serviceAssets")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", place._id).eq("contactId", args.contactId)
      )
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

export const listDemoCustomerPassportTimeline = query({
  args: { contactId: v.id("contacts"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const { place } = await requireDemoPassportCustomer(ctx, args.contactId);
    return ctx.db
      .query("auditEvents")
      .withIndex("by_place_contact_created", (q) =>
        q.eq("placeId", place._id).eq("contactId", args.contactId)
      )
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

export const createCustomerProperty = mutation({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    ...propertyFields,
  },
  handler: async (ctx, args) => {
    const { user } = await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.write"
    );
    const now = Date.now();
    const propertyId = await ctx.db.insert("customerProperties", {
      placeId: args.placeId,
      contactId: args.contactId,
      label: requiredText(args.label, "Property label"),
      confirmedAddress: requiredText(args.confirmedAddress, "Confirmed address"),
      area: args.area?.trim() || undefined,
      propertyType: args.propertyType,
      accessNotes: args.accessNotes?.trim() || undefined,
      createdByUserId: user._id,
      updatedByUserId: user._id,
      createdAt: now,
      updatedAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      contactId: args.contactId,
      propertyId,
      actor: user,
      entityTable: "customerProperties",
      entityId: propertyId,
      action: "passport.property.created",
      summary: `Property created: ${args.label.trim()}`,
    });
    return propertyId;
  },
});

export const updateCustomerProperty = mutation({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    propertyId: v.id("customerProperties"),
    ...propertyFields,
  },
  handler: async (ctx, args) => {
    const { user } = await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.write"
    );
    await assertPropertyOwnership(ctx, args.placeId, args.contactId, args.propertyId);
    await ctx.db.patch(args.propertyId, {
      label: requiredText(args.label, "Property label"),
      confirmedAddress: requiredText(args.confirmedAddress, "Confirmed address"),
      area: args.area?.trim() || undefined,
      propertyType: args.propertyType,
      accessNotes: args.accessNotes?.trim() || undefined,
      updatedByUserId: user._id,
      updatedAt: Date.now(),
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      contactId: args.contactId,
      propertyId: args.propertyId,
      actor: user,
      entityTable: "customerProperties",
      entityId: args.propertyId,
      action: "passport.property.updated",
      summary: `Property updated: ${args.label.trim()}`,
    });
    return args.propertyId;
  },
});

export const archiveCustomerProperty = mutation({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    propertyId: v.id("customerProperties"),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.write"
    );
    await assertPropertyOwnership(ctx, args.placeId, args.contactId, args.propertyId);
    const now = Date.now();
    const assets = await ctx.db
      .query("serviceAssets")
      .withIndex("by_place_property", (q) =>
        q.eq("placeId", args.placeId).eq("propertyId", args.propertyId)
      )
      .collect();
    await ctx.db.patch(args.propertyId, {
      archivedAt: now,
      archivedByUserId: user._id,
      updatedByUserId: user._id,
      updatedAt: now,
    });
    await Promise.all(
      assets
        .filter((asset) => !asset.archivedAt)
        .map((asset) =>
          ctx.db.patch(asset._id, {
            archivedAt: now,
            archivedByUserId: user._id,
            updatedByUserId: user._id,
            updatedAt: now,
          })
        )
    );
    await recordEvent(ctx, {
      placeId: args.placeId,
      contactId: args.contactId,
      propertyId: args.propertyId,
      actor: user,
      entityTable: "customerProperties",
      entityId: args.propertyId,
      action: "passport.property.archived",
      summary: "Property and active assets archived",
      data: { assetIds: assets.map((asset) => asset._id) },
    });
    return args.propertyId;
  },
});

export const restoreCustomerProperty = mutation({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    propertyId: v.id("customerProperties"),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.write"
    );
    await assertPropertyOwnership(ctx, args.placeId, args.contactId, args.propertyId);
    await ctx.db.patch(args.propertyId, {
      archivedAt: undefined,
      archivedByUserId: undefined,
      updatedByUserId: user._id,
      updatedAt: Date.now(),
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      contactId: args.contactId,
      propertyId: args.propertyId,
      actor: user,
      entityTable: "customerProperties",
      entityId: args.propertyId,
      action: "passport.property.restored",
      summary: "Property restored; archived assets remain archived",
    });
    return args.propertyId;
  },
});

export const createServiceAsset = mutation({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    propertyId: v.id("customerProperties"),
    ...assetFields,
  },
  handler: async (ctx, args) => {
    const { user } = await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.write"
    );
    const property = await assertPropertyOwnership(
      ctx,
      args.placeId,
      args.contactId,
      args.propertyId
    );
    if (property.archivedAt) {
      throw new ConvexError({ code: "INVALID", message: "Restore the property before adding assets." });
    }
    validateAssetDetails(args.category, args.details);
    const now = Date.now();
    const assetId = await ctx.db.insert("serviceAssets", {
      placeId: args.placeId,
      contactId: args.contactId,
      propertyId: args.propertyId,
      category: args.category,
      displayName: requiredText(args.displayName, "Asset display name"),
      location: requiredText(args.location, "Asset location"),
      status: args.status,
      manufacturer: args.manufacturer?.trim() || undefined,
      model: args.model?.trim() || undefined,
      serialNumber: args.serialNumber?.trim() || undefined,
      installedAt: args.installedAt,
      warrantyEndsAt: args.warrantyEndsAt,
      notes: args.notes?.trim() || undefined,
      details: args.details,
      createdByUserId: user._id,
      updatedByUserId: user._id,
      createdAt: now,
      updatedAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      contactId: args.contactId,
      propertyId: args.propertyId,
      assetId,
      actor: user,
      entityTable: "serviceAssets",
      entityId: assetId,
      action: "passport.asset.created",
      summary: `Asset created: ${args.displayName.trim()}`,
    });
    return assetId;
  },
});

export const updateServiceAsset = mutation({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    assetId: v.id("serviceAssets"),
    ...assetFields,
  },
  handler: async (ctx, args) => {
    const { user } = await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.write"
    );
    const asset = await ctx.db.get(args.assetId);
    if (!asset || asset.placeId !== args.placeId || asset.contactId !== args.contactId) {
      throw new AuthorizationError("FORBIDDEN");
    }
    validateAssetDetails(args.category, args.details);
    await ctx.db.patch(args.assetId, {
      category: args.category,
      displayName: requiredText(args.displayName, "Asset display name"),
      location: requiredText(args.location, "Asset location"),
      status: args.status,
      manufacturer: args.manufacturer?.trim() || undefined,
      model: args.model?.trim() || undefined,
      serialNumber: args.serialNumber?.trim() || undefined,
      installedAt: args.installedAt,
      warrantyEndsAt: args.warrantyEndsAt,
      notes: args.notes?.trim() || undefined,
      details: args.details,
      updatedByUserId: user._id,
      updatedAt: Date.now(),
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      contactId: args.contactId,
      propertyId: asset.propertyId,
      assetId: asset._id,
      actor: user,
      entityTable: "serviceAssets",
      entityId: asset._id,
      action: "passport.asset.updated",
      summary: `Asset updated: ${args.displayName.trim()}`,
    });
    return asset._id;
  },
});

async function setAssetArchived(
  ctx: MutationCtx,
  args: { placeId: Id<"places">; contactId: Id<"contacts">; assetId: Id<"serviceAssets"> },
  restore: boolean
) {
  const { user } = await requireCustomerAccess(
    ctx,
    args.placeId,
    args.contactId,
    "passport.customer.write"
  );
  const asset = await ctx.db.get(args.assetId);
  if (!asset || asset.placeId !== args.placeId || asset.contactId !== args.contactId) {
    throw new AuthorizationError("FORBIDDEN");
  }
  const property = await assertPropertyOwnership(
    ctx,
    args.placeId,
    args.contactId,
    asset.propertyId
  );
  if (restore && property.archivedAt) {
    throw new ConvexError({ code: "INVALID", message: "Restore the property before restoring its asset." });
  }
  await ctx.db.patch(asset._id, {
    archivedAt: restore ? undefined : Date.now(),
    archivedByUserId: restore ? undefined : user._id,
    updatedByUserId: user._id,
    updatedAt: Date.now(),
  });
  await recordEvent(ctx, {
    placeId: args.placeId,
    contactId: args.contactId,
    propertyId: asset.propertyId,
    assetId: asset._id,
    actor: user,
    entityTable: "serviceAssets",
    entityId: asset._id,
    action: restore ? "passport.asset.restored" : "passport.asset.archived",
    summary: restore ? "Asset restored" : "Asset archived",
  });
  return asset._id;
}

export const archiveServiceAsset = mutation({
  args: { placeId: v.id("places"), contactId: v.id("contacts"), assetId: v.id("serviceAssets") },
  handler: (ctx, args) => setAssetArchived(ctx, args, false),
});

export const restoreServiceAsset = mutation({
  args: { placeId: v.id("places"), contactId: v.id("contacts"), assetId: v.id("serviceAssets") },
  handler: (ctx, args) => setAssetArchived(ctx, args, true),
});

type MatchInput = { phone?: string; email?: string; lineUserId?: string };

async function findMatches(ctx: PassportCtx, placeId: Id<"places">, input: MatchInput) {
  const phone = input.phone ? normalizeContactPhone(input.phone) : undefined;
  const email = input.email ? normalizeContactEmail(input.email) : undefined;
  const line = input.lineUserId ? normalizeContactLine(input.lineUserId) : undefined;
  const candidates = new Map<string, Doc<"contacts">>();
  if (phone) {
    for (const row of await ctx.db.query("contacts").withIndex("by_normalized_phone", (q) => q.eq("normalizedPhone", phone)).collect()) {
      candidates.set(row._id, row);
    }
  }
  if (email) {
    for (const row of await ctx.db.query("contacts").withIndex("by_normalized_email", (q) => q.eq("normalizedEmail", email)).collect()) {
      candidates.set(row._id, row);
    }
  }
  if (line) {
    for (const row of await ctx.db.query("contacts").withIndex("by_normalized_line", (q) => q.eq("normalizedLine", line)).collect()) {
      candidates.set(row._id, row);
    }
  }
  const matches = [];
  for (const candidate of candidates.values()) {
    if (await contactBelongsToPlace(ctx, placeId, candidate._id)) {
      matches.push({
        contactId: candidate._id,
        name: candidate.name ?? "Customer",
        phone: candidate.phone ?? null,
        email: candidate.email ?? null,
        lineUserId: candidate.lineUserId ?? null,
      });
    }
  }
  return matches;
}

export const findPassportCustomerMatches = query({
  args: {
    placeId: v.id("places"),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    lineUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "passport.customer.read");
    await requirePassportEnabled(ctx, args.placeId);
    return findMatches(ctx, args.placeId, args);
  },
});

export const createPassportCustomer = mutation({
  args: {
    placeId: v.id("places"),
    name: v.string(),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    lineUserId: v.optional(v.string()),
    primaryChannel: v.optional(v.union(v.literal("phone"), v.literal("line"), v.literal("email"))),
    allowDuplicate: v.optional(v.boolean()),
    property: v.object(propertyFields),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "passport.customer.write");
    await requirePassportEnabled(ctx, args.placeId);
    const normalizedPhone = args.phone ? normalizeContactPhone(args.phone) : undefined;
    const normalizedEmail = args.email ? normalizeContactEmail(args.email) : undefined;
    const normalizedLine = args.lineUserId ? normalizeContactLine(args.lineUserId) : undefined;
    if (!normalizedPhone && !normalizedEmail && !normalizedLine) {
      throw new ConvexError({ code: "INVALID", message: "At least one phone, email, or LINE identifier is required." });
    }
    const matches = await findMatches(ctx, args.placeId, args);
    if (matches.length > 0 && !args.allowDuplicate) {
      throw new ConvexError({
        code: "DUPLICATE_MATCH",
        message: "Existing customer matches must be reviewed before creating a duplicate.",
      });
    }
    const now = Date.now();
    const contactId = await ctx.db.insert("contacts", {
      name: requiredText(args.name, "Customer name"),
      phone: args.phone?.trim() || undefined,
      email: args.email?.trim() || undefined,
      lineUserId: args.lineUserId?.trim() || undefined,
      normalizedPhone,
      normalizedEmail,
      normalizedLine,
      primaryChannel: args.primaryChannel,
      firstSeenAt: now,
      lastSeenAt: now,
      bookingCount: 0,
    });
    const propertyId = await ctx.db.insert("customerProperties", {
      placeId: args.placeId,
      contactId,
      label: requiredText(args.property.label, "Property label"),
      confirmedAddress: requiredText(args.property.confirmedAddress, "Confirmed address"),
      area: args.property.area?.trim() || undefined,
      propertyType: args.property.propertyType,
      accessNotes: args.property.accessNotes?.trim() || undefined,
      createdByUserId: user._id,
      updatedByUserId: user._id,
      createdAt: now,
      updatedAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      contactId,
      propertyId,
      actor: user,
      entityTable: "customerProperties",
      entityId: propertyId,
      action: "passport.customer.created",
      summary: `Customer and confirmed property created: ${args.name.trim()}`,
      data: { allowDuplicate: Boolean(args.allowDuplicate), reviewedMatchCount: matches.length },
    });
    return { contactId, propertyId };
  },
});

export const createPropertyFromLegacyBooking = mutation({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    bookingId: v.id("bookings"),
    ...propertyFields,
  },
  handler: async (ctx, args) => {
    const { user } = await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.write"
    );
    const booking = await ctx.db.get(args.bookingId);
    if (!booking || booking.placeId !== args.placeId || booking.contactId !== args.contactId) {
      throw new AuthorizationError("FORBIDDEN");
    }
    // Idempotent per booking: a retried confirmation returns the property the
    // first run created instead of inserting a duplicate.
    const sourceKey = `legacy-property:bookings:${args.bookingId}`;
    const priorEvent = await ctx.db
      .query("auditEvents")
      .withIndex("by_place_source", (q) =>
        q.eq("placeId", args.placeId).eq("sourceKey", sourceKey)
      )
      .first();
    if (priorEvent) {
      const prior = await ctx.db.get(
        priorEvent.entityId as Id<"customerProperties">
      );
      if (
        prior &&
        prior.placeId === args.placeId &&
        prior.contactId === args.contactId
      ) {
        return prior._id;
      }
    }
    const now = Date.now();
    const propertyId = await ctx.db.insert("customerProperties", {
      placeId: args.placeId,
      contactId: args.contactId,
      label: requiredText(args.label, "Property label"),
      confirmedAddress: requiredText(args.confirmedAddress, "Confirmed address"),
      area: args.area?.trim() || undefined,
      propertyType: args.propertyType,
      accessNotes: args.accessNotes?.trim() || undefined,
      createdByUserId: user._id,
      updatedByUserId: user._id,
      createdAt: now,
      updatedAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      contactId: args.contactId,
      propertyId,
      sourceKey,
      actor: user,
      entityTable: "customerProperties",
      entityId: propertyId,
      action: "passport.property.confirmed_from_booking",
      summary: `Confirmed property created from booking ${args.bookingId}`,
      data: { bookingId: args.bookingId, parsedAddressNotes: false },
    });
    return propertyId;
  },
});

const legacySourceArg = v.union(
  v.literal("leads"),
  v.literal("quotes"),
  v.literal("bookings"),
  v.literal("jobs"),
  v.literal("payments"),
  v.literal("reviews"),
  v.literal("retentionReminders"),
  v.literal("customerServiceCases")
);

export const backfillCustomerPassportTimeline = mutation({
  args: {
    placeId: v.id("places"),
    contactId: v.id("contacts"),
    source: legacySourceArg,
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireCustomerAccess(
      ctx,
      args.placeId,
      args.contactId,
      "passport.customer.write"
    );

    let rows: Array<{ id: string; contactId?: Id<"contacts">; occurredAt: number; summary: string; data: Record<string, unknown> }> = [];
    let continueCursor = "";
    let isDone = true;
    if (args.source === "jobs") {
      // Jobs carry no contactId, so page the customer's bookings (contact-
      // scoped index) and join each to its job — never a merchant-wide scan.
      const page = await ctx.db
        .query("bookings")
        .withIndex("by_place_contact_created", (q) =>
          q.eq("placeId", args.placeId).eq("contactId", args.contactId)
        )
        .paginate(args.paginationOpts);
      continueCursor = page.continueCursor;
      isDone = page.isDone;
      for (const booking of page.page) {
        const job = await ctx.db
          .query("jobs")
          .withIndex("by_booking", (q) => q.eq("bookingId", booking._id))
          .first();
        if (!job) continue;
        rows.push({
          id: job._id,
          contactId: booking.contactId,
          occurredAt: job.completedAt ?? job.assignedAt,
          summary: `Legacy job ${job.status}`,
          data: { bookingId: job.bookingId, status: job.status },
        });
      }
    } else if (args.source === "bookings") {
      const page = await ctx.db.query("bookings").withIndex("by_place_contact_created", (q) => q.eq("placeId", args.placeId).eq("contactId", args.contactId)).paginate(args.paginationOpts);
      continueCursor = page.continueCursor; isDone = page.isDone;
      rows = page.page.map((row) => ({ id: row._id, contactId: row.contactId, occurredAt: row.createdAt, summary: `Legacy booking ${row.status}`, data: { status: row.status, scheduledDate: row.scheduledDate } }));
    } else if (args.source === "leads") {
      const page = await ctx.db.query("leads").withIndex("by_place_contact_created", (q) => q.eq("placeId", args.placeId).eq("contactId", args.contactId)).paginate(args.paginationOpts);
      continueCursor = page.continueCursor; isDone = page.isDone;
      rows = page.page.map((row) => ({ id: row._id, contactId: row.contactId, occurredAt: row.createdAt, summary: `Legacy lead ${row.status}`, data: { status: row.status } }));
    } else if (args.source === "quotes") {
      const page = await ctx.db.query("quotes").withIndex("by_place_contact_created", (q) => q.eq("placeId", args.placeId).eq("contactId", args.contactId)).paginate(args.paginationOpts);
      continueCursor = page.continueCursor; isDone = page.isDone;
      rows = page.page.map((row) => ({ id: row._id, contactId: row.contactId, occurredAt: row.createdAt, summary: `Legacy quote ${row.status}`, data: { status: row.status, total: row.total, currency: row.currency } }));
    } else if (args.source === "payments") {
      const page = await ctx.db.query("payments").withIndex("by_place_contact_created", (q) => q.eq("placeId", args.placeId).eq("contactId", args.contactId)).paginate(args.paginationOpts);
      continueCursor = page.continueCursor; isDone = page.isDone;
      rows = page.page.map((row) => ({ id: row._id, contactId: row.contactId, occurredAt: row.paidAt ?? row.createdAt, summary: `Legacy payment ${row.status}`, data: { status: row.status, amount: row.amount, currency: row.currency } }));
    } else if (args.source === "reviews") {
      const page = await ctx.db.query("reviews").withIndex("by_place_contact_created", (q) => q.eq("placeId", args.placeId).eq("contactId", args.contactId)).paginate(args.paginationOpts);
      continueCursor = page.continueCursor; isDone = page.isDone;
      rows = page.page.map((row) => ({ id: row._id, contactId: row.contactId, occurredAt: row.submittedAt ?? row.createdAt, summary: `Legacy feedback ${row.status}`, data: { status: row.status, rating: row.rating } }));
    } else if (args.source === "retentionReminders") {
      const page = await ctx.db.query("retentionReminders").withIndex("by_place_contact_created", (q) => q.eq("placeId", args.placeId).eq("contactId", args.contactId)).paginate(args.paginationOpts);
      continueCursor = page.continueCursor; isDone = page.isDone;
      rows = page.page.map((row) => ({ id: row._id, contactId: row.contactId, occurredAt: row.createdAt, summary: `Legacy reminder ${row.status}`, data: { status: row.status, dueAt: row.dueAt } }));
    } else {
      const page = await ctx.db.query("customerServiceCases").withIndex("by_place_contact_created", (q) => q.eq("placeId", args.placeId).eq("contactId", args.contactId)).paginate(args.paginationOpts);
      continueCursor = page.continueCursor; isDone = page.isDone;
      rows = page.page.map((row) => ({ id: row._id, contactId: row.contactId, occurredAt: row.createdAt, summary: `Legacy service case ${row.status}`, data: { status: row.status, priority: row.priority } }));
    }

    let created = 0;
    for (const row of rows) {
      if (row.contactId !== args.contactId) continue;
      const sourceKey = `legacy:${args.source}:${row.id}`;
      const existing = await ctx.db
        .query("auditEvents")
        .withIndex("by_place_source", (q) =>
          q.eq("placeId", args.placeId).eq("sourceKey", sourceKey)
        )
        .first();
      if (existing) continue;
      await recordEvent(ctx, {
        placeId: args.placeId,
        contactId: args.contactId,
        sourceKey,
        actor: null,
        entityTable: args.source,
        entityId: row.id,
        action: `passport.legacy.${args.source}.imported`,
        summary: row.summary,
        data: row.data,
        occurredAt: row.occurredAt,
      });
      created += 1;
    }
    return { created, continueCursor, isDone };
  },
});
