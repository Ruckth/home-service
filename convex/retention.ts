import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMembership, AuthorizationError } from "./permissions";
import { recordEvent } from "./audit";
import { resolveCustomerCarePassportSettings } from "./customerCarePassport";
import { queueNotification } from "./marketplace";
import { nextDeliverableTime } from "./quietHours";
import {
  hasOpenRecoveryCaseForBooking,
  openRecoveryCase,
} from "./serviceRecovery";

// Authorized retention automation (Task Group 05). Every automation writes an
// `automationRuns` ledger row keyed by a stable dedupe key, so reprocessing a
// completion event can never schedule a duplicate follow-up. Suppression
// (contact opt-out) and quiet hours are honored in one place.

const DAY = 24 * 60 * 60 * 1000;
// Satisfaction follow-up target: 24h after completion, capped so it still lands
// inside the 24–48h window even after quiet-hours deferral.
const FOLLOW_UP_MIN_DELAY = 24 * DAY / 24;
const FOLLOW_UP_MAX_DELAY = 2 * DAY;

async function findRun(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  dedupeKey: string
): Promise<Doc<"automationRuns"> | null> {
  return ctx.db
    .query("automationRuns")
    .withIndex("by_dedupe", (q) => q.eq("placeId", placeId).eq("dedupeKey", dedupeKey))
    .unique();
}

async function isSuppressedContact(
  ctx: QueryCtx | MutationCtx,
  contactId?: Id<"contacts">
): Promise<boolean> {
  if (!contactId) return false;
  const contact = await ctx.db.get(contactId);
  return !!contact?.optOut;
}

// Shared, idempotent scheduler invoked when a job completes (from
// fieldService.completeJob) and safe to re-invoke on completion reprocessing.
// Reprocessing the same booking never schedules a second follow-up because the
// dedupe key short-circuits.
export async function scheduleCompletionFollowups(
  ctx: MutationCtx,
  booking: Doc<"bookings">,
  jobId?: Id<"jobs">
): Promise<{ scheduled: boolean; suppressed: boolean; deduped: boolean }> {
  const dedupeKey = `satisfaction_follow_up:${booking._id}`;
  const existing = await findRun(ctx, booking.placeId, dedupeKey);
  if (existing) {
    return { scheduled: false, suppressed: existing.status === "suppressed", deduped: true };
  }

  const now = Date.now();

  if (await isSuppressedContact(ctx, booking.contactId)) {
    await ctx.db.insert("automationRuns", {
      placeId: booking.placeId,
      rule: "satisfaction_follow_up",
      dedupeKey,
      bookingId: booking._id,
      jobId,
      contactId: booking.contactId,
      status: "suppressed",
      reason: "opt_out",
      createdAt: now,
      updatedAt: now,
    });
    return { scheduled: false, suppressed: true, deduped: false };
  }

  // 24h after completion, deferred to the next allowed window, but never past
  // the 48h ceiling from completion.
  const earliest = now + FOLLOW_UP_MIN_DELAY;
  const ceiling = now + FOLLOW_UP_MAX_DELAY;
  const deliverable = nextDeliverableTime(earliest);
  const scheduledAt = Math.min(deliverable, ceiling);

  const notificationId = await queueNotification(ctx, {
    placeId: booking.placeId,
    bookingId: booking._id,
    contactId: booking.contactId,
    type: "satisfaction_follow_up",
    channel: booking.contactChannel,
    scheduledAt,
    message: `Hi ${booking.customerName}, how did your recent service go? Reply to let us know — we read every response.`,
  });

  await ctx.db.insert("automationRuns", {
    placeId: booking.placeId,
    rule: "satisfaction_follow_up",
    dedupeKey,
    bookingId: booking._id,
    jobId,
    contactId: booking.contactId,
    status: "scheduled",
    notificationId,
    scheduledAt,
    createdAt: now,
    updatedAt: now,
  });

  return { scheduled: true, suppressed: false, deduped: false };
}

// Record the customer's satisfaction response. Negative feedback opens an
// urgent recovery case and SUPPRESSES the public review request; positive
// feedback releases the review request. Both are idempotent via automationRuns.
export const recordSatisfactionFeedback = mutation({
  args: {
    placeId: v.id("places"),
    bookingId: v.id("bookings"),
    rating: v.number(),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const booking = await ctx.db.get(args.bookingId);
    if (!booking || booking.placeId !== args.placeId) {
      throw new AuthorizationError("FORBIDDEN");
    }
    const rating = Math.round(args.rating);
    if (rating < 1 || rating > 5) {
      throw new ConvexError({ code: "INVALID", message: "Rating must be 1–5." });
    }
    const now = Date.now();
    const negative = rating <= 3;
    const reviewDedupe = `review_request:${booking._id}`;

    // Attach the rating to the internal review row if present.
    const review = await ctx.db
      .query("reviews")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .first();

    if (negative) {
      // Suppress the public review request (idempotent).
      const existing = await findRun(ctx, args.placeId, reviewDedupe);
      if (!existing) {
        await ctx.db.insert("automationRuns", {
          placeId: args.placeId,
          rule: "review_request",
          dedupeKey: reviewDedupe,
          bookingId: args.bookingId,
          contactId: booking.contactId,
          status: "suppressed",
          reason: "negative_feedback",
          createdAt: now,
          updatedAt: now,
        });
      } else if (existing.status === "scheduled") {
        await ctx.db.patch(existing._id, {
          status: "suppressed",
          reason: "negative_feedback",
          updatedAt: now,
        });
        if (existing.notificationId) {
          const n = await ctx.db.get(existing.notificationId);
          if (n && n.status === "queued") {
            await ctx.db.patch(n._id, { status: "cancelled", updatedAt: now, processedAt: now });
          }
        }
      }

      // Open an urgent recovery case in the owned queue with an accountable
      // owner and a first-response deadline (Phase 4).
      const caseId = await openRecoveryCase(ctx, {
        placeId: args.placeId,
        contactId: booking.contactId,
        bookingId: args.bookingId,
        reviewId: review?._id,
        type: "bad_review",
        priority: "high",
        summary: `Negative feedback (${rating}/5)${args.comment ? `: ${args.comment.trim()}` : ""}`,
        actor: user,
      });
      return { outcome: "recovery" as const, rating, caseId };
    }

    // Positive: release the review request (idempotent, suppression-aware).
    const existing = await findRun(ctx, args.placeId, reviewDedupe);
    if (existing) {
      return { outcome: "review_already_handled" as const, rating, caseId: undefined };
    }
    if (await isSuppressedContact(ctx, booking.contactId)) {
      await ctx.db.insert("automationRuns", {
        placeId: args.placeId,
        rule: "review_request",
        dedupeKey: reviewDedupe,
        bookingId: args.bookingId,
        contactId: booking.contactId,
        status: "suppressed",
        reason: "opt_out",
        createdAt: now,
        updatedAt: now,
      });
      return { outcome: "suppressed" as const, rating, caseId: undefined };
    }

    // Phase 4 eligibility gates: a booking with an open recovery case never
    // receives a public-review invitation, and (per the Phase 0 contract)
    // Passport merchants need a configured HTTPS destination — no
    // destination means no invitation.
    if (await hasOpenRecoveryCaseForBooking(ctx, args.bookingId)) {
      await ctx.db.insert("automationRuns", {
        placeId: args.placeId,
        rule: "review_request",
        dedupeKey: reviewDedupe,
        bookingId: args.bookingId,
        contactId: booking.contactId,
        status: "suppressed",
        reason: "open_recovery_case",
        createdAt: now,
        updatedAt: now,
      });
      return { outcome: "suppressed" as const, rating, caseId: undefined };
    }
    const passportSettings = await resolveCustomerCarePassportSettings(
      ctx,
      args.placeId
    );
    if (passportSettings.enabled && !passportSettings.reviewDestination) {
      await ctx.db.insert("automationRuns", {
        placeId: args.placeId,
        rule: "review_request",
        dedupeKey: reviewDedupe,
        bookingId: args.bookingId,
        contactId: booking.contactId,
        status: "suppressed",
        reason: "no_review_destination",
        createdAt: now,
        updatedAt: now,
      });
      return { outcome: "suppressed" as const, rating, caseId: undefined };
    }
    const destination =
      passportSettings.enabled ? passportSettings.reviewDestination : null;

    const notificationId = await queueNotification(ctx, {
      placeId: args.placeId,
      bookingId: args.bookingId,
      reviewId: review?._id,
      contactId: booking.contactId,
      type: "review_request",
      channel: booking.contactChannel,
      scheduledAt: nextDeliverableTime(now),
      message: destination
        ? `Thanks ${booking.customerName}! Glad it went well — would you share it on ${destination.label}? ${destination.url}`
        : `Thanks ${booking.customerName}! Glad it went well — would you leave us a quick review?`,
    });
    if (destination && review) {
      // Track the invitation itself; a posted public review is never inferred.
      await ctx.db.patch(review._id, { destinationInvitedAt: now });
    }
    await ctx.db.insert("automationRuns", {
      placeId: args.placeId,
      rule: "review_request",
      dedupeKey: reviewDedupe,
      bookingId: args.bookingId,
      contactId: booking.contactId,
      status: "sent",
      notificationId,
      scheduledAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "reviews",
      entityId: review?._id ?? `booking:${args.bookingId}`,
      action: "review.requested",
      summary: `Review request sent to ${booking.customerName} (${rating}/5)`,
      data: { bookingId: args.bookingId, rating },
    });
    return { outcome: "review_requested" as const, rating, caseId: undefined };
  },
});

// Generate a referral code + shareable link for a contact without exposing the
// referrer's identity in the link (only an opaque code). Idempotent per
// contact. A resulting lead is associated via `attachReferralLead`.
export const generateReferralCode = mutation({
  args: { placeId: v.id("places"), contactId: v.id("contacts") },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const contact = await ctx.db.get(args.contactId);
    if (!contact) throw new ConvexError({ code: "INVALID", message: "Contact not found." });

    const dedupeKey = `referral_invite:${args.contactId}`;
    const existing = await findRun(ctx, args.placeId, dedupeKey);
    if (existing?.reason) {
      return { code: existing.reason, deduped: true };
    }
    const now = Date.now();
    // Opaque code — carries no PII.
    const code = `REF-${args.placeId.slice(-4).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 8)
      .toUpperCase()}`;
    await ctx.db.insert("automationRuns", {
      placeId: args.placeId,
      rule: "referral_invite",
      dedupeKey,
      contactId: args.contactId,
      status: "sent",
      reason: code,
      createdAt: now,
      updatedAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "automationRuns",
      entityId: dedupeKey,
      action: "referral.generated",
      summary: `Referral code generated`,
      data: { code },
    });
    return { code, deduped: false };
  },
});

// Associate a lead with a referral code without merging customers. The referred
// lead simply carries the referral source; the referrer is recoverable from the
// automationRuns ledger by code, never exposed on the public lead.
export const attachReferralLead = mutation({
  args: { placeId: v.id("places"), leadId: v.id("leads"), code: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const lead = await ctx.db.get(args.leadId);
    if (!lead || lead.placeId !== args.placeId) throw new AuthorizationError("FORBIDDEN");

    // Every contact can generate a referral code, so the referral_invite run
    // count for a place grows unboundedly over time — look the code up
    // directly via the compound index instead of collecting every code ever
    // issued and scanning for a match in memory.
    const match = await ctx.db
      .query("automationRuns")
      .withIndex("by_rule_reason", (q) =>
        q
          .eq("placeId", args.placeId)
          .eq("rule", "referral_invite")
          .eq("reason", args.code.trim())
      )
      .first();
    if (!match) throw new ConvexError({ code: "INVALID", message: "Unknown referral code." });
    // Guard against self-referral merging: a lead's own contact cannot be the
    // referrer.
    if (match.contactId && lead.contactId && match.contactId === lead.contactId) {
      throw new ConvexError({ code: "INVALID", message: "A customer cannot refer themselves." });
    }

    await ctx.db.patch(args.leadId, { source: `referral:${args.code.trim()}` });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leads",
      entityId: args.leadId,
      action: "referral.attached",
      summary: `Lead attributed to referral ${args.code.trim()}`,
      data: { code: args.code.trim(), referrerContactId: match.contactId },
    });
    return args.leadId;
  },
});

// Automation health board: run counts by rule/status for the workspace.
export const getAutomationHealth = query({
  args: { placeId: v.id("places") },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "reports.read");
    const runs = await ctx.db
      .query("automationRuns")
      .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
      .collect();
    const byRule: Record<string, Record<string, number>> = {};
    for (const r of runs) {
      byRule[r.rule] ??= {};
      byRule[r.rule][r.status] = (byRule[r.rule][r.status] ?? 0) + 1;
    }
    return { total: runs.length, byRule };
  },
});
