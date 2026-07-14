import { mutation, query } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireMembership } from "./permissions";
import { recordEvent } from "./audit";

// Customer Care Passport settings. One row per place; a place that has never
// been configured has no row at all and resolves to the defaults below with
// `enabled: false`, so every caller can read settings unconditionally without
// branching on existence.

export type ReviewDestination = { label: string; url: string };

export type CustomerCarePassportSettings = {
  enabled: boolean;
  customerMessageLocale: "th";
  fallbackLocale: "en";
  timezone: "Asia/Bangkok";
  treatmentAllocationPercent: number;
  reviewDestination: ReviewDestination | null;
};

// The contract every unconfigured place reads back. Off by default: no customer
// ever gets messaged until a manager explicitly enables the programme.
export const CUSTOMER_CARE_PASSPORT_DEFAULTS: CustomerCarePassportSettings = {
  enabled: false,
  customerMessageLocale: "th",
  fallbackLocale: "en",
  timezone: "Asia/Bangkok",
  treatmentAllocationPercent: 50,
  reviewDestination: null,
};

const reviewDestinationArg = v.object({
  label: v.string(),
  url: v.string(),
});

const BASELINE_MAX_RECORDS = 5_000;

type RateMetric = {
  numerator: number;
  denominator: number;
  rate: number | null;
};

function rateMetric(numerator: number, denominator: number): RateMetric {
  return {
    numerator,
    denominator,
    rate: denominator === 0 ? null : numerator / denominator,
  };
}

function validateBaselineWindow(from: number, to: number) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
    throw new ConvexError({
      code: "INVALID",
      message: "Baseline dates must be finite timestamps with from before or equal to to.",
    });
  }
}

// Reusable server helper: resolve the effective settings for a place, falling
// back to the defaults (disabled) when no row exists. Call this from any
// server-side passport logic rather than reading the table directly.
export async function resolveCustomerCarePassportSettings(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">
): Promise<CustomerCarePassportSettings> {
  const row = await ctx.db
    .query("customerCarePassportSettings")
    .withIndex("by_place", (q) => q.eq("placeId", placeId))
    .unique();
  if (!row) return { ...CUSTOMER_CARE_PASSPORT_DEFAULTS };
  return {
    enabled: row.enabled,
    customerMessageLocale: row.customerMessageLocale,
    fallbackLocale: row.fallbackLocale,
    timezone: row.timezone,
    treatmentAllocationPercent: row.treatmentAllocationPercent,
    reviewDestination: row.reviewDestination ?? null,
  };
}

// Future Passport handlers use this guard before doing any work. Missing
// settings always resolve to disabled, so the check fails closed.
export async function isCustomerCarePassportEnabled(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">
): Promise<boolean> {
  return (await resolveCustomerCarePassportSettings(ctx, placeId)).enabled;
}

function validateTreatmentAllocationPercent(percent: number): number {
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
    throw new ConvexError({
      code: "INVALID",
      message: "Treatment allocation must be a whole number between 0 and 100.",
    });
  }
  return percent;
}

// Review links are customer-facing and sent over messaging, so anything but a
// well-formed https URL is rejected outright.
function validateReviewDestination(
  destination: ReviewDestination | undefined
): ReviewDestination | undefined {
  if (!destination) return undefined;
  const label = destination.label.trim();
  const url = destination.url.trim();
  if (!label) {
    throw new ConvexError({
      code: "INVALID",
      message: "A review destination needs a label.",
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ConvexError({
      code: "INVALID",
      message: "The review destination must be a valid https URL.",
    });
  }
  if (parsed.protocol !== "https:") {
    throw new ConvexError({
      code: "INVALID",
      message: "The review destination must use https.",
    });
  }
  return { label, url };
}

export const getCustomerCarePassportSettings = query({
  args: { placeId: v.id("places") },
  handler: async (ctx, args): Promise<CustomerCarePassportSettings> => {
    await requireMembership(ctx, args.placeId, "passport.settings.read");
    return resolveCustomerCarePassportSettings(ctx, args.placeId);
  },
});

// Phase 0 baseline for the control period. All date bounds are inclusive.
// Rates expose their source counts, and an empty denominator is represented as
// null rather than a misleading zero. Recovery first-response is deliberately
// unavailable until Phase 4 records firstRespondedAt.
export const getCustomerCarePassportBaseline = query({
  args: {
    placeId: v.id("places"),
    from: v.number(),
    to: v.number(),
  },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "reports.read");
    validateBaselineWindow(args.from, args.to);

    const [jobRows, reviewRows, reminderRows] = await Promise.all([
      ctx.db
        .query("jobs")
        .withIndex("by_place_completed_at", (q) =>
          q
            .eq("placeId", args.placeId)
            .gte("completedAt", args.from)
            .lte("completedAt", args.to)
        )
        .take(BASELINE_MAX_RECORDS + 1),
      ctx.db
        .query("reviews")
        .withIndex("by_place_created_at", (q) =>
          q
            .eq("placeId", args.placeId)
            .gte("createdAt", args.from)
            .lte("createdAt", args.to)
        )
        .take(BASELINE_MAX_RECORDS + 1),
      ctx.db
        .query("retentionReminders")
        .withIndex("by_place_created_at", (q) =>
          q
            .eq("placeId", args.placeId)
            .gte("createdAt", args.from)
            .lte("createdAt", args.to)
        )
        .take(BASELINE_MAX_RECORDS + 1),
    ]);

    const truncated =
      jobRows.length > BASELINE_MAX_RECORDS ||
      reviewRows.length > BASELINE_MAX_RECORDS ||
      reminderRows.length > BASELINE_MAX_RECORDS;
    const completedJobs = jobRows
      .slice(0, BASELINE_MAX_RECORDS)
      .filter((job) => job.status === "completed");
    const internalReviews = reviewRows
      .slice(0, BASELINE_MAX_RECORDS)
      .filter((review) => review.channel === "internal");
    const deliveredGenericReminders = reminderRows
      .slice(0, BASELINE_MAX_RECORDS)
      .filter(
        (reminder) =>
          reminder.status === "sent" || reminder.status === "converted"
      );

    const completedBookings = await Promise.all(
      completedJobs.map((job) => ctx.db.get(job.bookingId))
    );
    const completionsByContact = new Map<string, number>();
    for (const booking of completedBookings) {
      if (!booking || booking.placeId !== args.placeId || !booking.contactId) {
        continue;
      }
      completionsByContact.set(
        booking.contactId,
        (completionsByContact.get(booking.contactId) ?? 0) + 1
      );
    }

    const repeatCustomers = [...completionsByContact.values()].filter(
      (count) => count >= 2
    ).length;
    const submittedInternalReviews = internalReviews.filter(
      (review) => review.status === "submitted"
    ).length;
    const convertedGenericReminders = deliveredGenericReminders.filter(
      (reminder) => reminder.status === "converted"
    ).length;

    return {
      window: { from: args.from, to: args.to, inclusive: true as const },
      completedJobs: { count: completedJobs.length },
      internalFeedbackResponse: rateMetric(
        submittedInternalReviews,
        internalReviews.length
      ),
      genericReminderConversion: rateMetric(
        convertedGenericReminders,
        deliveredGenericReminders.length
      ),
      repeatCustomers: rateMetric(
        repeatCustomers,
        completionsByContact.size
      ),
      recoveryFirstResponse: {
        availability: "unavailable_until_phase_4" as const,
      },
      dataCompleteness: {
        complete: !truncated,
        maxRecordsPerSource: BASELINE_MAX_RECORDS,
      },
    };
  },
});

// Full-replace upsert of the single row for a place. `reviewDestination` is
// replace-or-clear: omitting it clears any configured destination, which is how
// a manager removes one.
export const updateCustomerCarePassportSettings = mutation({
  args: {
    placeId: v.id("places"),
    enabled: v.boolean(),
    treatmentAllocationPercent: v.number(),
    reviewDestination: v.optional(reviewDestinationArg),
  },
  handler: async (ctx, args): Promise<CustomerCarePassportSettings> => {
    const { user } = await requireMembership(
      ctx,
      args.placeId,
      "workspace.manage_settings"
    );
    const treatmentAllocationPercent = validateTreatmentAllocationPercent(
      args.treatmentAllocationPercent
    );
    const reviewDestination = validateReviewDestination(args.reviewDestination);

    const now = Date.now();
    const existing = await ctx.db
      .query("customerCarePassportSettings")
      .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
      .unique();

    const settings = {
      enabled: args.enabled,
      customerMessageLocale: CUSTOMER_CARE_PASSPORT_DEFAULTS.customerMessageLocale,
      fallbackLocale: CUSTOMER_CARE_PASSPORT_DEFAULTS.fallbackLocale,
      timezone: CUSTOMER_CARE_PASSPORT_DEFAULTS.timezone,
      treatmentAllocationPercent,
      reviewDestination,
      updatedByUserId: user._id,
      updatedAt: now,
    };

    // `reviewDestination: undefined` on patch clears the stored field, which is
    // exactly the replace-or-clear semantics above.
    let settingsId: Id<"customerCarePassportSettings">;
    if (existing) {
      await ctx.db.patch(existing._id, settings);
      settingsId = existing._id;
    } else {
      settingsId = await ctx.db.insert("customerCarePassportSettings", {
        placeId: args.placeId,
        ...settings,
        createdAt: now,
      });
    }

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "customerCarePassportSettings",
      entityId: settingsId,
      action: existing
        ? "customer_care_passport.settings_updated"
        : "customer_care_passport.settings_created",
      summary: `Customer Care Passport ${args.enabled ? "enabled" : "disabled"} at ${treatmentAllocationPercent}% treatment allocation`,
      data: {
        enabled: args.enabled,
        treatmentAllocationPercent,
        reviewDestination: reviewDestination ?? null,
        previous: existing
          ? {
              enabled: existing.enabled,
              treatmentAllocationPercent: existing.treatmentAllocationPercent,
              reviewDestination: existing.reviewDestination ?? null,
            }
          : null,
      },
    });

    return resolveCustomerCarePassportSettings(ctx, args.placeId);
  },
});
