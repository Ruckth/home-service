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

const OWNER = { subject: "owner-f", name: "Owner", email: "owner-f@example.com" };

async function seedPlace(t: ReturnType<typeof convexTest>): Promise<Id<"places">> {
  return t.run(async (ctx) =>
    ctx.db.insert("places", {
      name: "Field Co",
      slug: "field-co",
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

async function ownerOf(t: ReturnType<typeof convexTest>, placeId: Id<"places">) {
  const owner = t.withIdentity(OWNER);
  await owner.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId });
  return owner;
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
      arrivalWindowLabel: "Morning",
      durationMinutes: 120,
      priceTotal: 1500,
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

async function assignedJob(
  t: ReturnType<typeof convexTest>,
  owner: ReturnType<ReturnType<typeof convexTest>["withIdentity"]>,
  placeId: Id<"places">,
  bookingId: Id<"bookings">
): Promise<Id<"jobs">> {
  const tech = await owner.mutation(api.scheduling.upsertTechnician, {
    placeId,
    name: "Ann",
    skills: [],
  });
  const { jobId } = await owner.mutation(api.scheduling.assignTechnician, {
    placeId,
    bookingId,
    technicianId: tech,
  });
  return jobId;
}

describe("field service: completion gates + override", () => {
  test("completion blocked without photos/checklist/summary, then allowed with override", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await insertBooking(t, placeId);
    const jobId = await assignedJob(t, owner, placeId, bookingId);

    // Missing everything → blocked.
    await expect(
      owner.mutation(api.fieldService.completeJob, {
        placeId,
        jobId,
        completionSummary: "done",
      })
    ).rejects.toThrow();

    // Owner has override.complete; override with a reason succeeds and is audited.
    const res = await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId,
      completionSummary: "done",
      override: true,
      overrideReason: "photos taken offline, customer confirmed",
    });
    expect(res.override).toBe(true);

    const detail = await owner.query(api.fieldService.getJobDetail, { placeId, jobId });
    expect(detail.job.status).toBe("completed");
    expect(detail.booking?.status).toBe("completed");
    expect(detail.timeline.some((e) => e.action === "job.completed_override")).toBe(true);
  });

  test("technician cannot override completion gate", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    await owner.mutation(api.workspace.inviteMember, {
      placeId,
      email: "tech@example.com",
      role: "technician",
    });
    const techUser = t.withIdentity({ subject: "tech-f", email: "tech@example.com" });
    await techUser.mutation(api.workspace.ensureUser, {});

    const bookingId = await insertBooking(t, placeId);
    const jobId = await assignedJob(t, owner, placeId, bookingId);

    await expect(
      techUser.mutation(api.fieldService.completeJob, {
        placeId,
        jobId,
        completionSummary: "done",
        override: true,
        overrideReason: "trust me",
      })
    ).rejects.toThrow();
  });

  test("gates satisfied → completion succeeds without override", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await insertBooking(t, placeId);
    const jobId = await assignedJob(t, owner, placeId, bookingId);

    const job = await t.run(async (ctx) => ctx.db.get(jobId));
    const allIdx = (job!.checklist as string[]).map((_, i) => i);
    await owner.mutation(api.fieldService.saveJobProgress, {
      placeId,
      jobId,
      beforePhotoUrl: "https://img/before.jpg",
      afterPhotoUrl: "https://img/after.jpg",
      checklistDone: allIdx,
    });
    const res = await owner.mutation(api.fieldService.completeJob, {
      placeId,
      jobId,
      completionSummary: "Cleaned and tested unit.",
    });
    expect(res.override).toBe(false);
    // Retention follow-up is scheduled exactly once.
    expect(res.retention?.scheduled).toBe(true);
  });
});

describe("field service: quote versioning + approval evidence", () => {
  test("new version supersedes old and old approval no longer applies", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);

    const v1 = await owner.mutation(api.fieldService.createQuoteVersion, {
      placeId,
      title: "Repair",
      lineItems: [{ label: "Compressor", qty: 1, unitPrice: 5000 }],
    });
    expect(v1.version).toBe(1);
    expect(v1.total).toBe(5000);

    const v1Token = await t.run(async (ctx) => (await ctx.db.get(v1.quoteId))!.token!);

    const v2 = await owner.mutation(api.fieldService.createQuoteVersion, {
      placeId,
      supersedesQuoteId: v1.quoteId,
      title: "Repair (revised)",
      lineItems: [
        { label: "Compressor", qty: 1, unitPrice: 5000 },
        { label: "Gas refill", qty: 2, unitPrice: 750 },
      ],
    });
    expect(v2.version).toBe(2);
    expect(v2.total).toBe(6500);

    // Old version is superseded → cannot be accepted.
    await expect(
      t.mutation(api.marketplace.acceptQuoteByToken, { token: v1Token })
    ).rejects.toThrow();

    // New version accepts and records approval evidence tied to v2.
    const v2Token = await t.run(async (ctx) => (await ctx.db.get(v2.quoteId))!.token!);
    await t.mutation(api.marketplace.acceptQuoteByToken, {
      token: v2Token,
      approverName: "Nok",
      approverContact: "081-000-0000",
      note: "approved by phone",
    });
    const v2Doc = await t.run(async (ctx) => ctx.db.get(v2.quoteId));
    expect(v2Doc?.approval?.decision).toBe("accepted");
    expect(v2Doc?.approval?.version).toBe(2);
    expect(v2Doc?.approval?.approverName).toBe("Nok");
  });
});

describe("field service: invoices — numbering + idempotency", () => {
  test("issuing is idempotent per key and numbers are unique/monotonic", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await insertBooking(t, placeId, { status: "completed" });

    const first = await owner.mutation(api.fieldService.issueInvoice, {
      placeId,
      bookingId,
      idempotencyKey: "issue-1",
    });
    const retry = await owner.mutation(api.fieldService.issueInvoice, {
      placeId,
      bookingId,
      idempotencyKey: "issue-1",
    });
    expect(retry.deduped).toBe(true);
    expect(retry.invoiceId).toBe(first.invoiceId);

    // A different invoice gets the next sequence number.
    const second = await owner.mutation(api.fieldService.issueInvoice, {
      placeId,
      lineItems: [{ label: "Callout", qty: 1, unitPrice: 300 }],
      idempotencyKey: "issue-2",
    });
    expect(second.number).not.toBe(first.number);

    const all = await owner.query(api.fieldService.listInvoices, { placeId });
    expect(all.length).toBe(2);
    const seqs = all.map((i) => i.sequence).sort();
    expect(seqs).toEqual([1, 2]);
  });

  test("tax and totals are server-calculated integers", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const res = await owner.mutation(api.fieldService.issueInvoice, {
      placeId,
      lineItems: [
        { label: "Labor", qty: 2, unitPrice: 500 },
        { label: "Parts", qty: 1, unitPrice: 1000 },
      ],
      discount: 200,
      taxRate: 0.07,
    });
    // subtotal 2000, minus 200 = 1800, +7% tax 126 = 1926.
    expect(res.total).toBe(1926);
  });

  test("paid invoice cannot be voided", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await insertBooking(t, placeId, { status: "completed" });
    const inv = await owner.mutation(api.fieldService.issueInvoice, { placeId, bookingId });
    await owner.mutation(api.fieldService.recordManualPayment, {
      placeId,
      bookingId,
      invoiceId: inv.invoiceId,
      method: "cash",
    });
    await expect(
      owner.mutation(api.fieldService.voidInvoice, {
        placeId,
        invoiceId: inv.invoiceId,
        reason: "mistake",
      })
    ).rejects.toThrow();
  });

  test("payment rejects mismatched invoices and non-positive amounts", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const firstBooking = await insertBooking(t, placeId, { status: "completed" });
    const secondBooking = await insertBooking(t, placeId, {
      status: "completed",
      scheduledDate: "2026-08-02",
    });
    const invoice = await owner.mutation(api.fieldService.issueInvoice, {
      placeId,
      bookingId: firstBooking,
    });

    await expect(
      owner.mutation(api.fieldService.recordManualPayment, {
        placeId,
        bookingId: secondBooking,
        invoiceId: invoice.invoiceId,
        method: "cash",
      })
    ).rejects.toThrow();
    await expect(
      owner.mutation(api.fieldService.recordManualPayment, {
        placeId,
        bookingId: secondBooking,
        method: "cash",
        amount: 0,
      })
    ).rejects.toThrow();
  });
});

describe("field service: authorization", () => {
  test("technician users can access only jobs assigned to their linked profile", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    await owner.mutation(api.workspace.inviteMember, {
      placeId,
      email: "linked-tech@example.com",
      role: "technician",
    });
    const technicianUser = t.withIdentity({
      subject: "linked-tech",
      email: "linked-tech@example.com",
      name: "Linked Tech",
    });
    const { userId } = await technicianUser.mutation(api.workspace.ensureUser, {});

    const ownProfile = await owner.mutation(api.scheduling.upsertTechnician, {
      placeId,
      name: "Linked Tech",
      skills: [],
      userId,
    });
    const otherProfile = await owner.mutation(api.scheduling.upsertTechnician, {
      placeId,
      name: "Other Tech",
      skills: [],
    });
    const ownBooking = await insertBooking(t, placeId);
    const otherBooking = await insertBooking(t, placeId, {
      scheduledDate: "2026-08-02",
    });
    const own = await owner.mutation(api.scheduling.assignTechnician, {
      placeId,
      bookingId: ownBooking,
      technicianId: ownProfile,
    });
    const other = await owner.mutation(api.scheduling.assignTechnician, {
      placeId,
      bookingId: otherBooking,
      technicianId: otherProfile,
    });

    await expect(
      technicianUser.query(api.fieldService.getJobDetail, {
        placeId,
        jobId: own.jobId,
      })
    ).resolves.toBeDefined();
    await expect(
      technicianUser.query(api.fieldService.getJobDetail, {
        placeId,
        jobId: other.jobId,
      })
    ).rejects.toThrow();
    const visible = await technicianUser.query(api.fieldService.listTechnicianJobs, {
      placeId,
    });
    expect(visible.map((row) => row.job._id)).toEqual([own.jobId]);
  });

  test("cross-workspace job id cannot be read", async () => {
    const t = convexTest(schema, modules);
    const placeId = await seedPlace(t);
    const owner = await ownerOf(t, placeId);
    const bookingId = await insertBooking(t, placeId);
    const jobId = await assignedJob(t, owner, placeId, bookingId);

    const other = await t.run(async (ctx) =>
      ctx.db.insert("places", {
        name: "Other",
        slug: "other-f",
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
    const intruder = t.withIdentity({ subject: "intruder-f", email: "z@example.com" });
    await intruder.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: other });
    await expect(
      intruder.query(api.fieldService.getJobDetail, { placeId: other, jobId })
    ).rejects.toThrow();
  });
});

// Exercises the technicians.by_user_place and jobs.by_place_status compound
// indexes introduced for scalability: a technician's profile lookup must stay
// scoped to (userId, placeId), not just userId, and a workspace's "today"
// board must only surface in-flight job statuses.
describe("field service: compound-index scoping", () => {
  test("listTechnicianJobs scopes the technician-by-user lookup per workspace and excludes completed jobs", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t);
    const placeB = await t.run(async (ctx) =>
      ctx.db.insert("places", {
        name: "Field Co B",
        slug: "field-co-b",
        tagline: "",
        description: "",
        city: "Bangkok",
        area: "Central",
        coverImageUrl: "https://example.com/c2.jpg",
        galleryImageUrls: [],
        isActive: true,
        createdAt: Date.now(),
      })
    );
    const ownerA = await ownerOf(t, placeA);
    const ownerB = t.withIdentity({ subject: "owner-f", name: "Owner", email: "owner-f@example.com" });
    await ownerB.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeB });

    // Same person holds a technician profile at two different workspaces.
    await ownerA.mutation(api.workspace.inviteMember, {
      placeId: placeA,
      email: "cross-place-tech@example.com",
      role: "technician",
    });
    await ownerB.mutation(api.workspace.inviteMember, {
      placeId: placeB,
      email: "cross-place-tech@example.com",
      role: "technician",
    });
    const techUser = t.withIdentity({
      subject: "cross-place-tech",
      email: "cross-place-tech@example.com",
      name: "Cross Tech",
    });
    const { userId } = await techUser.mutation(api.workspace.ensureUser, {});

    const profileA = await ownerA.mutation(api.scheduling.upsertTechnician, {
      placeId: placeA,
      name: "Cross Tech",
      skills: [],
      userId,
    });
    const profileB = await ownerB.mutation(api.scheduling.upsertTechnician, {
      placeId: placeB,
      name: "Cross Tech",
      skills: [],
      userId,
    });

    const bookingA1 = await insertBooking(t, placeA, { scheduledDate: "2026-09-01" });
    const bookingA2 = await insertBooking(t, placeA, { scheduledDate: "2026-09-02" });
    const jobA1 = await ownerA.mutation(api.scheduling.assignTechnician, {
      placeId: placeA,
      bookingId: bookingA1,
      technicianId: profileA,
    });
    const jobA2 = await ownerA.mutation(api.scheduling.assignTechnician, {
      placeId: placeA,
      bookingId: bookingA2,
      technicianId: profileA,
    });
    // Complete jobA2 so it must drop out of the active board.
    await ownerA.mutation(api.fieldService.completeJob, {
      placeId: placeA,
      jobId: jobA2.jobId,
      completionSummary: "done",
      override: true,
      overrideReason: "test override",
    });

    const bookingB = await insertBooking(t, placeB, { scheduledDate: "2026-09-01" });
    const jobB = await ownerB.mutation(api.scheduling.assignTechnician, {
      placeId: placeB,
      bookingId: bookingB,
      technicianId: profileB,
    });

    const visibleAtA = await techUser.query(api.fieldService.listTechnicianJobs, {
      placeId: placeA,
    });
    expect(visibleAtA.map((row) => row.job._id)).toEqual([jobA1.jobId]);

    const visibleAtB = await techUser.query(api.fieldService.listTechnicianJobs, {
      placeId: placeB,
    });
    expect(visibleAtB.map((row) => row.job._id)).toEqual([jobB.jobId]);
  });
});
