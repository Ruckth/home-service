import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { recordEvent, type AuditActor } from "./audit";
import { isCustomerCarePassportEnabled } from "./customerCarePassport";
import { requireUnauthenticatedOpsEnabled } from "./demoOps";
import { queueNotification } from "./marketplace";
import { AuthorizationError, requireMembership } from "./permissions";
import { nextDeliverableTime } from "./quietHours";
import { openRecoveryCase } from "./serviceRecovery";

// Phase 3: asset care plans become actionable. Scheduling activates a draft
// plan (with an editable due date), the cron sweep delivers at most one
// asset-specific reminder per plan through the existing notification queue
// (quiet hours + opt-out honored), and a Book Again conversion links the new
// booking back to the plan. Control-cohort plans never message: the generic
// retention reminder remains their path, so one completed service can only
// ever enter one reminder path.

const DAY = 24 * 60 * 60 * 1000;
const CARE_SWEEP_LIMIT = 25;
const CARE_LIST_LIMIT = 200;

function makeToken(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function careDedupeKey(planId: Id<"assetCarePlans">) {
  return `asset_care_reminder:${planId}`;
}

type Ctx = QueryCtx | MutationCtx;

async function loadWorkspacePlan(
  ctx: Ctx,
  placeId: Id<"places">,
  planId: Id<"assetCarePlans">
): Promise<Doc<"assetCarePlans">> {
  const plan = await ctx.db.get(planId);
  if (!plan || plan.placeId !== placeId) throw new AuthorizationError("FORBIDDEN");
  return plan;
}

async function planBooking(
  ctx: Ctx,
  plan: Doc<"assetCarePlans">
): Promise<Doc<"bookings"> | null> {
  if (!plan.sourceServiceEventId) return null;
  const event = await ctx.db.get(plan.sourceServiceEventId);
  if (!event || !event.bookingId) return null;
  const booking = await ctx.db.get(event.bookingId);
  return booking && booking.placeId === plan.placeId ? booking : null;
}

async function cancelQueuedCareNotifications(
  ctx: MutationCtx,
  plan: Doc<"assetCarePlans">
) {
  const booking = await planBooking(ctx, plan);
  if (!booking) return;
  const rows = await ctx.db
    .query("notifications")
    .withIndex("by_booking", (q) => q.eq("bookingId", booking._id))
    .collect();
  const now = Date.now();
  for (const row of rows) {
    if (
      row.carePlanId === plan._id &&
      row.type === "asset_care_reminder" &&
      row.status === "queued"
    ) {
      await ctx.db.patch(row._id, {
        status: "cancelled",
        processedAt: now,
        updatedAt: now,
      });
    }
  }
}

// Reminder-path exclusivity lookup: the treatment care plan attached to a
// booking's asset events, if any. Used by the generic-reminder creation path
// to keep one completed service in exactly one reminder path.
export async function findTreatmentCarePlanForBooking(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  bookingId: Id<"bookings">
): Promise<Doc<"assetCarePlans"> | null> {
  const events = await ctx.db
    .query("assetServiceEvents")
    .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
    .collect();
  for (const event of events) {
    if (event.placeId !== placeId) continue;
    const plan = await ctx.db
      .query("assetCarePlans")
      .withIndex("by_place_dedupe", (q) =>
        q.eq("placeId", placeId).eq("dedupeKey", `care:${event.dedupeKey}`)
      )
      .first();
    if (
      plan &&
      plan.experimentPath === "treatment" &&
      plan.status !== "cancelled" &&
      plan.status !== "dismissed"
    ) {
      return plan;
    }
  }
  return null;
}

// One completed service enters exactly one reminder path (Phase 0 contract):
// activating an asset care plan dismisses the generic retention reminder that
// the same booking created, and cancels its queued book-again message.
async function suppressGenericReminder(
  ctx: MutationCtx,
  plan: Doc<"assetCarePlans">,
  actor: AuditActor
) {
  const booking = await planBooking(ctx, plan);
  if (!booking) return;
  const reminders = await ctx.db
    .query("retentionReminders")
    .withIndex("by_booking", (q) => q.eq("bookingId", booking._id))
    .collect();
  const now = Date.now();
  for (const reminder of reminders) {
    if (reminder.status !== "scheduled") continue;
    await ctx.db.patch(reminder._id, { status: "dismissed" });
    const notifications = await ctx.db
      .query("notifications")
      .withIndex("by_booking", (q) => q.eq("bookingId", booking._id))
      .collect();
    for (const row of notifications) {
      if (
        row.reminderId === reminder._id &&
        row.type === "book_again" &&
        row.status === "queued"
      ) {
        await ctx.db.patch(row._id, {
          status: "cancelled",
          processedAt: now,
          updatedAt: now,
        });
      }
    }
    await recordEvent(ctx, {
      placeId: plan.placeId,
      contactId: plan.contactId,
      assetId: plan.assetId,
      actor,
      entityTable: "retentionReminders",
      entityId: reminder._id,
      action: "passport.care_plan.superseded_generic_reminder",
      summary: "Generic reminder dismissed: asset care plan is now the reminder path",
      data: { carePlanId: plan._id, bookingId: booking._id },
    });
  }
}

async function requireSendablePlan(
  ctx: Ctx,
  plan: Doc<"assetCarePlans">
) {
  if (!(await isCustomerCarePassportEnabled(ctx, plan.placeId))) {
    throw new ConvexError({
      code: "FEATURE_DISABLED",
      message: "Customer Care Passport is not enabled for this workspace.",
    });
  }
  if (plan.experimentPath === "control") {
    throw new ConvexError({
      code: "INVALID",
      message:
        "This customer is in the control cohort; the generic reminder handles their follow-up.",
    });
  }
}

// Core activation. `dueAt` is the office-confirmed date (the UI shows the
// draft date and lets the merchant edit it before saving).
async function scheduleCore(
  ctx: MutationCtx,
  plan: Doc<"assetCarePlans">,
  dueAt: number | undefined,
  actor: AuditActor,
  actorUserId?: Id<"users">
) {
  await requireSendablePlan(ctx, plan);
  if (!["draft", "paused", "scheduled"].includes(plan.status)) {
    throw new ConvexError({
      code: "INVALID",
      message: `A ${plan.status} care plan cannot be scheduled.`,
    });
  }
  const resolvedDueAt = dueAt ?? plan.dueAt;
  if (!resolvedDueAt || !Number.isFinite(resolvedDueAt)) {
    throw new ConvexError({
      code: "INVALID",
      message: "A due date is required to schedule a care plan.",
    });
  }
  // Path exclusivity: if the generic reminder for this work already reached
  // the customer (sent/converted), the asset path must not message them too.
  const sourceBooking = await planBooking(ctx, plan);
  if (sourceBooking) {
    const reminders = await ctx.db
      .query("retentionReminders")
      .withIndex("by_booking", (q) => q.eq("bookingId", sourceBooking._id))
      .collect();
    if (reminders.some((r) => r.status === "sent" || r.status === "converted")) {
      throw new ConvexError({
        code: "INVALID",
        message:
          "The generic reminder for this work already reached the customer; dismiss this plan instead of double-messaging.",
      });
    }
  }
  const now = Date.now();
  await ctx.db.patch(plan._id, {
    status: "scheduled",
    dueAt: resolvedDueAt,
    bookAgainToken: plan.bookAgainToken ?? makeToken("care"),
    updatedAt: now,
    ...(actorUserId ? { createdByUserId: plan.createdByUserId ?? actorUserId } : {}),
  });
  await suppressGenericReminder(ctx, plan, actor);
  await recordEvent(ctx, {
    placeId: plan.placeId,
    contactId: plan.contactId,
    propertyId: plan.propertyId,
    assetId: plan.assetId,
    actor,
    entityTable: "assetCarePlans",
    entityId: plan._id,
    action: "passport.care_plan.scheduled",
    summary: `Care plan scheduled (due ${new Date(resolvedDueAt).toISOString().slice(0, 10)})`,
    data: { dueAt: resolvedDueAt, previousStatus: plan.status },
  });
  return (await ctx.db.get(plan._id))!;
}

// Deliver one plan's reminder through the queue. At most one message per plan
// (automationRuns dedupe); opt-out suppresses and quiet hours defer delivery.
async function sendCore(
  ctx: MutationCtx,
  plan: Doc<"assetCarePlans">,
  actor: AuditActor
): Promise<"sent" | "deduped" | "suppressed"> {
  await requireSendablePlan(ctx, plan);
  if (plan.status !== "scheduled") {
    throw new ConvexError({
      code: "INVALID",
      message: `Only a scheduled care plan can send its reminder (status: ${plan.status}).`,
    });
  }
  const dedupeKey = careDedupeKey(plan._id);
  const existingRun = await ctx.db
    .query("automationRuns")
    .withIndex("by_dedupe", (q) =>
      q.eq("placeId", plan.placeId).eq("dedupeKey", dedupeKey)
    )
    .unique();
  if (existingRun) return "deduped";

  const now = Date.now();
  const contact = await ctx.db.get(plan.contactId);
  const booking = await planBooking(ctx, plan);

  if (contact?.optOut) {
    await ctx.db.insert("automationRuns", {
      placeId: plan.placeId,
      rule: "asset_care_reminder",
      dedupeKey,
      bookingId: booking?._id,
      contactId: plan.contactId,
      status: "suppressed",
      reason: "opt_out",
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(plan._id, { status: "dismissed", updatedAt: now });
    await recordEvent(ctx, {
      placeId: plan.placeId,
      contactId: plan.contactId,
      assetId: plan.assetId,
      actor,
      entityTable: "assetCarePlans",
      entityId: plan._id,
      action: "passport.care_plan.suppressed",
      summary: "Care reminder suppressed: contact opted out",
      data: { reason: "opt_out" },
    });
    return "suppressed";
  }

  const asset = await ctx.db.get(plan.assetId);
  const serviceLabel = plan.serviceLabel ?? "การดูแลตามรอบ / routine care";
  const token = plan.bookAgainToken ?? makeToken("care");
  const link = `/book-again/${token}`;
  const assetName = asset?.displayName ?? "อุปกรณ์ของคุณ";
  const assetWhere = asset?.location ? ` (${asset.location})` : "";
  // Thai-first with an English fallback line (Phase 0 contract).
  const message =
    `ถึงรอบดูแล: ${serviceLabel} สำหรับ ${assetName}${assetWhere} ` +
    `จองซ้ำได้ในคลิกเดียว: ${link}\n` +
    `Care due: ${serviceLabel} for ${assetName}${assetWhere}. Book again: ${link}`;

  const channel = booking?.contactChannel ?? contact?.primaryChannel ?? "phone";
  const notificationId = await queueNotification(ctx, {
    placeId: plan.placeId,
    bookingId: booking?._id,
    carePlanId: plan._id,
    contactId: plan.contactId,
    type: "asset_care_reminder",
    channel,
    scheduledAt: nextDeliverableTime(now),
    message,
  });
  await ctx.db.insert("automationRuns", {
    placeId: plan.placeId,
    rule: "asset_care_reminder",
    dedupeKey,
    bookingId: booking?._id,
    contactId: plan.contactId,
    status: "sent",
    notificationId,
    scheduledAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.patch(plan._id, {
    status: "sent",
    sentAt: now,
    bookAgainToken: token,
    updatedAt: now,
  });
  await recordEvent(ctx, {
    placeId: plan.placeId,
    contactId: plan.contactId,
    propertyId: plan.propertyId,
    assetId: plan.assetId,
    actor,
    entityTable: "assetCarePlans",
    entityId: plan._id,
    action: "passport.care_plan.reminder_sent",
    summary: `Care reminder queued: ${serviceLabel} for ${assetName}`,
    data: { notificationId, channel },
  });
  return "sent";
}

type LifecycleAction = "pause" | "resume" | "dismiss" | "callback";

async function lifecycleCore(
  ctx: MutationCtx,
  plan: Doc<"assetCarePlans">,
  action: LifecycleAction,
  actor: AuditActor,
  note?: string
) {
  const now = Date.now();
  if (action === "pause") {
    if (plan.status !== "scheduled" && plan.status !== "sent") {
      throw new ConvexError({ code: "INVALID", message: `Cannot pause a ${plan.status} plan.` });
    }
    await ctx.db.patch(plan._id, { status: "paused", updatedAt: now });
  } else if (action === "resume") {
    if (plan.status !== "paused") {
      throw new ConvexError({ code: "INVALID", message: `Cannot resume a ${plan.status} plan.` });
    }
    await ctx.db.patch(plan._id, { status: "scheduled", updatedAt: now });
  } else if (action === "dismiss") {
    if (["converted", "cancelled"].includes(plan.status)) {
      throw new ConvexError({ code: "INVALID", message: `Cannot dismiss a ${plan.status} plan.` });
    }
    await ctx.db.patch(plan._id, { status: "dismissed", updatedAt: now });
    await cancelQueuedCareNotifications(ctx, plan);
  } else {
    // Manual callback: the merchant will call instead of messaging. The plan
    // pauses (no automated reminder) and an owned callback case is opened.
    if (!["draft", "scheduled", "sent", "paused"].includes(plan.status)) {
      throw new ConvexError({ code: "INVALID", message: `Cannot open a callback for a ${plan.status} plan.` });
    }
    const asset = await ctx.db.get(plan.assetId);
    const booking = await planBooking(ctx, plan);
    // Shared opening path (Phase 4): owner + response deadline assigned.
    await openRecoveryCase(ctx, {
      placeId: plan.placeId,
      contactId: plan.contactId,
      bookingId: booking?._id,
      type: "callback",
      priority: "normal",
      summary:
        note?.trim() ||
        `Care callback: ${plan.serviceLabel ?? "routine care"} for ${asset?.displayName ?? "asset"}`,
      actor,
    });
    await ctx.db.patch(plan._id, { status: "paused", updatedAt: now });
    await cancelQueuedCareNotifications(ctx, plan);
  }
  await recordEvent(ctx, {
    placeId: plan.placeId,
    contactId: plan.contactId,
    propertyId: plan.propertyId,
    assetId: plan.assetId,
    actor,
    entityTable: "assetCarePlans",
    entityId: plan._id,
    action: `passport.care_plan.${action}`,
    summary: `Care plan ${action}${note ? `: ${note.trim()}` : ""}`,
    data: { previousStatus: plan.status },
  });
  return (await ctx.db.get(plan._id))!;
}

// ---------------------------------------------------------------------------
// Authorized office surface
// ---------------------------------------------------------------------------

export const scheduleCarePlan = mutation({
  args: {
    placeId: v.id("places"),
    planId: v.id("assetCarePlans"),
    dueAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const plan = await loadWorkspacePlan(ctx, args.placeId, args.planId);
    return scheduleCore(ctx, plan, args.dueAt, user, user._id);
  },
});

export const sendCarePlanReminderNow = mutation({
  args: { placeId: v.id("places"), planId: v.id("assetCarePlans") },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const plan = await loadWorkspacePlan(ctx, args.placeId, args.planId);
    return { outcome: await sendCore(ctx, plan, user) };
  },
});

export const updateCarePlanLifecycle = mutation({
  args: {
    placeId: v.id("places"),
    planId: v.id("assetCarePlans"),
    action: v.union(
      v.literal("pause"),
      v.literal("resume"),
      v.literal("dismiss"),
      v.literal("callback")
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "retention.manage");
    const plan = await loadWorkspacePlan(ctx, args.placeId, args.planId);
    return lifecycleCore(ctx, plan, args.action, user, args.note);
  },
});

// ---------------------------------------------------------------------------
// Care due listing (dashboard drill-down source)
// ---------------------------------------------------------------------------

const ACTIONABLE_STATUSES = ["draft", "scheduled", "sent", "paused"] as const;

async function buildCareDue(ctx: Ctx, placeId: Id<"places">) {
  const now = Date.now();
  const rowsByStatus = await Promise.all(
    ACTIONABLE_STATUSES.map((status) =>
      ctx.db
        .query("assetCarePlans")
        .withIndex("by_place_status", (q) =>
          q.eq("placeId", placeId).eq("status", status)
        )
        .take(CARE_LIST_LIMIT)
    )
  );
  const convertedRecent = await ctx.db
    .query("assetCarePlans")
    .withIndex("by_place_status", (q) =>
      q.eq("placeId", placeId).eq("status", "converted")
    )
    .order("desc")
    .take(CARE_LIST_LIMIT);

  const plans = [...rowsByStatus.flat(), ...convertedRecent];
  const hydrated = await Promise.all(
    plans.map(async (plan) => {
      const [asset, property, contact] = await Promise.all([
        ctx.db.get(plan.assetId),
        ctx.db.get(plan.propertyId),
        ctx.db.get(plan.contactId),
      ]);
      return {
        id: plan._id,
        status: plan.status,
        cadence: plan.cadence,
        serviceLabel: plan.serviceLabel ?? null,
        dueAt: plan.dueAt ?? null,
        sentAt: plan.sentAt ?? null,
        convertedAt: plan.convertedAt ?? null,
        experimentPath: plan.experimentPath,
        bookAgainToken: plan.bookAgainToken ?? null,
        convertedBookingId: plan.convertedBookingId ?? null,
        asset: asset
          ? { id: asset._id, displayName: asset.displayName, location: asset.location, category: asset.category }
          : null,
        property: property ? { id: property._id, label: property.label } : null,
        contact: contact
          ? { id: contact._id, name: contact.name ?? "Customer", optOut: !!contact.optOut }
          : null,
      };
    })
  );

  const actionable = hydrated.filter((row) =>
    (ACTIONABLE_STATUSES as readonly string[]).includes(row.status)
  );
  return {
    now,
    counts: {
      overdue: actionable.filter(
        (row) => row.status !== "paused" && row.dueAt !== null && row.dueAt < now
      ).length,
      dueSoon: actionable.filter(
        (row) =>
          row.status !== "paused" &&
          row.dueAt !== null &&
          row.dueAt >= now &&
          row.dueAt <= now + 30 * DAY
      ).length,
      paused: actionable.filter((row) => row.status === "paused").length,
      drafts: actionable.filter((row) => row.status === "draft").length,
      converted: hydrated.filter((row) => row.status === "converted").length,
    },
    plans: hydrated.sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity)),
  };
}

export const listCareDuePlans = query({
  args: { placeId: v.id("places") },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "reports.read");
    if (!(await isCustomerCarePassportEnabled(ctx, args.placeId))) {
      return { enabled: false as const, now: Date.now(), counts: null, plans: [] };
    }
    return { enabled: true as const, ...(await buildCareDue(ctx, args.placeId)) };
  },
});

// ---------------------------------------------------------------------------
// Reminder sweep (cron)
// ---------------------------------------------------------------------------

export const processDueCarePlans = internalMutation({
  args: {},
  handler: async (ctx) => {
    const due = await ctx.db
      .query("assetCarePlans")
      .withIndex("by_status_due", (q) =>
        q.eq("status", "scheduled").lte("dueAt", Date.now())
      )
      .take(CARE_SWEEP_LIMIT);
    let sent = 0;
    let suppressed = 0;
    let skipped = 0;
    for (const plan of due) {
      if (!(await isCustomerCarePassportEnabled(ctx, plan.placeId))) {
        skipped++;
        continue;
      }
      if (plan.experimentPath === "control") {
        // Control plans never message; they exist for honest measurement.
        skipped++;
        continue;
      }
      const outcome = await sendCore(ctx, plan, null);
      if (outcome === "sent") sent++;
      else if (outcome === "suppressed") suppressed++;
      else skipped++;
    }
    return { processed: due.length, sent, suppressed, skipped };
  },
});

// ---------------------------------------------------------------------------
// Book Again conversion linkage (invoked from marketplace.createBooking)
// ---------------------------------------------------------------------------

export async function markBookAgainConverted(
  ctx: MutationCtx,
  args: {
    token: string;
    placeId: Id<"places">;
    bookingId: Id<"bookings">;
  }
): Promise<"care_plan" | "generic_reminder" | null> {
  const token = args.token.trim();
  if (!token) return null;

  const plan = await ctx.db
    .query("assetCarePlans")
    .withIndex("by_token", (q) => q.eq("bookAgainToken", token))
    .first();
  if (plan && plan.placeId === args.placeId) {
    if (plan.status === "converted") return "care_plan";
    if (!["scheduled", "sent", "paused", "draft"].includes(plan.status)) return null;
    // Attribution guard: only a booking for the same service as the plan's
    // source work converts the plan. An unrelated booking at the merchant
    // stays an independent record and leaves the plan active.
    const sourceBooking = await planBooking(ctx, plan);
    if (sourceBooking?.itemId) {
      const newBooking = await ctx.db.get(args.bookingId);
      if (newBooking?.itemId && newBooking.itemId !== sourceBooking.itemId) {
        return null;
      }
    }
    const now = Date.now();
    await ctx.db.patch(plan._id, {
      status: "converted",
      convertedBookingId: args.bookingId,
      convertedAt: now,
      updatedAt: now,
    });
    await cancelQueuedCareNotifications(ctx, { ...plan, status: "converted" });
    await recordEvent(ctx, {
      placeId: plan.placeId,
      contactId: plan.contactId,
      propertyId: plan.propertyId,
      assetId: plan.assetId,
      actor: null,
      entityTable: "assetCarePlans",
      entityId: plan._id,
      action: "passport.care_plan.converted",
      summary: "Book Again converted this care plan into a new booking",
      data: { bookingId: args.bookingId },
    });
    return "care_plan";
  }

  const reminder = await ctx.db
    .query("retentionReminders")
    .withIndex("by_token", (q) => q.eq("bookAgainToken", token))
    .first();
  if (reminder && reminder.placeId === args.placeId) {
    if (reminder.status === "converted") return "generic_reminder";
    if (reminder.status === "dismissed") return null;
    await ctx.db.patch(reminder._id, {
      status: "converted",
      convertedBookingId: args.bookingId,
    });
    return "generic_reminder";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Demo ops adapters (unauthenticated console; same core logic)
// ---------------------------------------------------------------------------

const DEMO_SEED_SLUG = "demo-seed-ac";

async function requireDemoPlace(ctx: Ctx): Promise<Doc<"places">> {
  requireUnauthenticatedOpsEnabled();
  const place = await ctx.db
    .query("places")
    .withIndex("by_slug", (q) => q.eq("slug", DEMO_SEED_SLUG))
    .unique();
  if (!place || !(await isCustomerCarePassportEnabled(ctx, place._id))) {
    throw new AuthorizationError("FORBIDDEN");
  }
  return place;
}

export const listDemoCareDue = query({
  args: {},
  handler: async (ctx) => {
    const place = await requireDemoPlace(ctx);
    return { enabled: true as const, ...(await buildCareDue(ctx, place._id)) };
  },
});

export const demoCarePlanAction = mutation({
  args: {
    planId: v.id("assetCarePlans"),
    action: v.union(
      v.literal("schedule"),
      v.literal("send_now"),
      v.literal("pause"),
      v.literal("resume"),
      v.literal("dismiss"),
      v.literal("callback")
    ),
    dueAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const place = await requireDemoPlace(ctx);
    const plan = await loadWorkspacePlan(ctx, place._id, args.planId);
    if (args.action === "schedule") {
      await scheduleCore(ctx, plan, args.dueAt, null);
      return { ok: true };
    }
    if (args.action === "send_now") {
      const fresh =
        plan.status === "scheduled" ? plan : await scheduleCore(ctx, plan, args.dueAt, null);
      return { ok: true, outcome: await sendCore(ctx, fresh, null) };
    }
    await lifecycleCore(ctx, plan, args.action, null);
    return { ok: true };
  },
});
