import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMembership, AuthorizationError, roleHasPermission } from "./permissions";
import { recordEvent } from "./audit";
import { queueNotification } from "./marketplace";
import { recordJobAssetCloseouts } from "./passportCloseout";
import {
  assetCloseoutArg,
  type AssetCloseoutInput,
  type CloseoutResult,
} from "./passportCloseoutArgs";
import { scheduleCompletionFollowups } from "./retention";

// Authorized field-service, quote-version, and invoice surface (Task Group 04).
// Operates on the existing `jobs`, `quotes`, `payments` tables plus the new
// `invoices` table. Money is always integer minor units and server-calculated.

// ---------------------------------------------------------------------------
// Job status machine (mirrors marketplace guard; forward-only + cancel)
// ---------------------------------------------------------------------------

const JOB_STATUS_ORDER = [
  "assigned",
  "accepted",
  "on_the_way",
  "arrived",
  "working",
  "completed",
] as const;

type JobStatus = Doc<"jobs">["status"];

function assertJobTransition(current: JobStatus, next: JobStatus) {
  if (current === next) return;
  if (next === "cancelled") {
    if (current === "completed") throw new ConvexError({ code: "INVALID", message: "A completed job cannot be cancelled." });
    return;
  }
  if (current === "completed" || current === "cancelled") {
    throw new ConvexError({ code: "INVALID", message: `Job is already ${current}.` });
  }
  const ci = JOB_STATUS_ORDER.indexOf(current as never);
  const ni = JOB_STATUS_ORDER.indexOf(next as never);
  if (ni === -1) throw new ConvexError({ code: "INVALID", message: `Unknown job status: ${next}.` });
  if (ni < ci) throw new ConvexError({ code: "INVALID", message: `Cannot move job from ${current} back to ${next}.` });
}

async function loadWorkspaceJob(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  jobId: Id<"jobs">
): Promise<Doc<"jobs">> {
  const job = await ctx.db.get(jobId);
  if (!job || job.placeId !== placeId) throw new AuthorizationError("FORBIDDEN");
  return job;
}

export async function requireJobAccess(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  jobId: Id<"jobs">,
  permission: "jobs.read" | "jobs.field"
): Promise<{ job: Doc<"jobs">; actor: Awaited<ReturnType<typeof requireMembership>> }> {
  const actor = await requireMembership(ctx as MutationCtx, placeId, permission);
  const job = await loadWorkspaceJob(ctx, placeId, jobId);
  if (actor.role === "technician") {
    const profile = await ctx.db
      .query("technicians")
      .withIndex("by_user_place", (q) =>
        q.eq("userId", actor.user._id).eq("placeId", placeId)
      )
      .first();
    if (!profile || job.technicianId !== profile._id) {
      throw new AuthorizationError("FORBIDDEN");
    }
  }
  return { job, actor };
}

// ---------------------------------------------------------------------------
// Technician "today" + job detail reads
// ---------------------------------------------------------------------------

export const getJobDetail = query({
  args: { placeId: v.id("places"), jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const { job } = await requireJobAccess(ctx, args.placeId, args.jobId, "jobs.read");
    const booking = await ctx.db.get(job.bookingId);
    const quote = job.quoteId ? await ctx.db.get(job.quoteId) : null;
    const invoices = await ctx.db
      .query("invoices")
      .withIndex("by_booking", (q) => q.eq("bookingId", job.bookingId))
      .collect();
    const timeline = await ctx.db
      .query("auditEvents")
      .withIndex("by_entity", (q) => q.eq("entityTable", "jobs").eq("entityId", args.jobId))
      .collect();
    return { job, booking, quote, invoices, timeline: timeline.sort((a, b) => a.createdAt - b.createdAt) };
  },
});

// In-flight job statuses shown on a technician's "today" board. Deliberately
// excludes the two terminal statuses ("completed", "cancelled"), which make up
// the bulk of a place's job history over time.
const JOB_STATUS_IS_ACTIVE: Record<Doc<"jobs">["status"], boolean> = {
  assigned: true,
  accepted: true,
  on_the_way: true,
  arrived: true,
  working: true,
  completed: false,
  cancelled: false,
};
const ACTIVE_JOB_STATUSES = (
  Object.entries(JOB_STATUS_IS_ACTIVE) as Array<
    [Doc<"jobs">["status"], boolean]
  >
)
  .filter(([, isActive]) => isActive)
  .map(([status]) => status);
const MAX_ACTIVE_JOBS_PER_STATUS = 200;

export const listTechnicianJobs = query({
  args: { placeId: v.id("places"), technicianId: v.optional(v.id("technicians")) },
  handler: async (ctx, args) => {
    const actor = await requireMembership(ctx, args.placeId, "jobs.read");
    let technicianId = args.technicianId;
    if (actor.role === "technician") {
      const profile = await ctx.db
        .query("technicians")
        .withIndex("by_user_place", (q) =>
          q.eq("userId", actor.user._id).eq("placeId", args.placeId)
        )
        .first();
      if (!profile || (technicianId && technicianId !== profile._id)) {
        throw new AuthorizationError("FORBIDDEN");
      }
      technicianId = profile._id;
    }
    // Read each in-flight status bucket via the (placeId, status) index
    // instead of collecting every job the place has ever had and discarding
    // completed/cancelled rows in memory — the historical job count is
    // unbounded, but the in-flight set at any moment is small.
    const activeByStatus = await Promise.all(
      ACTIVE_JOB_STATUSES.map((status) => {
        if (technicianId) {
          return ctx.db
            .query("jobs")
            .withIndex("by_technician_status", (q) =>
              q.eq("technicianId", technicianId).eq("status", status)
            )
            .order("desc")
            .take(MAX_ACTIVE_JOBS_PER_STATUS);
        }
        return ctx.db
          .query("jobs")
          .withIndex("by_place_status", (q) =>
            q.eq("placeId", args.placeId).eq("status", status)
          )
          .order("desc")
          .take(MAX_ACTIVE_JOBS_PER_STATUS);
      })
    );
    const active = activeByStatus
      .flat()
      .filter((j) => j.placeId === args.placeId)
      .sort((a, b) => b.assignedAt - a.assignedAt);
    return Promise.all(
      active.map(async (job) => ({
        job,
        booking: await ctx.db.get(job.bookingId),
      }))
    );
  },
});

// ---------------------------------------------------------------------------
// Field updates
// ---------------------------------------------------------------------------

export const transitionJob = mutation({
  args: {
    placeId: v.id("places"),
    jobId: v.id("jobs"),
    status: v.union(
      v.literal("assigned"),
      v.literal("accepted"),
      v.literal("on_the_way"),
      v.literal("arrived"),
      v.literal("working"),
      v.literal("cancelled")
    ),
    etaMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { job, actor: { user } } = await requireJobAccess(ctx, args.placeId, args.jobId, "jobs.field");
    assertJobTransition(job.status, args.status);

    const patch: Partial<Doc<"jobs">> = { status: args.status };
    if (typeof args.etaMinutes === "number") patch.etaMinutes = args.etaMinutes;
    if (args.status === "arrived" && !job.checkInAt) patch.checkInAt = Date.now();
    await ctx.db.patch(args.jobId, patch);

    // En-route notice once, only on the transition into on_the_way.
    if (args.status === "on_the_way" && job.status !== "on_the_way") {
      const booking = await ctx.db.get(job.bookingId);
      if (booking) {
        const eta = typeof (patch.etaMinutes ?? job.etaMinutes) === "number"
          ? ` (about ${patch.etaMinutes ?? job.etaMinutes} min away)`
          : "";
        await queueNotification(ctx, {
          placeId: booking.placeId,
          bookingId: booking._id,
          contactId: booking.contactId,
          type: "en_route",
          channel: booking.contactChannel,
          scheduledAt: Date.now(),
          message: `Your technician ${job.technicianName ?? "team"} is on the way${eta}.`,
        });
      }
    }

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "jobs",
      entityId: args.jobId,
      action: "job.status_changed",
      summary: `Job ${job.status} → ${args.status}`,
      data: { from: job.status, to: args.status },
    });
    return args.jobId;
  },
});

export const saveJobProgress = mutation({
  args: {
    placeId: v.id("places"),
    jobId: v.id("jobs"),
    diagnosis: v.optional(v.string()),
    internalNotes: v.optional(v.string()),
    customerNotes: v.optional(v.string()),
    materials: v.optional(v.array(v.string())),
    checklistDone: v.optional(v.array(v.number())),
    beforePhotoUrl: v.optional(v.string()),
    afterPhotoUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { job, actor: { user } } = await requireJobAccess(ctx, args.placeId, args.jobId, "jobs.field");
    if (job.status === "completed" || job.status === "cancelled") {
      throw new ConvexError({ code: "INVALID", message: `Cannot edit a ${job.status} job.` });
    }
    const patch: Partial<Doc<"jobs">> = {};
    if (args.diagnosis !== undefined) patch.diagnosis = args.diagnosis.trim();
    if (args.internalNotes !== undefined) patch.internalNotes = args.internalNotes.trim();
    if (args.customerNotes !== undefined) patch.customerNotes = args.customerNotes.trim();
    if (args.materials !== undefined) patch.materials = args.materials;
    if (args.checklistDone !== undefined) {
      // Only keep valid, unique, in-range indexes.
      const valid = Array.from(new Set(args.checklistDone)).filter(
        (i) => Number.isInteger(i) && i >= 0 && i < job.checklist.length
      );
      patch.checklistDone = valid;
    }
    if (args.beforePhotoUrl) patch.beforePhotos = [...job.beforePhotos, args.beforePhotoUrl];
    if (args.afterPhotoUrl) patch.afterPhotos = [...job.afterPhotos, args.afterPhotoUrl];

    await ctx.db.patch(args.jobId, patch);
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "jobs",
      entityId: args.jobId,
      action: "job.progress_saved",
      summary: "Job progress updated",
      data: {
        addedBeforePhoto: !!args.beforePhotoUrl,
        addedAfterPhoto: !!args.afterPhotoUrl,
        checklistDone: patch.checklistDone,
      },
    });
    return args.jobId;
  },
});

// Completion gate: before + after photos, every checklist item done, and a
// completion summary. A permitted actor (override.complete) may bypass with an
// audited reason. Triggers idempotent retention follow-up scheduling.
export const completeJob = mutation({
  args: {
    placeId: v.id("places"),
    jobId: v.id("jobs"),
    completionSummary: v.string(),
    warrantyNote: v.optional(v.string()),
    override: v.optional(v.boolean()),
    overrideReason: v.optional(v.string()),
    // Passport closeout (Phase 2): serviced assets recorded atomically with
    // the completion. Optional so non-Passport merchants are unaffected.
    assetCloseouts: v.optional(v.array(assetCloseoutArg)),
  },
  handler: async (ctx, args) => {
    const { job, actor: { user, role } } = await requireJobAccess(ctx, args.placeId, args.jobId, "jobs.field");
    if (job.status === "completed") {
      return { jobId: args.jobId, alreadyCompleted: true };
    }
    if (job.status === "cancelled") {
      throw new ConvexError({ code: "INVALID", message: "A cancelled job cannot be completed." });
    }

    const summary = args.completionSummary.trim();
    const missing: string[] = [];
    if (job.beforePhotos.length === 0) missing.push("before photo");
    if (job.afterPhotos.length === 0) missing.push("after photo");
    const done = new Set(job.checklistDone ?? []);
    const checklistComplete = job.checklist.every((_, i) => done.has(i));
    if (job.checklist.length > 0 && !checklistComplete) missing.push("checklist");
    if (!summary) missing.push("completion summary");

    const now = Date.now();
    const patch: Partial<Doc<"jobs">> = {
      status: "completed",
      completedAt: now,
      completionSummary: summary || "(override: no summary)",
      warrantyNote: args.warrantyNote?.trim(),
      customerSignoff: true,
    };

    if (missing.length > 0) {
      // Gate not satisfied — only a permitted override may proceed.
      if (!args.override) {
        throw new ConvexError({
          code: "INCOMPLETE",
          message: `Cannot complete: missing ${missing.join(", ")}.`,
        });
      }
      if (!roleHasPermission(role, "override.complete")) {
        throw new AuthorizationError("FORBIDDEN");
      }
      const reason = args.overrideReason?.trim();
      if (!reason) {
        throw new ConvexError({ code: "INVALID", message: "An override reason is required." });
      }
      patch.completionOverrideReason = reason;
      patch.completionOverrideByUserId = user._id;
    }

    await ctx.db.patch(args.jobId, patch);
    const booking = await ctx.db.get(job.bookingId);
    if (booking) {
      await ctx.db.patch(booking._id, { status: "completed" });
    }

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "jobs",
      entityId: args.jobId,
      action: patch.completionOverrideReason ? "job.completed_override" : "job.completed",
      summary: patch.completionOverrideReason
        ? `Job completed with override: ${patch.completionOverrideReason}`
        : "Job completed",
      data: { missing, override: !!patch.completionOverrideReason },
    });

    // Idempotent retention follow-up (safe if completion is reprocessed).
    let retention = { scheduled: false, suppressed: false, deduped: false };
    let passport: CloseoutResult | null = null;
    if (booking) {
      retention = await scheduleCompletionFollowups(ctx, booking, job._id);
      // Passport closeout runs in the same transaction as the completion, so
      // an invalid closeout rolls the whole completion back.
      if (args.assetCloseouts && args.assetCloseouts.length > 0) {
        const place = await ctx.db.get(args.placeId);
        const completedJob = await ctx.db.get(args.jobId);
        if (place && completedJob) {
          passport = await recordJobAssetCloseouts(ctx, {
            place,
            booking,
            job: completedJob,
            closeouts: args.assetCloseouts as AssetCloseoutInput[],
            actor: { userId: user._id, user },
          });
        }
      }
    }

    return {
      jobId: args.jobId,
      override: !!patch.completionOverrideReason,
      retention,
      passport,
    };
  },
});

// ---------------------------------------------------------------------------
// Quote versions + approval evidence
// ---------------------------------------------------------------------------

function normalizeLineItems(
  lineItems: Array<{ label: string; qty: number; unitPrice: number }>
) {
  const cleaned = lineItems
    .filter((l) => l.label.trim().length > 0)
    .map((l) => {
      const qty = Math.max(0, Math.round(l.qty));
      const unitPrice = Math.max(0, Math.round(l.unitPrice));
      return { label: l.label.trim(), qty, unitPrice, total: qty * unitPrice };
    });
  if (cleaned.length === 0) {
    throw new ConvexError({ code: "INVALID", message: "A quote needs at least one line item." });
  }
  return cleaned;
}

// Issue a new version of a quote. The prior version is superseded (marked
// expired + linked) so its approval no longer applies — the customer must
// approve the new version. Server-calculated integer totals.
export const createQuoteVersion = mutation({
  args: {
    placeId: v.id("places"),
    supersedesQuoteId: v.optional(v.id("quotes")),
    leadId: v.optional(v.id("leads")),
    contactId: v.optional(v.id("contacts")),
    itemId: v.optional(v.id("items")),
    title: v.string(),
    lineItems: v.array(
      v.object({ label: v.string(), qty: v.number(), unitPrice: v.number() })
    ),
    discount: v.optional(v.number()),
    validDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "finance.manage");
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;

    if (args.leadId) {
      const lead = await ctx.db.get(args.leadId);
      if (!lead || lead.placeId !== args.placeId) throw new AuthorizationError("FORBIDDEN");
    }
    if (args.itemId) {
      const item = await ctx.db.get(args.itemId);
      if (!item || item.placeId !== args.placeId) throw new AuthorizationError("FORBIDDEN");
    }

    let prior: Doc<"quotes"> | null = null;
    if (args.supersedesQuoteId) {
      prior = await ctx.db.get(args.supersedesQuoteId);
      if (!prior || prior.placeId !== args.placeId) throw new AuthorizationError("FORBIDDEN");
      if (prior.supersededByQuoteId) {
        throw new ConvexError({ code: "INVALID", message: "This quote was already superseded." });
      }
    }

    const lineItems = normalizeLineItems(args.lineItems);
    const discount = Math.max(0, Math.round(args.discount ?? 0));
    const subtotal = lineItems.reduce((s, l) => s + l.total, 0);
    const total = Math.max(0, subtotal - discount);
    const validDays = args.validDays && args.validDays > 0 ? args.validDays : 7;
    const version = (prior?.version ?? 0) + 1;

    const quoteId = await ctx.db.insert("quotes", {
      placeId: args.placeId,
      leadId: args.leadId ?? prior?.leadId,
      contactId: args.contactId ?? prior?.contactId,
      itemId: args.itemId ?? prior?.itemId,
      title: args.title.trim() || prior?.title || "Quote",
      lineItems,
      discount: discount || undefined,
      subtotal,
      total,
      currency: prior?.currency ?? "THB",
      status: "sent",
      validUntil: now + validDays * day,
      token: `quote_${now.toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
      version,
      supersedesQuoteId: prior?._id,
      createdAt: now,
      updatedAt: now,
    });

    if (prior) {
      await ctx.db.patch(prior._id, {
        supersededByQuoteId: quoteId,
        supersededAt: now,
        // A superseded quote is no longer actionable unless it was already
        // converted (it produced a booking); leave converted as-is.
        status: prior.status === "converted" ? "converted" : "expired",
        updatedAt: now,
      });
    }

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "quotes",
      entityId: quoteId,
      action: "quote.version_created",
      summary: `Quote v${version} issued (${total} ${prior?.currency ?? "THB"})`,
      data: { version, supersedesQuoteId: prior?._id, total },
    });

    return { quoteId, version, total };
  },
});

// ---------------------------------------------------------------------------
// Invoices — unique numbering + idempotent issuance + void
// ---------------------------------------------------------------------------

async function nextInvoiceSequence(
  ctx: MutationCtx,
  placeId: Id<"places">
): Promise<number> {
  // Correctness-critical: this backs the unique per-place invoice number, so
  // it must see the true max sequence (an arbitrary `take` truncation could
  // silently reuse a number). The (placeId, sequence) index ordered
  // descending makes that an O(1) read instead of collecting every invoice
  // the place has ever issued.
  const last = await ctx.db
    .query("invoices")
    .withIndex("by_place_sequence", (q) => q.eq("placeId", placeId))
    .order("desc")
    .first();
  return (last?.sequence ?? 0) + 1;
}

export const issueInvoice = mutation({
  args: {
    placeId: v.id("places"),
    bookingId: v.optional(v.id("bookings")),
    jobId: v.optional(v.id("jobs")),
    quoteId: v.optional(v.id("quotes")),
    lineItems: v.optional(
      v.array(v.object({ label: v.string(), qty: v.number(), unitPrice: v.number() }))
    ),
    discount: v.optional(v.number()),
    taxRate: v.optional(v.number()),
    idempotencyKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "finance.manage");

    // Idempotency: a retried issue returns the original invoice, never a
    // second number.
    const idempotencyKey = args.idempotencyKey?.trim() || undefined;
    if (idempotencyKey) {
      const existing = await ctx.db
        .query("invoices")
        .withIndex("by_idempotency", (q) =>
          q.eq("placeId", args.placeId).eq("idempotencyKey", idempotencyKey)
        )
        .first();
      if (existing) return { invoiceId: existing._id, number: existing.number, deduped: true };
    }

    const booking = args.bookingId ? await ctx.db.get(args.bookingId) : null;
    if (booking && booking.placeId !== args.placeId) throw new AuthorizationError("FORBIDDEN");
    const quote = args.quoteId ? await ctx.db.get(args.quoteId) : null;
    if (quote && quote.placeId !== args.placeId) throw new AuthorizationError("FORBIDDEN");
    const job = args.jobId ? await ctx.db.get(args.jobId) : null;
    if (args.jobId && (!job || job.placeId !== args.placeId)) {
      throw new AuthorizationError("FORBIDDEN");
    }
    if (job && args.bookingId && job.bookingId !== args.bookingId) {
      throw new ConvexError({ code: "INVALID", message: "Job does not belong to this booking." });
    }
    if (job && args.quoteId && job.quoteId && job.quoteId !== args.quoteId) {
      throw new ConvexError({ code: "INVALID", message: "Quote does not belong to this job." });
    }

    // Resolve billed lines: explicit > quote snapshot > booking total.
    let lineItems: Array<{ label: string; qty: number; unitPrice: number; total: number }>;
    let currency = "THB";
    if (args.lineItems && args.lineItems.length > 0) {
      lineItems = normalizeLineItems(args.lineItems);
    } else if (quote) {
      lineItems = quote.lineItems.map((l) => ({ ...l }));
      currency = quote.currency;
    } else if (booking) {
      lineItems = [
        { label: booking.inputSummary || "Service", qty: 1, unitPrice: Math.round(booking.priceTotal), total: Math.round(booking.priceTotal) },
      ];
      currency = booking.currency;
    } else {
      throw new ConvexError({ code: "INVALID", message: "Provide line items, a quote, or a booking to invoice." });
    }

    const discount = Math.max(0, Math.round(args.discount ?? (quote?.discount ?? 0)));
    const subtotal = lineItems.reduce((s, l) => s + l.total, 0);
    const taxRate = args.taxRate && args.taxRate > 0 ? args.taxRate : 0;
    if (taxRate > 1) {
      throw new ConvexError({ code: "INVALID", message: "Tax rate must be expressed as a decimal between 0 and 1." });
    }
    const taxable = Math.max(0, subtotal - discount);
    const taxAmount = Math.round(taxable * taxRate);
    const total = taxable + taxAmount;

    const now = Date.now();
    const sequence = await nextInvoiceSequence(ctx, args.placeId);
    const number = `INV-${args.placeId.slice(-4).toUpperCase()}-${String(sequence).padStart(5, "0")}`;

    const invoiceId = await ctx.db.insert("invoices", {
      placeId: args.placeId,
      bookingId: args.bookingId,
      jobId: args.jobId,
      quoteId: args.quoteId,
      contactId: booking?.contactId ?? quote?.contactId,
      number,
      sequence,
      status: "issued",
      lineItems,
      subtotal,
      discount: discount || undefined,
      taxRate: taxRate || undefined,
      taxAmount,
      total,
      currency,
      idempotencyKey,
      issuedByUserId: user._id,
      issuedAt: now,
      createdAt: now,
    });

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "invoices",
      entityId: invoiceId,
      action: "invoice.issued",
      summary: `Invoice ${number} issued (${currency} ${total})`,
      data: { number, total, quoteId: args.quoteId, bookingId: args.bookingId },
    });

    return { invoiceId, number, total, deduped: false };
  },
});

export const voidInvoice = mutation({
  args: { placeId: v.id("places"), invoiceId: v.id("invoices"), reason: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "finance.manage");
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice || invoice.placeId !== args.placeId) throw new AuthorizationError("FORBIDDEN");
    if (invoice.status === "paid") {
      throw new ConvexError({ code: "INVALID", message: "A paid invoice cannot be voided; issue a credit instead." });
    }
    if (invoice.status === "void") return args.invoiceId;
    const reason = args.reason.trim();
    if (!reason) throw new ConvexError({ code: "INVALID", message: "A void reason is required." });
    const now = Date.now();
    await ctx.db.patch(args.invoiceId, {
      status: "void",
      voidReason: reason,
      voidedByUserId: user._id,
      voidedAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "invoices",
      entityId: args.invoiceId,
      action: "invoice.voided",
      summary: `Invoice ${invoice.number} voided — ${reason}`,
      data: { reason },
    });
    return args.invoiceId;
  },
});

export const listInvoices = query({
  args: { placeId: v.id("places"), bookingId: v.optional(v.id("bookings")) },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "finance.manage");
    const rows = args.bookingId
      ? await ctx.db
          .query("invoices")
          .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId!))
          .collect()
      : await ctx.db
          .query("invoices")
          .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
          .collect();
    return rows
      .filter((r) => r.placeId === args.placeId)
      .sort((a, b) => b.sequence - a.sequence);
  },
});

// Authorized manual payment recording. Requires the job/booking to be
// completed; idempotent per booking (a second call returns the existing paid
// payment). Optionally settles an invoice.
export const recordManualPayment = mutation({
  args: {
    placeId: v.id("places"),
    bookingId: v.id("bookings"),
    invoiceId: v.optional(v.id("invoices")),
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
    const { user } = await requireMembership(ctx, args.placeId, "finance.manage");
    const booking = await ctx.db.get(args.bookingId);
    if (!booking || booking.placeId !== args.placeId) throw new AuthorizationError("FORBIDDEN");
    if (booking.status !== "completed") {
      throw new ConvexError({ code: "INVALID", message: "Cannot collect payment before the job is completed." });
    }
    const now = Date.now();

    const job = args.jobId ? await ctx.db.get(args.jobId) : null;
    if (args.jobId && (!job || job.placeId !== args.placeId || job.bookingId !== args.bookingId)) {
      throw new AuthorizationError("FORBIDDEN");
    }
    const invoice = args.invoiceId ? await ctx.db.get(args.invoiceId) : null;
    if (
      args.invoiceId &&
      (!invoice ||
        invoice.placeId !== args.placeId ||
        (invoice.bookingId && invoice.bookingId !== args.bookingId))
    ) {
      throw new AuthorizationError("FORBIDDEN");
    }

    // Scoped to one booking via the index first; a booking accumulates at
    // most a handful of payment attempts, so filtering that tiny set by
    // status in memory does not warrant its own compound index.
    const existingPaid = await ctx.db
      .query("payments")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .filter((q) => q.eq(q.field("status"), "paid"))
      .first();
    if (existingPaid) {
      return { paymentId: existingPaid._id, deduped: true };
    }

    const amount = Math.round(args.amount ?? invoice?.total ?? booking.priceTotal);
    if (amount <= 0) {
      throw new ConvexError({ code: "INVALID", message: "Payment amount must be greater than zero." });
    }
    if (invoice && amount !== invoice.total) {
      throw new ConvexError({
        code: "INVALID",
        message: "Payment amount must equal the invoice total before the invoice can be marked paid.",
      });
    }
    const paymentId = await ctx.db.insert("payments", {
      placeId: booking.placeId,
      bookingId: args.bookingId,
      jobId: args.jobId,
      contactId: booking.contactId,
      method: args.method,
      amount,
      currency: booking.currency,
      status: "paid",
      receiptNo: `RCPT-${now}`,
      taxInvoiceRequested: args.taxInvoiceRequested,
      paidAt: now,
      createdAt: now,
    });

    if (args.invoiceId && invoice) {
      if (invoice.status === "issued") {
        await ctx.db.patch(args.invoiceId, { status: "paid", paidAt: now });
      }
    }

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "payments",
      entityId: paymentId,
      action: "payment.recorded",
      summary: `Payment recorded (${booking.currency} ${amount}, ${args.method})`,
      data: { method: args.method, amount, invoiceId: args.invoiceId },
    });

    return { paymentId, deduped: false };
  },
});
