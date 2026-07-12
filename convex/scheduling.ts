import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMembership, AuthorizationError } from "./permissions";
import { recordEvent } from "./audit";
import { queueNotification } from "./marketplace";

// Authorized scheduling & dispatch surface (Task Group 03). Operates on the
// existing `bookings` (appointment) and `jobs` (assignment) tables plus the new
// `technicianAbsences` table, so it integrates with the customer booking flow
// instead of duplicating it. Every function is workspace-scoped, audited, and
// double-booking safe (Convex mutations are serializable, so read-then-insert
// within one mutation cannot race a concurrent assignment).

// The Thailand pilot timezone. Appointment windows are stored as local
// "YYYY-MM-DD" + "HH:MM" strings; converting to instants happens here so the
// offset lives in exactly one place.
const TZ = "+07:00";

function windowInstants(
  scheduledDate: string,
  startHHMM: string,
  endHHMM: string
): { start: number; end: number } | null {
  if (!scheduledDate || !startHHMM || !endHHMM) return null;
  const start = new Date(`${scheduledDate}T${startHHMM}:00${TZ}`).getTime();
  const end = new Date(`${scheduledDate}T${endHHMM}:00${TZ}`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return { start, end };
}

// Half-open interval overlap: [aStart, aEnd) intersects [bStart, bEnd).
function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function bookingWindowLabel(booking: Doc<"bookings">): string {
  return `${booking.scheduledDate} ${booking.arrivalWindowLabel}`.trim();
}

async function loadWorkspaceBooking(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  bookingId: Id<"bookings">
): Promise<Doc<"bookings">> {
  const booking = await ctx.db.get(bookingId);
  if (!booking || booking.placeId !== placeId) {
    throw new AuthorizationError("FORBIDDEN");
  }
  return booking;
}

async function loadWorkspaceTechnician(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  technicianId: Id<"technicians">
): Promise<Doc<"technicians">> {
  const tech = await ctx.db.get(technicianId);
  if (!tech || tech.placeId !== placeId) {
    throw new AuthorizationError("FORBIDDEN");
  }
  return tech;
}

// Recompute reminder timestamps for a booking at a given date/window.
function reminderTimes(scheduledDate: string, startHHMM: string) {
  const dayStart = new Date(`${scheduledDate}T09:00:00${TZ}`).getTime();
  const windowStart = new Date(`${scheduledDate}T${startHHMM}:00${TZ}`).getTime();
  return {
    reminder24hAt: Number.isNaN(dayStart) ? undefined : dayStart - 24 * 60 * 60 * 1000,
    reminderFinalAt: Number.isNaN(windowStart) ? undefined : windowStart - 60 * 60 * 1000,
  };
}

// ---------------------------------------------------------------------------
// Technicians & absences
// ---------------------------------------------------------------------------

export const listTechnicians = query({
  args: { placeId: v.id("places"), includeInactive: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "schedule.read");
    // Roster size is bounded by real staffing (a service business has tens of
    // technicians, not thousands), so collecting the place's roster and
    // filtering active in memory does not warrant its own compound index.
    const techs = await ctx.db
      .query("technicians")
      .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
      .collect();
    return techs
      .filter((t) => args.includeInactive || t.isActive)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const upsertTechnician = mutation({
  args: {
    placeId: v.id("places"),
    technicianId: v.optional(v.id("technicians")),
    userId: v.optional(v.id("users")),
    name: v.string(),
    phone: v.optional(v.string()),
    skills: v.optional(v.array(v.string())),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "schedule.write");
    const name = args.name.trim();
    if (!name) throw new ConvexError({ code: "INVALID", message: "Technician name is required." });
    const skills = (args.skills ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const now = Date.now();

    if (args.userId) {
      const linkedMembership = await ctx.db
        .query("memberships")
        .withIndex("by_user_place", (q) =>
          q.eq("userId", args.userId!).eq("placeId", args.placeId)
        )
        .unique();
      if (
        !linkedMembership ||
        linkedMembership.status !== "active" ||
        linkedMembership.role !== "technician"
      ) {
        throw new ConvexError({
          code: "INVALID",
          message: "Linked user must be an active technician member of this workspace.",
        });
      }
      const existingLink = await ctx.db
        .query("technicians")
        .withIndex("by_user_place", (q) =>
          q.eq("userId", args.userId!).eq("placeId", args.placeId)
        )
        .first();
      if (existingLink && existingLink._id !== args.technicianId) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "This user is already linked to another technician profile.",
        });
      }
    }

    if (args.technicianId) {
      const tech = await loadWorkspaceTechnician(ctx, args.placeId, args.technicianId);
      await ctx.db.patch(tech._id, {
        userId: args.userId ?? tech.userId,
        name,
        phone: args.phone,
        skills,
        isActive: args.isActive ?? tech.isActive,
      });
      await recordEvent(ctx, {
        placeId: args.placeId,
        actor: user,
        entityTable: "technicians",
        entityId: tech._id,
        action: "technician.updated",
        summary: `Technician ${name} updated`,
        data: { skills, isActive: args.isActive ?? tech.isActive },
      });
      return tech._id;
    }

    const techId = await ctx.db.insert("technicians", {
      placeId: args.placeId,
      userId: args.userId,
      name,
      phone: args.phone,
      skills,
      isActive: args.isActive ?? true,
      createdAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "technicians",
      entityId: techId,
      action: "technician.created",
      summary: `Technician ${name} added`,
      data: { skills },
    });
    return techId;
  },
});

export const setTechnicianAbsence = mutation({
  args: {
    placeId: v.id("places"),
    technicianId: v.id("technicians"),
    startAt: v.number(),
    endAt: v.number(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "schedule.write");
    await loadWorkspaceTechnician(ctx, args.placeId, args.technicianId);
    if (args.endAt <= args.startAt) {
      throw new ConvexError({ code: "INVALID", message: "Absence end must be after start." });
    }
    const now = Date.now();
    const absenceId = await ctx.db.insert("technicianAbsences", {
      placeId: args.placeId,
      technicianId: args.technicianId,
      startAt: args.startAt,
      endAt: args.endAt,
      reason: args.reason?.trim(),
      createdByUserId: user._id,
      createdAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "technicianAbsences",
      entityId: absenceId,
      action: "absence.created",
      summary: `Absence recorded (${new Date(args.startAt).toISOString()} → ${new Date(
        args.endAt
      ).toISOString()})`,
      data: { technicianId: args.technicianId, reason: args.reason?.trim() },
    });
    return absenceId;
  },
});

export const listAbsences = query({
  args: { placeId: v.id("places"), technicianId: v.optional(v.id("technicians")) },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "schedule.read");
    const rows = args.technicianId
      ? await ctx.db
          .query("technicianAbsences")
          .withIndex("by_technician", (q) => q.eq("technicianId", args.technicianId!))
          .collect()
      : await ctx.db
          .query("technicianAbsences")
          .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
          .collect();
    return rows.filter((r) => r.placeId === args.placeId).sort((a, b) => a.startAt - b.startAt);
  },
});

// ---------------------------------------------------------------------------
// Slot / eligibility engine
// ---------------------------------------------------------------------------

// Gather a technician's active (not completed/cancelled) job bookings so both
// the eligibility query and the assignment mutation share one definition of
// "busy".
async function activeAssignmentsForTechnician(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  technicianId: Id<"technicians">,
  excludeBookingId?: Id<"bookings">
): Promise<Array<{ start: number; end: number; bookingId: Id<"bookings"> }>> {
  const jobs = await ctx.db
    .query("jobs")
    .withIndex("by_technician", (q) => q.eq("technicianId", technicianId))
    .collect();
  const windows: Array<{ start: number; end: number; bookingId: Id<"bookings"> }> = [];
  for (const job of jobs) {
    if (job.placeId !== placeId) continue;
    if (job.status === "completed" || job.status === "cancelled") continue;
    if (excludeBookingId && job.bookingId === excludeBookingId) continue;
    const jb = await ctx.db.get(job.bookingId);
    if (!jb) continue;
    const w = windowInstants(jb.scheduledDate, jb.arrivalWindowStart, jb.arrivalWindowEnd);
    if (w) windows.push({ start: w.start, end: w.end, bookingId: jb._id });
  }
  return windows;
}

async function absenceWindowsForTechnician(
  ctx: QueryCtx | MutationCtx,
  technicianId: Id<"technicians">
): Promise<Array<{ start: number; end: number }>> {
  const rows = await ctx.db
    .query("technicianAbsences")
    .withIndex("by_technician", (q) => q.eq("technicianId", technicianId))
    .collect();
  return rows.map((r) => ({ start: r.startAt, end: r.endAt }));
}

// Explainable eligibility: for a target date + window (+ optional required
// skills), return every active technician annotated with whether they are
// eligible and, if not, the reasons. Satisfies "Eligible slot results explain
// why a technician is included/excluded."
export const getEligibleTechnicians = query({
  args: {
    placeId: v.id("places"),
    scheduledDate: v.string(),
    arrivalWindowStart: v.string(),
    arrivalWindowEnd: v.string(),
    requiredSkills: v.optional(v.array(v.string())),
    excludeBookingId: v.optional(v.id("bookings")),
  },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "schedule.read");
    const target = windowInstants(
      args.scheduledDate,
      args.arrivalWindowStart,
      args.arrivalWindowEnd
    );
    if (!target) {
      throw new ConvexError({ code: "INVALID", message: "Invalid date/time window." });
    }
    const required = (args.requiredSkills ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean);

    const techs = await ctx.db
      .query("technicians")
      .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
      .collect();

    const rows = await Promise.all(
      techs
        .filter((t) => t.isActive)
        .map(async (tech) => {
          const reasons: string[] = [];

          const missingSkills = required.filter((s) => !tech.skills.includes(s));
          if (missingSkills.length > 0) {
            reasons.push(`missing skills: ${missingSkills.join(", ")}`);
          }

          const absences = await absenceWindowsForTechnician(ctx, tech._id);
          if (absences.some((a) => intervalsOverlap(a.start, a.end, target.start, target.end))) {
            reasons.push("on leave during this window");
          }

          const assignments = await activeAssignmentsForTechnician(
            ctx,
            args.placeId,
            tech._id,
            args.excludeBookingId
          );
          const conflict = assignments.find((a) =>
            intervalsOverlap(a.start, a.end, target.start, target.end)
          );
          if (conflict) {
            reasons.push("already booked in this window");
          }

          return {
            technicianId: tech._id,
            name: tech.name,
            skills: tech.skills,
            eligible: reasons.length === 0,
            reasons,
          };
        })
    );

    return {
      window: bookingLabel(args),
      eligible: rows.filter((r) => r.eligible),
      excluded: rows.filter((r) => !r.eligible),
      all: rows,
    };
  },
});

function bookingLabel(args: {
  scheduledDate: string;
  arrivalWindowStart: string;
  arrivalWindowEnd: string;
}): string {
  return `${args.scheduledDate} ${args.arrivalWindowStart}–${args.arrivalWindowEnd}`;
}

// ---------------------------------------------------------------------------
// Assignment (double-booking safe)
// ---------------------------------------------------------------------------

export const assignTechnician = mutation({
  args: {
    placeId: v.id("places"),
    bookingId: v.id("bookings"),
    technicianId: v.id("technicians"),
    requiredSkills: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "jobs.assign");
    const booking = await loadWorkspaceBooking(ctx, args.placeId, args.bookingId);
    const tech = await loadWorkspaceTechnician(ctx, args.placeId, args.technicianId);
    if (!tech.isActive) {
      throw new ConvexError({ code: "INVALID", message: "Technician is not active." });
    }
    if (booking.status === "cancelled" || booking.status === "no_show") {
      throw new ConvexError({ code: "INVALID", message: "Cannot assign a cancelled booking." });
    }

    const target = windowInstants(
      booking.scheduledDate,
      booking.arrivalWindowStart,
      booking.arrivalWindowEnd
    );
    if (!target) {
      throw new ConvexError({
        code: "INVALID",
        message: "Booking has no scheduled window yet; reschedule it before assigning.",
      });
    }

    // Skill gate.
    const required = (args.requiredSkills ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const missingSkills = required.filter((s) => !tech.skills.includes(s));
    if (missingSkills.length > 0) {
      throw new ConvexError({
        code: "INVALID",
        message: `Technician is missing required skills: ${missingSkills.join(", ")}.`,
      });
    }

    // Absence gate.
    const absences = await absenceWindowsForTechnician(ctx, tech._id);
    if (absences.some((a) => intervalsOverlap(a.start, a.end, target.start, target.end))) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Technician is on leave during this window.",
      });
    }

    // Double-booking gate. Serializable transaction => two concurrent assigns
    // to the same window cannot both pass this check.
    const assignments = await activeAssignmentsForTechnician(
      ctx,
      args.placeId,
      tech._id,
      args.bookingId
    );
    if (assignments.some((a) => intervalsOverlap(a.start, a.end, target.start, target.end))) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Technician already has a job in this arrival window.",
      });
    }

    const now = Date.now();
    const existingJob = await ctx.db
      .query("jobs")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .first();

    let jobId: Id<"jobs">;
    if (existingJob) {
      await ctx.db.patch(existingJob._id, {
        technicianId: tech._id,
        technicianName: tech.name,
        assignedByUserId: user._id,
      });
      jobId = existingJob._id;
    } else {
      const item = booking.itemId ? await ctx.db.get(booking.itemId) : null;
      jobId = await ctx.db.insert("jobs", {
        placeId: booking.placeId,
        bookingId: args.bookingId,
        quoteId: booking.quoteId,
        technicianId: tech._id,
        technicianName: tech.name,
        assignedByUserId: user._id,
        status: "assigned",
        checklist:
          item?.booking?.checklist ??
          ["Confirm scope", "Take before photos", "Complete work", "Take after photos"],
        checklistDone: [],
        beforePhotos: [],
        afterPhotos: [],
        assignedAt: now,
      });
    }

    if (booking.status === "requested" || booking.status === "confirmed") {
      await ctx.db.patch(args.bookingId, { status: "assigned" });
    }

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "jobs",
      entityId: jobId,
      action: "job.assigned",
      summary: `Assigned ${tech.name} to ${bookingWindowLabel(booking)}`,
      data: { technicianId: tech._id, bookingId: args.bookingId },
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "bookings",
      entityId: args.bookingId,
      action: "appointment.assigned",
      summary: `Technician ${tech.name} assigned`,
      data: { technicianId: tech._id, jobId },
    });

    return { jobId, technicianId: tech._id };
  },
});

// ---------------------------------------------------------------------------
// Reschedule / cancel (preserve old + new, reason, actor, notifications)
// ---------------------------------------------------------------------------

export const rescheduleAppointment = mutation({
  args: {
    placeId: v.id("places"),
    bookingId: v.id("bookings"),
    scheduledDate: v.string(),
    arrivalWindowStart: v.string(),
    arrivalWindowEnd: v.string(),
    arrivalWindowLabel: v.string(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "schedule.write");
    const booking = await loadWorkspaceBooking(ctx, args.placeId, args.bookingId);
    if (booking.status === "completed" || booking.status === "cancelled") {
      throw new ConvexError({
        code: "INVALID",
        message: `A ${booking.status} appointment cannot be rescheduled.`,
      });
    }
    const reason = args.reason.trim();
    if (!reason) throw new ConvexError({ code: "INVALID", message: "A reschedule reason is required." });

    const newWindow = windowInstants(
      args.scheduledDate,
      args.arrivalWindowStart,
      args.arrivalWindowEnd
    );
    if (!newWindow) throw new ConvexError({ code: "INVALID", message: "Invalid new window." });

    // If a technician is already assigned, the new window must not collide with
    // their other jobs or an absence.
    const job = await ctx.db
      .query("jobs")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .first();
    if (job?.technicianId && job.status !== "cancelled" && job.status !== "completed") {
      const absences = await absenceWindowsForTechnician(ctx, job.technicianId);
      if (absences.some((a) => intervalsOverlap(a.start, a.end, newWindow.start, newWindow.end))) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "Assigned technician is on leave in the new window.",
        });
      }
      const assignments = await activeAssignmentsForTechnician(
        ctx,
        args.placeId,
        job.technicianId,
        args.bookingId
      );
      if (assignments.some((a) => intervalsOverlap(a.start, a.end, newWindow.start, newWindow.end))) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "Assigned technician has another job in the new window.",
        });
      }
    }

    const previous = {
      scheduledDate: booking.scheduledDate,
      arrivalWindowStart: booking.arrivalWindowStart,
      arrivalWindowEnd: booking.arrivalWindowEnd,
      arrivalWindowLabel: booking.arrivalWindowLabel,
    };
    const reminders = reminderTimes(args.scheduledDate, args.arrivalWindowStart);
    await ctx.db.patch(args.bookingId, {
      scheduledDate: args.scheduledDate,
      arrivalWindowStart: args.arrivalWindowStart,
      arrivalWindowEnd: args.arrivalWindowEnd,
      arrivalWindowLabel: args.arrivalWindowLabel,
      reminder24hAt: reminders.reminder24hAt,
      reminderFinalAt: reminders.reminderFinalAt,
      reminderStatus: "scheduled",
    });

    await queueNotification(ctx, {
      placeId: booking.placeId,
      bookingId: booking._id,
      contactId: booking.contactId,
      type: "reschedule",
      channel: booking.contactChannel,
      scheduledAt: Date.now(),
      message: `Your appointment was moved to ${args.scheduledDate} ${args.arrivalWindowLabel}. Reason: ${reason}.`,
    });

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "bookings",
      entityId: args.bookingId,
      action: "appointment.rescheduled",
      summary: `Rescheduled ${previous.scheduledDate} ${previous.arrivalWindowLabel} → ${args.scheduledDate} ${args.arrivalWindowLabel}`,
      data: { from: previous, to: {
        scheduledDate: args.scheduledDate,
        arrivalWindowStart: args.arrivalWindowStart,
        arrivalWindowEnd: args.arrivalWindowEnd,
        arrivalWindowLabel: args.arrivalWindowLabel,
      }, reason },
    });

    return args.bookingId;
  },
});

export const cancelAppointment = mutation({
  args: {
    placeId: v.id("places"),
    bookingId: v.id("bookings"),
    reason: v.string(),
    noShow: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "schedule.write");
    const booking = await loadWorkspaceBooking(ctx, args.placeId, args.bookingId);
    if (booking.status === "completed") {
      throw new ConvexError({ code: "INVALID", message: "A completed appointment cannot be cancelled." });
    }
    if (booking.status === "cancelled" || booking.status === "no_show") {
      return args.bookingId; // idempotent
    }
    const reason = args.reason.trim();
    if (!reason) throw new ConvexError({ code: "INVALID", message: "A cancellation reason is required." });

    const nextStatus = args.noShow ? "no_show" : "cancelled";
    await ctx.db.patch(args.bookingId, { status: nextStatus });

    // Cancel the attached job so it drops out of the dispatch board and frees
    // the technician for double-booking checks.
    const job = await ctx.db
      .query("jobs")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .first();
    if (job && job.status !== "completed" && job.status !== "cancelled") {
      await ctx.db.patch(job._id, { status: "cancelled" });
    }

    // Cancel any still-queued lifecycle notifications for this booking so we do
    // not send a reminder for a cancelled appointment.
    const queued = await ctx.db
      .query("notifications")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .collect();
    const nowTs = Date.now();
    for (const n of queued) {
      if (n.status === "queued" && n.type !== "cancellation") {
        await ctx.db.patch(n._id, { status: "cancelled", updatedAt: nowTs, processedAt: nowTs });
      }
    }

    if (!args.noShow) {
      await queueNotification(ctx, {
        placeId: booking.placeId,
        bookingId: booking._id,
        contactId: booking.contactId,
        type: "cancellation",
        channel: booking.contactChannel,
        scheduledAt: Date.now(),
        message: `Your appointment on ${bookingWindowLabel(booking)} has been cancelled. Reason: ${reason}.`,
      });
    }

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "bookings",
      entityId: args.bookingId,
      action: args.noShow ? "appointment.no_show" : "appointment.cancelled",
      summary: `${args.noShow ? "Marked no-show" : "Cancelled"} — ${reason}`,
      data: { from: booking.status, to: nextStatus, reason },
    });

    return args.bookingId;
  },
});

// ---------------------------------------------------------------------------
// History / calendar reads
// ---------------------------------------------------------------------------

// Full immutable appointment history: booking events + the attached job's
// events, merged in chronological order. Calendar and job/customer histories
// are all derived from this same audit log, so they cannot disagree.
export const getAppointmentHistory = query({
  args: { placeId: v.id("places"), bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "schedule.read");
    const booking = await loadWorkspaceBooking(ctx, args.placeId, args.bookingId);
    const job = await ctx.db
      .query("jobs")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .first();

    const bookingEvents = await ctx.db
      .query("auditEvents")
      .withIndex("by_entity", (q) => q.eq("entityTable", "bookings").eq("entityId", args.bookingId))
      .collect();
    const jobEvents = job
      ? await ctx.db
          .query("auditEvents")
          .withIndex("by_entity", (q) => q.eq("entityTable", "jobs").eq("entityId", job._id))
          .collect()
      : [];

    const timeline = [...bookingEvents, ...jobEvents].sort((a, b) => a.createdAt - b.createdAt);
    return { booking, job, timeline };
  },
});

// Dispatcher day/week board: appointments in a date range plus their
// assignment state. Read-scoped to the workspace.
export const listAppointments = query({
  args: {
    placeId: v.id("places"),
    fromDate: v.optional(v.string()),
    toDate: v.optional(v.string()),
    unassignedOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "schedule.read");
    const hasDateRange = Boolean(args.fromDate || args.toDate);
    // The dispatch board is a bounded, indexed date-range read. ISO dates sort
    // lexicographically, so the compound index avoids scanning a workspace's
    // full booking history while still returning old requested windows
    // correctly. The UI intentionally caps one board response at 1,000 rows.
    const scheduledBookings = await ctx.db
      .query("bookings")
      .withIndex("by_place_scheduled", (q) => {
        const placeRange = q.eq("placeId", args.placeId);
        if (args.fromDate && args.toDate) {
          return placeRange
            .gte("scheduledDate", args.fromDate)
            .lte("scheduledDate", args.toDate);
        }
        if (args.fromDate) return placeRange.gte("scheduledDate", args.fromDate);
        if (args.toDate) return placeRange.lte("scheduledDate", args.toDate);
        return placeRange;
      })
      .order(hasDateRange ? "asc" : "desc")
      .take(1000);

    // Quote-accepted work enters the scheduling queue with scheduledDate="".
    // A date range excludes that index key, but dispatchers must not lose the
    // unscheduled queue while viewing a day/week board. Read it explicitly and
    // keep the combined response within the same 1,000-row contract.
    const unscheduledBookings =
      hasDateRange && scheduledBookings.length < 1000
        ? await ctx.db
            .query("bookings")
            .withIndex("by_place_scheduled", (q) =>
              q.eq("placeId", args.placeId).eq("scheduledDate", "")
            )
            .order("desc")
            .take(1000 - scheduledBookings.length)
        : [];
    const bookings = [...unscheduledBookings, ...scheduledBookings];

    const rows = await Promise.all(
      bookings.map(async (b) => {
        const job = await ctx.db
          .query("jobs")
          .withIndex("by_booking", (q) => q.eq("bookingId", b._id))
          .first();
        const assigned = !!(job?.technicianId && job.status !== "cancelled");
        return {
          booking: b,
          jobId: job?._id,
          technicianId: job?.technicianId,
          technicianName: job?.technicianName,
          jobStatus: job?.status,
          assigned,
        };
      })
    );

    return {
      appointments: args.unassignedOnly ? rows.filter((r) => !r.assigned) : rows,
      total: rows.length,
      unassigned: rows.filter((r) => !r.assigned).length,
    };
  },
});
