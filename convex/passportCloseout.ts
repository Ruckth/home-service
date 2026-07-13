import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordEvent } from "./audit";
import {
  isCustomerCarePassportEnabled,
  resolveCustomerCarePassportSettings,
} from "./customerCarePassport";
import { requireUnauthenticatedOpsEnabled } from "./demoOps";
import { requireJobAccess } from "./fieldService";
import {
  assetCloseoutArg,
  type AssetCloseoutInput,
  type CloseoutResult,
} from "./passportCloseoutArgs";
import { AuthorizationError, requireMembership } from "./permissions";

export { assetCloseoutArg, type AssetCloseoutInput, type CloseoutResult };

// Phase 2: technician closeout → immutable asset service events (+ draft care
// plans). The closeout runs inside the same mutation as job completion, so a
// failed closeout rolls the completion back and a retried completion re-runs
// through stable dedupe keys instead of duplicating events or plans.

type CloseoutActor = {
  userId?: Id<"users">;
  technicianId?: Id<"technicians">;
  user?: Doc<"users"> | null;
};

// Deterministic cohort assignment (Phase 0 contract): FNV-1a over the stable
// assignment key so a retry or reprocess can never flip a customer's cohort.
export function computeExperimentPath(
  allocationPercent: number,
  assignmentKey: string
): "treatment" | "control" {
  let hash = 0x811c9dc5;
  for (let i = 0; i < assignmentKey.length; i++) {
    hash ^= assignmentKey.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const bucket = (hash >>> 0) % 100;
  return bucket < allocationPercent ? "treatment" : "control";
}

function addMonthsUtc(timestamp: number, months: number): number {
  const date = new Date(timestamp);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.getTime();
}

// Default cadence table from the plan. Returns null when the category/work has
// no automatic plan (e.g. an emergency fixture repair with no warranty date) so
// the caller records "no automatic plan" instead of inventing a reminder.
export function defaultCareDue(input: {
  category: Doc<"serviceAssets">["category"];
  serviceType: string;
  warrantyEndsAt?: number;
  completedAt: number;
}): { dueAt: number; basis: string } | null {
  if (input.category === "hvac_ac_unit") {
    const isCleaning = /clean|ล้าง/i.test(input.serviceType);
    return {
      dueAt: addMonthsUtc(input.completedAt, isCleaning ? 6 : 12),
      basis: isCleaning ? "ac_clean_6_months" : "hvac_check_12_months",
    };
  }
  if (input.warrantyEndsAt && input.warrantyEndsAt > input.completedAt) {
    return { dueAt: input.warrantyEndsAt, basis: "warranty_inspection" };
  }
  if (input.category === "plumbing_system") {
    return {
      dueAt: addMonthsUtc(input.completedAt, 12),
      basis: "plumbing_maintenance_12_months",
    };
  }
  // plumbing_fixture repair without a warranty date: no automatic plan.
  return null;
}

function requiredText(value: string, label: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new ConvexError({ code: "INVALID", message: `${label} is required.` });
  }
  return trimmed;
}

async function findEventByDedupe(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  dedupeKey: string
) {
  return ctx.db
    .query("assetServiceEvents")
    .withIndex("by_place_dedupe", (q) =>
      q.eq("placeId", placeId).eq("dedupeKey", dedupeKey)
    )
    .first();
}

async function findCarePlanByDedupe(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  dedupeKey: string
) {
  return ctx.db
    .query("assetCarePlans")
    .withIndex("by_place_dedupe", (q) =>
      q.eq("placeId", placeId).eq("dedupeKey", dedupeKey)
    )
    .first();
}

// Resolve the property a closeout attaches to, in order of preference:
// explicit property → the contact's newest active property → a new property
// created from the booking snapshot (idempotent per booking via sourceKey).
async function resolveCloseoutProperty(
  ctx: MutationCtx,
  placeId: Id<"places">,
  contactId: Id<"contacts">,
  booking: Doc<"bookings">,
  explicitPropertyId: Id<"customerProperties"> | undefined,
  actor: CloseoutActor
): Promise<Doc<"customerProperties">> {
  if (explicitPropertyId) {
    const property = await ctx.db.get(explicitPropertyId);
    if (
      !property ||
      property.placeId !== placeId ||
      property.contactId !== contactId
    ) {
      throw new AuthorizationError("FORBIDDEN");
    }
    if (property.archivedAt) {
      throw new ConvexError({
        code: "INVALID",
        message: "Restore the property before attaching new service history.",
      });
    }
    return property;
  }

  const properties = await ctx.db
    .query("customerProperties")
    .withIndex("by_place_contact_created", (q) =>
      q.eq("placeId", placeId).eq("contactId", contactId)
    )
    .order("desc")
    .take(50);
  const active = properties.find((row) => !row.archivedAt);
  if (active) return active;

  // Idempotent auto-create from the booking snapshot: a retried completion
  // reuses the property recorded by the first run instead of inserting another.
  const sourceKey = `closeout-property:${booking._id}`;
  const priorEvent = await ctx.db
    .query("auditEvents")
    .withIndex("by_place_source", (q) =>
      q.eq("placeId", placeId).eq("sourceKey", sourceKey)
    )
    .first();
  if (priorEvent) {
    const prior = await ctx.db.get(
      priorEvent.entityId as Id<"customerProperties">
    );
    if (prior && prior.placeId === placeId && prior.contactId === contactId) {
      return prior;
    }
  }

  const now = Date.now();
  const propertyId = await ctx.db.insert("customerProperties", {
    placeId,
    contactId,
    label: "Service address (from booking)",
    confirmedAddress:
      booking.addressNotes?.trim() ||
      `Address pending confirmation (booking ${booking.scheduledDate})`,
    propertyType: "other",
    createdByUserId: actor.userId,
    updatedByUserId: actor.userId,
    createdAt: now,
    updatedAt: now,
  });
  await recordEvent(ctx, {
    placeId,
    contactId,
    propertyId,
    sourceKey,
    actor: actor.user ?? null,
    entityTable: "customerProperties",
    entityId: propertyId,
    action: "passport.property.created_from_closeout",
    summary: "Property auto-created from booking during technician closeout",
    data: { bookingId: booking._id, needsOfficeConfirmation: true },
  });
  const property = await ctx.db.get(propertyId);
  if (!property) throw new Error("Failed to create closeout property.");
  return property;
}

// Shared engine invoked from both completion paths (authorized fieldService
// and the demo ops console) inside the completion transaction. Every insert is
// guarded by a stable dedupe key, so re-running completion for the same job is
// a no-op rather than a duplicate history.
export async function recordJobAssetCloseouts(
  ctx: MutationCtx,
  args: {
    place: Doc<"places">;
    booking: Doc<"bookings">;
    job: Doc<"jobs">;
    closeouts: AssetCloseoutInput[];
    actor: CloseoutActor;
  }
): Promise<CloseoutResult> {
  const { place, booking, job, closeouts, actor } = args;
  const result: CloseoutResult = {
    recorded: 0,
    deduped: 0,
    carePlansDrafted: 0,
    skippedReason: null,
  };
  if (closeouts.length === 0) return result;

  const settings = await resolveCustomerCarePassportSettings(ctx, place._id);
  if (!settings.enabled) {
    result.skippedReason = "feature_disabled";
    return result;
  }
  const contactId = booking.contactId;
  if (!contactId) {
    result.skippedReason = "no_contact";
    return result;
  }

  const completedAt = job.completedAt ?? Date.now();

  for (const closeout of closeouts) {
    if (!!closeout.assetId === !!closeout.newAsset) {
      throw new ConvexError({
        code: "INVALID",
        message: "Each closeout entry needs exactly one of an existing asset or a new asset.",
      });
    }
    const serviceType = requiredText(closeout.serviceType, "Service type");

    let asset: Doc<"serviceAssets"> | null = null;
    let dedupeKey: string;
    if (closeout.assetId) {
      asset = await ctx.db.get(closeout.assetId);
      if (
        !asset ||
        asset.placeId !== place._id ||
        asset.contactId !== contactId
      ) {
        throw new AuthorizationError("FORBIDDEN");
      }
      dedupeKey = `closeout:${job._id}:${asset._id}`;
    } else {
      const newAsset = closeout.newAsset!;
      const displayName = requiredText(newAsset.displayName, "Asset name");
      const location = requiredText(newAsset.location, "Asset location");
      // Location is part of the identity so two same-named units in different
      // rooms captured on one job are distinct, while a retried completion
      // still dedupes exactly.
      dedupeKey = `closeout:${job._id}:new:${newAsset.category}:${displayName.toLowerCase()}:${location.toLowerCase()}`;
    }

    const existingEvent = await findEventByDedupe(ctx, place._id, dedupeKey);
    if (existingEvent) {
      result.deduped += 1;
      continue;
    }

    if (!asset) {
      const newAsset = closeout.newAsset!;
      const property = await resolveCloseoutProperty(
        ctx,
        place._id,
        contactId,
        booking,
        newAsset.propertyId,
        actor
      );
      const details =
        newAsset.details ?? ({ kind: newAsset.category } as Doc<"serviceAssets">["details"]);
      if (details.kind !== newAsset.category) {
        throw new ConvexError({
          code: "INVALID",
          message: "Asset details must match the selected category.",
        });
      }
      const now = Date.now();
      const assetId = await ctx.db.insert("serviceAssets", {
        placeId: place._id,
        propertyId: property._id,
        contactId,
        category: newAsset.category,
        displayName: requiredText(newAsset.displayName, "Asset name"),
        location: requiredText(newAsset.location, "Asset location"),
        status: "active",
        warrantyEndsAt: closeout.warrantyEndsAt,
        details,
        createdByUserId: actor.userId,
        updatedByUserId: actor.userId,
        createdAt: now,
        updatedAt: now,
      });
      asset = await ctx.db.get(assetId);
      if (!asset) throw new Error("Failed to create closeout asset.");
      await recordEvent(ctx, {
        placeId: place._id,
        contactId,
        propertyId: property._id,
        assetId,
        actor: actor.user ?? null,
        entityTable: "serviceAssets",
        entityId: assetId,
        action: "passport.asset.created_from_closeout",
        summary: `Asset added during closeout: ${asset.displayName}`,
        data: { jobId: job._id, bookingId: booking._id },
      });
    } else if (
      closeout.warrantyEndsAt &&
      closeout.warrantyEndsAt !== asset.warrantyEndsAt
    ) {
      await ctx.db.patch(asset._id, {
        warrantyEndsAt: closeout.warrantyEndsAt,
        updatedByUserId: actor.userId,
        updatedAt: Date.now(),
      });
    }

    // Photos reference the job's existing evidence; they are never re-uploaded.
    const eventId = await ctx.db.insert("assetServiceEvents", {
      placeId: place._id,
      contactId,
      propertyId: asset.propertyId,
      assetId: asset._id,
      bookingId: booking._id,
      jobId: job._id,
      serviceType,
      diagnosis: closeout.diagnosis?.trim() || job.diagnosis || undefined,
      workPerformed:
        closeout.workPerformed?.trim() ||
        job.completionSummary ||
        serviceType,
      materials: closeout.materials ?? job.materials,
      beforePhotoUrls: job.beforePhotos,
      afterPhotoUrls: job.afterPhotos,
      recommendation: closeout.recommendation?.trim() || undefined,
      actorUserId: actor.userId,
      actorTechnicianId: actor.technicianId ?? job.technicianId,
      dedupeKey,
      sourceTable: "jobs",
      sourceId: job._id,
      occurredAt: completedAt,
      createdAt: Date.now(),
    });
    result.recorded += 1;

    await recordEvent(ctx, {
      placeId: place._id,
      contactId,
      propertyId: asset.propertyId,
      assetId: asset._id,
      sourceKey: dedupeKey,
      actor: actor.user ?? null,
      entityTable: "assetServiceEvents",
      entityId: eventId,
      action: "passport.service_event.recorded",
      summary: `${serviceType} — ${asset.displayName}`,
      data: { jobId: job._id, bookingId: booking._id, nextCare: closeout.nextCare.choice },
      occurredAt: completedAt,
    });

    // Draft care plan from the explicit next-care choice. Drafts never message
    // anyone (Phase 3 activates scheduling); "no_follow_up" and a default with
    // no automatic cadence record the decision without creating a plan.
    let planned: { dueAt: number; basis: string } | null = null;
    if (closeout.nextCare.choice === "custom_date") {
      planned = { dueAt: closeout.nextCare.dueAt, basis: "custom_date" };
    } else if (closeout.nextCare.choice === "default") {
      planned = defaultCareDue({
        category: asset.category,
        serviceType,
        warrantyEndsAt: closeout.warrantyEndsAt ?? asset.warrantyEndsAt,
        completedAt,
      });
    }
    if (planned) {
      const planDedupeKey = `care:${dedupeKey}`;
      const existingPlan = await findCarePlanByDedupe(
        ctx,
        place._id,
        planDedupeKey
      );
      if (!existingPlan) {
        const assignmentKey = contactId ?? booking._id;
        const now = Date.now();
        const planId = await ctx.db.insert("assetCarePlans", {
          placeId: place._id,
          contactId,
          propertyId: asset.propertyId,
          assetId: asset._id,
          sourceServiceEventId: eventId,
          cadence:
            closeout.nextCare.choice === "custom_date"
              ? "custom_date"
              : "default",
          serviceLabel: serviceType,
          dueAt: planned.dueAt,
          status: "draft",
          experimentPath: computeExperimentPath(
            settings.treatmentAllocationPercent,
            assignmentKey
          ),
          assignmentKey,
          dedupeKey: planDedupeKey,
          createdByUserId: actor.userId,
          createdAt: now,
          updatedAt: now,
        });
        result.carePlansDrafted += 1;
        await recordEvent(ctx, {
          placeId: place._id,
          contactId,
          propertyId: asset.propertyId,
          assetId: asset._id,
          actor: actor.user ?? null,
          entityTable: "assetCarePlans",
          entityId: planId,
          action: "passport.care_plan.drafted",
          summary: `Care plan drafted for ${asset.displayName} (${planned.basis})`,
          data: { dueAt: planned.dueAt, basis: planned.basis, jobId: job._id },
        });
      }
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Technician job packet: property + asset history for the job's customer.
// Technician-safe by construction — no office notes, no financial totals.
// ---------------------------------------------------------------------------

const JOB_CONTEXT_ASSET_LIMIT = 25;
const JOB_CONTEXT_EVENTS_PER_ASSET = 3;

async function buildJobPassportContext(
  ctx: QueryCtx,
  placeId: Id<"places">,
  booking: Doc<"bookings">
) {
  const contactId = booking.contactId;
  if (!contactId) return { enabled: true, contact: null, properties: [] as never[] };

  const properties = await ctx.db
    .query("customerProperties")
    .withIndex("by_place_contact_created", (q) =>
      q.eq("placeId", placeId).eq("contactId", contactId)
    )
    .order("desc")
    .take(10);
  const activeProperties = properties.filter((row) => !row.archivedAt);

  const assets = await ctx.db
    .query("serviceAssets")
    .withIndex("by_place_contact_created", (q) =>
      q.eq("placeId", placeId).eq("contactId", contactId)
    )
    .order("desc")
    .take(JOB_CONTEXT_ASSET_LIMIT);

  const assetCards = await Promise.all(
    assets
      .filter((asset) => !asset.archivedAt)
      .map(async (asset) => {
        const events = await ctx.db
          .query("assetServiceEvents")
          .withIndex("by_asset_occurred", (q) => q.eq("assetId", asset._id))
          .order("desc")
          .take(JOB_CONTEXT_EVENTS_PER_ASSET);
        return {
          id: asset._id,
          propertyId: asset.propertyId,
          category: asset.category,
          displayName: asset.displayName,
          location: asset.location,
          status: asset.status,
          manufacturer: asset.manufacturer ?? null,
          model: asset.model ?? null,
          warrantyEndsAt: asset.warrantyEndsAt ?? null,
          details: asset.details,
          history: events.map((event) => ({
            id: event._id,
            serviceType: event.serviceType,
            workPerformed: event.workPerformed,
            diagnosis: event.diagnosis ?? null,
            materials: event.materials ?? null,
            recommendation: event.recommendation ?? null,
            beforePhotoUrls: event.beforePhotoUrls,
            afterPhotoUrls: event.afterPhotoUrls,
            occurredAt: event.occurredAt,
            amendmentOfEventId: event.amendmentOfEventId ?? null,
          })),
        };
      })
  );

  return {
    enabled: true,
    contact: { id: contactId },
    properties: activeProperties.map((property) => ({
      id: property._id,
      label: property.label,
      propertyType: property.propertyType,
      area: property.area ?? null,
      accessNotes: property.accessNotes ?? null,
      assets: assetCards.filter((asset) => asset.propertyId === property._id),
    })),
  };
}

export const getJobPassportContext = query({
  args: { placeId: v.id("places"), jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const { job } = await requireJobAccess(
      ctx,
      args.placeId,
      args.jobId,
      "jobs.read"
    );
    if (!(await isCustomerCarePassportEnabled(ctx, args.placeId))) {
      return { enabled: false as const, contact: null, properties: [] };
    }
    const booking = await ctx.db.get(job.bookingId);
    if (!booking || booking.placeId !== args.placeId) {
      throw new AuthorizationError("FORBIDDEN");
    }
    return buildJobPassportContext(ctx, args.placeId, booking);
  },
});

// Demo ops adapter for the unauthenticated technician console: same
// technician-safe shape, resolvable only when demo ops are enabled and the
// place has the Passport enabled.
export const getDemoJobPassportContext = query({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    requireUnauthenticatedOpsEnabled();
    const job = await ctx.db.get(args.jobId);
    if (!job) return null;
    if (!(await isCustomerCarePassportEnabled(ctx, job.placeId))) {
      return { enabled: false as const, contact: null, properties: [] };
    }
    const booking = await ctx.db.get(job.bookingId);
    if (!booking || booking.placeId !== job.placeId) return null;
    return buildJobPassportContext(ctx, job.placeId, booking);
  },
});

// ---------------------------------------------------------------------------
// Office amendments: corrections are append-only events pointing back at the
// original, never a rewrite of technician evidence.
// ---------------------------------------------------------------------------

export const amendAssetServiceEvent = mutation({
  args: {
    placeId: v.id("places"),
    eventId: v.id("assetServiceEvents"),
    reason: v.string(),
    serviceType: v.optional(v.string()),
    diagnosis: v.optional(v.string()),
    workPerformed: v.optional(v.string()),
    materials: v.optional(v.array(v.string())),
    recommendation: v.optional(v.string()),
    idempotencyKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(
      ctx,
      args.placeId,
      "passport.customer.write"
    );
    if (!(await isCustomerCarePassportEnabled(ctx, args.placeId))) {
      throw new ConvexError({
        code: "FEATURE_DISABLED",
        message: "Customer Care Passport is not enabled for this workspace.",
      });
    }
    const original = await ctx.db.get(args.eventId);
    if (!original || original.placeId !== args.placeId) {
      throw new AuthorizationError("FORBIDDEN");
    }
    const reason = requiredText(args.reason, "Amendment reason");

    const dedupeKey = args.idempotencyKey?.trim()
      ? `amend:${original._id}:${args.idempotencyKey.trim()}`
      : `amend:${original._id}:${Date.now()}`;
    const existing = await findEventByDedupe(ctx, args.placeId, dedupeKey);
    if (existing) return { eventId: existing._id, deduped: true };

    const now = Date.now();
    const amendmentId = await ctx.db.insert("assetServiceEvents", {
      placeId: original.placeId,
      contactId: original.contactId,
      propertyId: original.propertyId,
      assetId: original.assetId,
      bookingId: original.bookingId,
      jobId: original.jobId,
      paymentId: original.paymentId,
      serviceType: args.serviceType?.trim() || original.serviceType,
      diagnosis: args.diagnosis?.trim() ?? original.diagnosis,
      workPerformed: args.workPerformed?.trim() || original.workPerformed,
      materials: args.materials ?? original.materials,
      beforePhotoUrls: original.beforePhotoUrls,
      afterPhotoUrls: original.afterPhotoUrls,
      recommendation: args.recommendation?.trim() ?? original.recommendation,
      actorUserId: user._id,
      actorTechnicianId: original.actorTechnicianId,
      amendmentOfEventId: original._id,
      dedupeKey,
      sourceTable: original.sourceTable,
      sourceId: original.sourceId,
      occurredAt: original.occurredAt,
      createdAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      contactId: original.contactId,
      propertyId: original.propertyId,
      assetId: original.assetId,
      actor: user,
      entityTable: "assetServiceEvents",
      entityId: amendmentId,
      action: "passport.service_event.amended",
      summary: `Service event amended: ${reason}`,
      data: { originalEventId: original._id, reason },
    });
    return { eventId: amendmentId, deduped: false };
  },
});

// Office enrichment: attach an asset service event to an already-completed job
// (e.g. the technician missed the capture). Same dedupe identity as the
// in-completion path, so office + technician can never double-record one
// job/asset pair.
export const recordAssetServiceEventForJob = mutation({
  args: {
    placeId: v.id("places"),
    jobId: v.id("jobs"),
    closeout: assetCloseoutArg,
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(
      ctx,
      args.placeId,
      "passport.customer.write"
    );
    const job = await ctx.db.get(args.jobId);
    if (!job || job.placeId !== args.placeId) {
      throw new AuthorizationError("FORBIDDEN");
    }
    if (job.status !== "completed") {
      throw new ConvexError({
        code: "INVALID",
        message: "Asset history can only be recorded for a completed job.",
      });
    }
    const booking = await ctx.db.get(job.bookingId);
    if (!booking || booking.placeId !== args.placeId) {
      throw new AuthorizationError("FORBIDDEN");
    }
    const place = await ctx.db.get(args.placeId);
    if (!place) throw new AuthorizationError("FORBIDDEN");

    const result = await recordJobAssetCloseouts(ctx, {
      place,
      booking,
      job,
      closeouts: [args.closeout as AssetCloseoutInput],
      actor: { userId: user._id, user },
    });
    if (result.skippedReason === "feature_disabled") {
      throw new ConvexError({
        code: "FEATURE_DISABLED",
        message: "Customer Care Passport is not enabled for this workspace.",
      });
    }
    if (result.skippedReason === "no_contact") {
      throw new ConvexError({
        code: "INVALID",
        message: "This booking has no linked customer contact.",
      });
    }
    return result;
  },
});
