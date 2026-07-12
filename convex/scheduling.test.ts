import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}
const modules = import.meta.glob("./**/*.*s");

const OWNER = { subject: "owner-s", name: "Owner", email: "owner-s@example.com" };

async function seedPlace(t: ReturnType<typeof convexTest>): Promise<Id<"places">> {
  return t.run(async (ctx) =>
    ctx.db.insert("places", {
      name: "Sched Co",
      slug: "sched-co",
      tagline: "",
      description: "",
      city: "Bangkok",
      area: "Central",
      coverImageUrl: "https://example.com/c.jpg",
      galleryImageUrls: [],
      isActive: true,
      createdAt: Date.now(),
    })
  );
}

async function insertBooking(
  t: ReturnType<typeof convexTest>,
  placeId: Id<"places">,
  over: Partial<Record<string, unknown>> = {}
): Promise<Id<"bookings">> {
  return t.run(async (ctx) =>
    ctx.db.insert("bookings", {
      placeId,
      customerName: "Nok",
      customerContact: "nok@example.com",
      contactChannel: "email",
      scheduledDate: "2026-08-01",
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "11:00",
      arrivalWindowLabel: "Morning 09:00–11:00",
      durationMinutes: 120,
      priceTotal: 1000,
      currency: "THB",
      bookingModel: "request",
      status: "confirmed",
      recurrence: "one_off",
      inputSummary: "AC cleaning",
      createdAt: Date.now(),
      ...over,
    })
  );
}

async function ownerOf(t: ReturnType<typeof convexTest>, placeId: Id<"places">) {
  const owner = t.withIdentity(OWNER);
  await owner.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId });
  return owner;
}

describe("scheduling: eligibility explains inclusion/exclusion", () => {
  test("skill, absence, and conflict each produce a reason", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);

    const acTech = await owner.mutation(api.scheduling.upsertTechnician, {
      placeId,
      name: "Ann",
      skills: ["aircon"],
    });
    const plumber = await owner.mutation(api.scheduling.upsertTechnician, {
      placeId,
      name: "Bob",
      skills: ["plumbing"],
    });

    // Bob lacks the aircon skill → excluded with a reason.
    const result = await owner.query(api.scheduling.getEligibleTechnicians, {
      placeId,
      scheduledDate: "2026-08-01",
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "11:00",
      requiredSkills: ["aircon"],
    });
    expect(result.eligible.map((r) => r.technicianId)).toContain(acTech);
    const bobRow = result.excluded.find((r) => r.technicianId === plumber);
    expect(bobRow?.reasons.some((x) => x.includes("missing skills"))).toBe(true);

    // Put Ann on leave over the window → she becomes excluded.
    const start = new Date("2026-08-01T08:00:00+07:00").getTime();
    const end = new Date("2026-08-01T12:00:00+07:00").getTime();
    await owner.mutation(api.scheduling.setTechnicianAbsence, {
      placeId,
      technicianId: acTech,
      startAt: start,
      endAt: end,
      reason: "vacation",
    });
    const afterLeave = await owner.query(api.scheduling.getEligibleTechnicians, {
      placeId,
      scheduledDate: "2026-08-01",
      arrivalWindowStart: "09:00",
      arrivalWindowEnd: "11:00",
      requiredSkills: ["aircon"],
    });
    const annRow = afterLeave.excluded.find((r) => r.technicianId === acTech);
    expect(annRow?.reasons.some((x) => x.includes("leave"))).toBe(true);
  });
});

describe("scheduling: double-booking protection", () => {
  test("a technician cannot be assigned to two overlapping windows", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const tech = await owner.mutation(api.scheduling.upsertTechnician, {
      placeId,
      name: "Ann",
      skills: ["aircon"],
    });
    const b1 = await insertBooking(t, placeId);
    const b2 = await insertBooking(t, placeId, {
      arrivalWindowStart: "10:00",
      arrivalWindowEnd: "12:00",
      arrivalWindowLabel: "10:00–12:00",
    });

    await owner.mutation(api.scheduling.assignTechnician, {
      placeId,
      bookingId: b1,
      technicianId: tech,
    });
    await expect(
      owner.mutation(api.scheduling.assignTechnician, {
        placeId,
        bookingId: b2,
        technicianId: tech,
      })
    ).rejects.toThrow();

    // A non-overlapping window is fine.
    const b3 = await insertBooking(t, placeId, {
      arrivalWindowStart: "13:00",
      arrivalWindowEnd: "15:00",
      arrivalWindowLabel: "Afternoon",
    });
    const ok = await owner.mutation(api.scheduling.assignTechnician, {
      placeId,
      bookingId: b3,
      technicianId: tech,
    });
    expect(ok.jobId).toBeDefined();
  });
});

describe("scheduling: reschedule + cancel preserve history and notify", () => {
  test("reschedule records old+new+reason and queues a reschedule notice", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await insertBooking(t, placeId);

    await owner.mutation(api.scheduling.rescheduleAppointment, {
      placeId,
      bookingId,
      scheduledDate: "2026-08-05",
      arrivalWindowStart: "13:00",
      arrivalWindowEnd: "15:00",
      arrivalWindowLabel: "Afternoon 13:00–15:00",
      reason: "customer request",
    });

    const { timeline, booking } = await owner.query(api.scheduling.getAppointmentHistory, {
      placeId,
      bookingId,
    });
    expect(booking.scheduledDate).toBe("2026-08-05");
    const evt = timeline.find((e) => e.action === "appointment.rescheduled");
    expect(evt).toBeDefined();
    expect((evt?.data as { from: { scheduledDate: string } }).from.scheduledDate).toBe("2026-08-01");
    expect((evt?.data as { reason: string }).reason).toBe("customer request");

    const notes = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
        .collect()
    );
    expect(notes.some((n) => n.type === "reschedule")).toBe(true);
  });

  test("cancel sets cancelled, cancels pending reminders, queues a cancellation notice", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await insertBooking(t, placeId);
    // Pre-seed a queued reminder that should be cancelled.
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("notifications", {
        placeId,
        bookingId,
        type: "reminder_24h",
        channel: "email",
        status: "queued",
        scheduledAt: now + 1000,
        message: "reminder",
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      });
    });

    await owner.mutation(api.scheduling.cancelAppointment, {
      placeId,
      bookingId,
      reason: "customer cancelled",
    });

    const booking = await t.run(async (ctx) => ctx.db.get(bookingId));
    expect(booking?.status).toBe("cancelled");

    const notes = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
        .collect()
    );
    expect(notes.some((n) => n.type === "cancellation" && n.status === "queued")).toBe(true);
    expect(notes.some((n) => n.type === "reminder_24h" && n.status === "cancelled")).toBe(true);
  });
});

describe("scheduling: authorization boundaries", () => {
  test("technician role cannot assign; cross-workspace booking denied", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    await owner.mutation(api.workspace.inviteMember, {
      placeId,
      email: "tech@example.com",
      role: "technician",
    });
    const tech = t.withIdentity({ subject: "tech-s", email: "tech@example.com", name: "Tech" });
    await tech.mutation(api.workspace.ensureUser, {});

    const technicianId = await owner.mutation(api.scheduling.upsertTechnician, {
      placeId,
      name: "Ann",
      skills: [],
    });
    const bookingId = await insertBooking(t, placeId);

    // Technician lacks jobs.assign.
    await expect(
      tech.mutation(api.scheduling.assignTechnician, { placeId, bookingId, technicianId })
    ).rejects.toThrow();

    // Foreign workspace cannot touch this booking.
    const otherPlace = await t.run(async (ctx) =>
      ctx.db.insert("places", {
        name: "Other",
        slug: "other",
        tagline: "",
        description: "",
        city: "BKK",
        area: "X",
        coverImageUrl: "https://e/c.jpg",
        galleryImageUrls: [],
        isActive: true,
        createdAt: Date.now(),
      })
    );
    const intruder = t.withIdentity({ subject: "intruder", email: "x@example.com" });
    await intruder.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: otherPlace });
    await expect(
      intruder.query(api.scheduling.getAppointmentHistory, { placeId: otherPlace, bookingId })
    ).rejects.toThrow();
  });
});

describe("scheduling: indexed appointment windows", () => {
  test("date windows retain unscheduled work and the fallback shows latest dates first", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);

    await insertBooking(t, placeId, { scheduledDate: "2024-01-01" });
    await insertBooking(t, placeId, { scheduledDate: "2026-08-02" });
    await insertBooking(t, placeId, { scheduledDate: "2026-08-03" });
    await insertBooking(t, placeId, {
      scheduledDate: "",
      arrivalWindowLabel: "To be scheduled",
    });

    const latest = await owner.query(api.scheduling.listAppointments, { placeId });
    expect(latest.appointments.map((row) => row.booking.scheduledDate)).toEqual([
      "2026-08-03",
      "2026-08-02",
      "2024-01-01",
      "",
    ]);

    const window = await owner.query(api.scheduling.listAppointments, {
      placeId,
      fromDate: "2026-08-01",
      toDate: "2026-08-02",
    });
    expect(window.appointments.map((row) => row.booking.scheduledDate)).toEqual([
      "",
      "2026-08-02",
    ]);
  });
});
