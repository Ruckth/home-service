import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { recordEvent, type AuditActor } from "./audit";
import { requireUnauthenticatedOpsEnabled } from "./demoOps";
import { AuthorizationError, requireMembership } from "./permissions";

// Phase 4: service recovery becomes accountable. Every recovery case gets an
// owner and a first-response deadline the moment it opens, the first human
// contact is recorded once, resolution requires an explicit code (optionally
// with a goodwill amount and the customer-visible note), and a 7-day outcome
// check follows every resolution.

const DAY = 24 * 60 * 60 * 1000;
const TZ_OFFSET_HOURS = 7; // Asia/Bangkok (pinned for the pilot)
const OUTCOME_CHECK_DELAY = 7 * DAY;
const QUEUE_LIMIT = 200;

export const RESOLUTION_CODES = [
  "apology",
  "redo_visit",
  "partial_refund",
  "full_refund",
  "goodwill_credit",
  "no_fault_found",
  "customer_unreachable",
  "escalated",
] as const;

const resolutionCodeArg = v.union(
  v.literal("apology"),
  v.literal("redo_visit"),
  v.literal("partial_refund"),
  v.literal("full_refund"),
  v.literal("goodwill_credit"),
  v.literal("no_fault_found"),
  v.literal("customer_unreachable"),
  v.literal("escalated")
);

const outcomeArg = v.union(
  v.literal("resolved"),
  v.literal("no_response"),
  v.literal("rebooked"),
  v.literal("refunded"),
  v.literal("escalated")
);

// First human contact is due within one business day. Thai home-service
// businesses commonly work Saturdays, so only Sunday is skipped.
export function nextBusinessDayDue(from: number): number {
  let due = from + DAY;
  const localDay = new Date(due + TZ_OFFSET_HOURS * 3_600_000).getUTCDay();
  if (localDay === 0) due += DAY;
  return due;
}

type Ctx = QueryCtx | MutationCtx;

// The workspace owner is the default accountable person for recovery; if no
// owner membership exists yet, any active member is better than nobody.
// Case creation itself never fails on a missing owner — a customer complaint
// must not be dropped because the merchant has not finished workspace setup —
// but unowned cases are surfaced by the queue counts and the reconciliation
// row `open_cases_without_owner`.
async function defaultCaseOwner(
  ctx: Ctx,
  placeId: Id<"places">
): Promise<Id<"users"> | undefined> {
  const memberships = await ctx.db
    .query("memberships")
    .withIndex("by_place", (q) => q.eq("placeId", placeId))
    .collect();
  const active = memberships.filter((m) => m.status === "active");
  const owner = active.find((m) => m.role === "owner");
  const fallback = active.find((m) => m.role === "dispatcher") ?? active[0];
  return (owner ?? fallback)?.userId;
}

// Shared case-opening path used by every negative-feedback entry point, so a
// case is never created without an owner and a response deadline.
export async function openRecoveryCase(
  ctx: MutationCtx,
  args: {
    placeId: Id<"places">;
    contactId?: Id<"contacts">;
    bookingId?: Id<"bookings">;
    reviewId?: Id<"reviews">;
    type: Doc<"customerServiceCases">["type"];
    priority: Doc<"customerServiceCases">["priority"];
    summary: string;
    actor: AuditActor;
  }
): Promise<Id<"customerServiceCases">> {
  const now = Date.now();
  const ownerUserId = await defaultCaseOwner(ctx, args.placeId);
  const caseId = await ctx.db.insert("customerServiceCases", {
    placeId: args.placeId,
    contactId: args.contactId,
    bookingId: args.bookingId,
    reviewId: args.reviewId,
    type: args.type,
    priority: args.priority,
    status: "open",
    summary: args.summary,
    ownerUserId,
    assignedAt: ownerUserId ? now : undefined,
    responseDueAt: nextBusinessDayDue(now),
    createdAt: now,
  });
  await recordEvent(ctx, {
    placeId: args.placeId,
    contactId: args.contactId,
    actor: args.actor,
    entityTable: "customerServiceCases",
    entityId: caseId,
    action: "recovery.opened",
    summary: args.summary,
    data: {
      bookingId: args.bookingId,
      ownerUserId: ownerUserId ?? null,
      responseDueAt: nextBusinessDayDue(now),
    },
  });
  return caseId;
}

// Review-eligibility gate: a booking with an open recovery case must never
// receive a public-review invitation.
export async function hasOpenRecoveryCaseForBooking(
  ctx: Ctx,
  bookingId: Id<"bookings">
): Promise<boolean> {
  const cases = await ctx.db
    .query("customerServiceCases")
    .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
    .collect();
  return cases.some((row) => row.status === "open");
}

async function loadWorkspaceCase(
  ctx: Ctx,
  placeId: Id<"places">,
  caseId: Id<"customerServiceCases">
): Promise<Doc<"customerServiceCases">> {
  const row = await ctx.db.get(caseId);
  if (!row || row.placeId !== placeId) throw new AuthorizationError("FORBIDDEN");
  return row;
}

// ---------------------------------------------------------------------------
// Core transitions (shared by the authorized and demo surfaces)
// ---------------------------------------------------------------------------

async function assignCore(
  ctx: MutationCtx,
  row: Doc<"customerServiceCases">,
  ownerUserId: Id<"users">,
  actor: AuditActor
) {
  if (row.status !== "open") {
    throw new ConvexError({ code: "INVALID", message: "Only an open case can be reassigned." });
  }
  const now = Date.now();
  await ctx.db.patch(row._id, { ownerUserId, assignedAt: now });
  await recordEvent(ctx, {
    placeId: row.placeId,
    contactId: row.contactId,
    actor,
    entityTable: "customerServiceCases",
    entityId: row._id,
    action: "recovery.assigned",
    summary: "Recovery case reassigned",
    data: { ownerUserId },
  });
}

async function respondCore(
  ctx: MutationCtx,
  row: Doc<"customerServiceCases">,
  actor: AuditActor,
  actorUserId?: Id<"users">,
  note?: string
) {
  if (row.status !== "open") {
    throw new ConvexError({ code: "INVALID", message: "Only an open case can record a response." });
  }
  if (row.firstRespondedAt) {
    return { firstRespondedAt: row.firstRespondedAt, deduped: true };
  }
  const now = Date.now();
  await ctx.db.patch(row._id, {
    firstRespondedAt: now,
    firstRespondedByUserId: actorUserId,
  });
  await recordEvent(ctx, {
    placeId: row.placeId,
    contactId: row.contactId,
    actor,
    entityTable: "customerServiceCases",
    entityId: row._id,
    action: "recovery.first_response",
    summary: `First human contact recorded${note ? `: ${note.trim()}` : ""}`,
    data: {
      withinSla: row.responseDueAt ? now <= row.responseDueAt : null,
      responseDueAt: row.responseDueAt ?? null,
    },
  });
  return { firstRespondedAt: now, deduped: false };
}

async function resolveCore(
  ctx: MutationCtx,
  row: Doc<"customerServiceCases">,
  args: {
    resolutionCode: Doc<"customerServiceCases">["resolutionCode"];
    goodwillAmount?: number;
    followUpNote?: string;
  },
  actor: AuditActor,
  actorUserId?: Id<"users">
) {
  if (row.status === "resolved") return row._id;
  if (!args.resolutionCode) {
    throw new ConvexError({
      code: "INVALID",
      message: "A resolution code is required to resolve a recovery case.",
    });
  }
  if (
    args.goodwillAmount !== undefined &&
    (!Number.isInteger(args.goodwillAmount) || args.goodwillAmount < 0)
  ) {
    throw new ConvexError({
      code: "INVALID",
      message: "Goodwill amount must be a non-negative integer (minor units).",
    });
  }
  const now = Date.now();
  await ctx.db.patch(row._id, {
    status: "resolved",
    resolutionCode: args.resolutionCode,
    goodwillAmount: args.goodwillAmount,
    followUpNote: args.followUpNote?.trim() || undefined,
    resolvedByUserId: actorUserId,
    resolvedAt: now,
    outcomeCheckAt: now + OUTCOME_CHECK_DELAY,
  });
  await recordEvent(ctx, {
    placeId: row.placeId,
    contactId: row.contactId,
    actor,
    entityTable: "customerServiceCases",
    entityId: row._id,
    action: "recovery.resolved",
    summary: `Recovery resolved (${args.resolutionCode})`,
    data: {
      resolutionCode: args.resolutionCode,
      goodwillAmount: args.goodwillAmount ?? null,
      firstRespondedAt: row.firstRespondedAt ?? null,
      timeToResolveMs: now - row.createdAt,
    },
  });
  return row._id;
}

async function outcomeCore(
  ctx: MutationCtx,
  row: Doc<"customerServiceCases">,
  outcome: NonNullable<Doc<"customerServiceCases">["outcome"]>,
  actor: AuditActor
) {
  if (row.status !== "resolved") {
    throw new ConvexError({
      code: "INVALID",
      message: "Outcome is recorded after resolution.",
    });
  }
  const now = Date.now();
  await ctx.db.patch(row._id, { outcome, outcomeAt: now });
  await recordEvent(ctx, {
    placeId: row.placeId,
    contactId: row.contactId,
    actor,
    entityTable: "customerServiceCases",
    entityId: row._id,
    action: "recovery.outcome_recorded",
    summary: `7-day outcome: ${outcome}`,
    data: { outcome, resolvedAt: row.resolvedAt ?? null },
  });
  return row._id;
}

// ---------------------------------------------------------------------------
// Authorized surface
// ---------------------------------------------------------------------------

export const assignRecoveryCase = mutation({
  args: {
    placeId: v.id("places"),
    caseId: v.id("customerServiceCases"),
    ownerUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const row = await loadWorkspaceCase(ctx, args.placeId, args.caseId);
    // The new owner must be an active member of this workspace.
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_user_place", (q) =>
        q.eq("userId", args.ownerUserId).eq("placeId", args.placeId)
      )
      .unique();
    if (!membership || membership.status !== "active") {
      throw new ConvexError({ code: "INVALID", message: "Owner must be an active member." });
    }
    await assignCore(ctx, row, args.ownerUserId, user);
    return args.caseId;
  },
});

export const recordRecoveryResponse = mutation({
  args: {
    placeId: v.id("places"),
    caseId: v.id("customerServiceCases"),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const row = await loadWorkspaceCase(ctx, args.placeId, args.caseId);
    return respondCore(ctx, row, user, user._id, args.note);
  },
});

export const resolveRecoveryCase = mutation({
  args: {
    placeId: v.id("places"),
    caseId: v.id("customerServiceCases"),
    resolutionCode: resolutionCodeArg,
    goodwillAmount: v.optional(v.number()),
    followUpNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const row = await loadWorkspaceCase(ctx, args.placeId, args.caseId);
    return resolveCore(
      ctx,
      row,
      {
        resolutionCode: args.resolutionCode,
        goodwillAmount: args.goodwillAmount,
        followUpNote: args.followUpNote,
      },
      user,
      user._id
    );
  },
});

export const recordRecoveryOutcome = mutation({
  args: {
    placeId: v.id("places"),
    caseId: v.id("customerServiceCases"),
    outcome: outcomeArg,
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const row = await loadWorkspaceCase(ctx, args.placeId, args.caseId);
    return outcomeCore(ctx, row, args.outcome, user);
  },
});

// Recovery queue: open cases with SLA state plus resolved cases whose 7-day
// outcome check is due. Bounded reads via the (placeId, status) index.
async function buildRecoveryQueue(ctx: Ctx, placeId: Id<"places">) {
  const now = Date.now();
  const [openCases, resolvedCases] = await Promise.all([
    ctx.db
      .query("customerServiceCases")
      .withIndex("by_place_status", (q) =>
        q.eq("placeId", placeId).eq("status", "open")
      )
      .take(QUEUE_LIMIT),
    ctx.db
      .query("customerServiceCases")
      .withIndex("by_place_status", (q) =>
        q.eq("placeId", placeId).eq("status", "resolved")
      )
      .order("desc")
      .take(QUEUE_LIMIT),
  ]);
  const hydrate = async (row: Doc<"customerServiceCases">) => {
    const [ownerUser, contact] = await Promise.all([
      row.ownerUserId ? ctx.db.get(row.ownerUserId) : null,
      row.contactId ? ctx.db.get(row.contactId) : null,
    ]);
    return {
      id: row._id,
      type: row.type,
      priority: row.priority,
      status: row.status,
      summary: row.summary,
      owner: ownerUser ? { id: ownerUser._id, name: ownerUser.name ?? "Owner" } : null,
      contactName: contact?.name ?? null,
      createdAt: row.createdAt,
      responseDueAt: row.responseDueAt ?? null,
      firstRespondedAt: row.firstRespondedAt ?? null,
      responseOverdue:
        row.status === "open" &&
        !row.firstRespondedAt &&
        row.responseDueAt !== undefined &&
        row.responseDueAt < now,
      resolutionCode: row.resolutionCode ?? null,
      goodwillAmount: row.goodwillAmount ?? null,
      followUpNote: row.followUpNote ?? null,
      resolvedAt: row.resolvedAt ?? null,
      outcomeCheckAt: row.outcomeCheckAt ?? null,
      outcomeCheckDue:
        row.status === "resolved" &&
        !row.outcome &&
        row.outcomeCheckAt !== undefined &&
        row.outcomeCheckAt <= now,
      outcome: row.outcome ?? null,
    };
  };
  const open = await Promise.all(openCases.map(hydrate));
  const resolved = await Promise.all(resolvedCases.map(hydrate));
  return {
    now,
    counts: {
      open: open.length,
      unassigned: open.filter((row) => !row.owner).length,
      responseOverdue: open.filter((row) => row.responseOverdue).length,
      outcomeChecksDue: resolved.filter((row) => row.outcomeCheckDue).length,
    },
    open: open.sort((a, b) => (a.responseDueAt ?? 0) - (b.responseDueAt ?? 0)),
    resolved: resolved.filter((row) => row.outcomeCheckDue || !row.outcome),
  };
}

export const listRecoveryQueue = query({
  args: { placeId: v.id("places") },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "reports.read");
    return buildRecoveryQueue(ctx, args.placeId);
  },
});

// ---------------------------------------------------------------------------
// Demo ops adapters (unauthenticated console)
// ---------------------------------------------------------------------------

export const demoRecoveryCaseAction = mutation({
  args: {
    caseId: v.id("customerServiceCases"),
    action: v.union(
      v.literal("respond"),
      v.literal("resolve"),
      v.literal("outcome")
    ),
    resolutionCode: v.optional(resolutionCodeArg),
    outcome: v.optional(outcomeArg),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    requireUnauthenticatedOpsEnabled();
    const row = await ctx.db.get(args.caseId);
    if (!row) throw new AuthorizationError("FORBIDDEN");
    if (args.action === "respond") {
      return respondCore(ctx, row, null, undefined, args.note);
    }
    if (args.action === "resolve") {
      if (!args.resolutionCode) {
        throw new ConvexError({
          code: "INVALID",
          message: "A resolution code is required to resolve a recovery case.",
        });
      }
      return resolveCore(
        ctx,
        row,
        { resolutionCode: args.resolutionCode, followUpNote: args.note },
        null
      );
    }
    if (!args.outcome) {
      throw new ConvexError({ code: "INVALID", message: "An outcome is required." });
    }
    return outcomeCore(ctx, row, args.outcome, null);
  },
});
