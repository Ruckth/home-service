import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

const NOTIFICATION_SWEEP_LIMIT = 50;

function emailSubject(type: string) {
  const subjects: Record<string, string> = {
    lead_acknowledgement: "We received your request",
    booking_confirmation: "Your booking update",
    reminder_24h: "Reminder: your service is tomorrow",
    reminder_final: "Reminder: your service is coming up",
    en_route: "Your technician is on the way",
    review_request: "How was your service?",
    book_again: "Time to book your next service",
    asset_care_reminder: "ถึงรอบดูแลอุปกรณ์ของคุณ / Your equipment is due for care",
    quote_follow_up: "Following up on your quote",
    reschedule: "Your appointment has been rescheduled",
    cancellation: "Your appointment has been cancelled",
    satisfaction_follow_up: "How did we do?",
  };
  return subjects[type] ?? "Service update";
}

export const listDue = internalQuery({
  args: {},
  handler: async (ctx) =>
    ctx.db
      .query("notifications")
      .withIndex("by_due", (q) =>
        q.eq("status", "queued").lte("scheduledAt", Date.now())
      )
      .take(NOTIFICATION_SWEEP_LIMIT),
});

// Claiming moves a row out of the queue before its transport is contacted, so
// overlapping cron runs cannot send the same email twice.
export const claim = internalMutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const notification = await ctx.db.get(args.notificationId);
    if (!notification || notification.status !== "queued" || notification.scheduledAt > Date.now()) {
      return { kind: "unavailable" as const };
    }

    const booking = notification.bookingId ? await ctx.db.get(notification.bookingId) : null;
    const quote = notification.quoteId ? await ctx.db.get(notification.quoteId) : null;
    // A cancelled/no-show booking suppresses further messages EXCEPT the
    // cancellation notice itself, which must still reach the customer.
    if (
      booking &&
      (booking.status === "cancelled" || booking.status === "no_show") &&
      notification.type !== "cancellation"
    ) {
      await ctx.db.patch(notification._id, {
        status: "skipped", attempts: notification.attempts + 1,
        lastResult: `booking ${booking.status}`, processedAt: Date.now(), updatedAt: Date.now(),
      });
      return { kind: "skipped" as const };
    }
    if (notification.type === "quote_follow_up" && quote && ["accepted", "declined", "converted", "expired"].includes(quote.status)) {
      await ctx.db.patch(notification._id, {
        status: "skipped", attempts: notification.attempts + 1,
        lastResult: `quote ${quote.status}`, processedAt: Date.now(), updatedAt: Date.now(),
      });
      return { kind: "skipped" as const };
    }
    // A care reminder whose plan was dismissed, paused, converted, or
    // cancelled between scheduling and delivery must not reach the customer.
    // The automation ledger is kept truthful: a skipped delivery is recorded
    // as cancelled/suppressed, never left as "sent".
    if (notification.type === "asset_care_reminder" && notification.carePlanId) {
      const plan = await ctx.db.get(notification.carePlanId);
      const syncCareLedger = async (
        status: "suppressed" | "cancelled",
        reason: string
      ) => {
        const run = await ctx.db
          .query("automationRuns")
          .withIndex("by_dedupe", (q) =>
            q
              .eq("placeId", notification.placeId)
              .eq("dedupeKey", `asset_care_reminder:${notification.carePlanId}`)
          )
          .unique();
        if (run && run.status === "sent") {
          await ctx.db.patch(run._id, { status, reason, updatedAt: Date.now() });
        }
      };
      if (!plan || !["scheduled", "sent"].includes(plan.status)) {
        await syncCareLedger("cancelled", `care plan ${plan?.status ?? "missing"}`);
        await ctx.db.patch(notification._id, {
          status: "skipped", attempts: notification.attempts + 1,
          lastResult: `care plan ${plan?.status ?? "missing"}`, processedAt: Date.now(), updatedAt: Date.now(),
        });
        return { kind: "skipped" as const };
      }
      // Contact opt-out is honored at delivery time even if the opt-out
      // landed after scheduling; the plan leaves the sendable set for good.
      const contact = notification.contactId
        ? await ctx.db.get(notification.contactId)
        : null;
      if (contact?.optOut) {
        await syncCareLedger("suppressed", "opt_out");
        await ctx.db.patch(plan._id, { status: "dismissed", updatedAt: Date.now() });
        await ctx.db.patch(notification._id, {
          status: "skipped", attempts: notification.attempts + 1,
          lastResult: "contact opted out", processedAt: Date.now(), updatedAt: Date.now(),
        });
        return { kind: "skipped" as const };
      }
    }
    if (notification.channel !== "email") {
      await ctx.db.patch(notification._id, {
        status: "sent", attempts: notification.attempts + 1,
        lastResult: "simulated delivery (no transport configured)", processedAt: Date.now(), updatedAt: Date.now(),
      });
      return { kind: "simulated" as const };
    }

    const contact = notification.contactId ? await ctx.db.get(notification.contactId) : null;
    if (!contact?.email) {
      await ctx.db.patch(notification._id, {
        status: "failed", attempts: notification.attempts + 1,
        lastResult: "email notification has no recipient address", processedAt: Date.now(), updatedAt: Date.now(),
      });
      return { kind: "failed" as const };
    }

    const attempt = notification.attempts + 1;
    await ctx.db.patch(notification._id, { status: "sending", attempts: attempt, updatedAt: Date.now() });
    return {
      kind: "email" as const, to: contact.email, subject: emailSubject(notification.type),
      message: notification.message, idempotencyKey: `notification/${notification._id}`,
    };
  },
});

export const finish = internalMutation({
  args: { notificationId: v.id("notifications"), status: v.union(v.literal("sent"), v.literal("failed")), detail: v.string() },
  handler: async (ctx, args) => {
    const notification = await ctx.db.get(args.notificationId);
    if (!notification || notification.status !== "sending") return;
    const now = Date.now();
    await ctx.db.patch(args.notificationId, { status: args.status, lastResult: args.detail, processedAt: now, updatedAt: now });
  },
});
