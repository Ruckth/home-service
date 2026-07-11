import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

// `import.meta.glob` is a Vite macro (must be called literally so Vite can
// statically transform it). Declare its type here to avoid depending on
// vite/client types in the project-wide tsconfig.
declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}

// Load every Convex module (incl. _generated) so api.* references resolve.
const modules = import.meta.glob("./**/*.*s");

async function seedPlace(
  t: ReturnType<typeof convexTest>,
  name: string
): Promise<Id<"places">> {
  return t.run(async (ctx) =>
    ctx.db.insert("places", {
      name,
      slug: name.toLowerCase().replace(/\s+/g, "-"),
      tagline: "",
      description: "",
      city: "Bangkok",
      area: "Central",
      coverImageUrl: "https://example.com/cover.jpg",
      galleryImageUrls: [],
      isActive: true,
      createdAt: Date.now(),
    })
  );
}

const OWNER_A = { subject: "owner-a", name: "Owner A", email: "owner-a@example.com" };
const OWNER_B = { subject: "owner-b", name: "Owner B", email: "owner-b@example.com" };

function manualLeadArgs(placeId: Id<"places">, over: Partial<Record<string, unknown>> = {}) {
  return {
    placeId,
    customerName: "Somchai",
    customerContact: "081-234-5678",
    contactChannel: "phone" as const,
    problem: "Aircon not cooling",
    ...over,
  };
}

describe("tenant boundaries & roles", () => {
  test("unauthenticated callers are rejected", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t, "Alpha");
    await expect(
      t.mutation(api.leadsCrm.createManualLead, manualLeadArgs(placeA))
    ).rejects.toThrow();
  });

  test("a member of workspace A cannot read or write workspace B", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t, "Alpha");
    const placeB = await seedPlace(t, "Beta");
    const ownerA = t.withIdentity(OWNER_A);
    const ownerB = t.withIdentity(OWNER_B);
    await ownerA.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeA });
    await ownerB.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeB });

    // Owner A owns A but has no membership in B.
    await expect(
      ownerA.mutation(api.leadsCrm.createManualLead, manualLeadArgs(placeB))
    ).rejects.toThrow();
    await expect(
      ownerA.query(api.leadsCrm.listWorkspaceLeads, { placeId: placeB })
    ).rejects.toThrow();
  });

  test("cross-workspace lead ids cannot be read via detail", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t, "Alpha");
    const placeB = await seedPlace(t, "Beta");
    const ownerA = t.withIdentity(OWNER_A);
    const ownerB = t.withIdentity(OWNER_B);
    await ownerA.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeA });
    await ownerB.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeB });
    const { leadId: leadB } = await ownerB.mutation(
      api.leadsCrm.createManualLead,
      manualLeadArgs(placeB)
    );

    // Owner A supplies their own placeId with B's leadId → still denied.
    await expect(
      ownerA.query(api.leadsCrm.getLeadDetail, { placeId: placeA, leadId: leadB })
    ).rejects.toThrow();
  });

  test("technician can read but not write; dispatcher can write", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t, "Alpha");
    const ownerA = t.withIdentity(OWNER_A);
    await ownerA.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeA });
    await ownerA.mutation(api.workspace.inviteMember, {
      placeId: placeA,
      email: "tech@example.com",
      role: "technician",
    });
    await ownerA.mutation(api.workspace.inviteMember, {
      placeId: placeA,
      email: "dispatch@example.com",
      role: "dispatcher",
    });

    const tech = t.withIdentity({ subject: "tech-1", email: "tech@example.com", name: "Tech" });
    // Provision/relink the placeholder invite to the real identity.
    await tech.mutation(api.workspace.ensureUser, {});
    // Technician write is forbidden…
    await expect(
      tech.mutation(api.leadsCrm.createManualLead, manualLeadArgs(placeA))
    ).rejects.toThrow();
    // …but read is allowed.
    const readback = await tech.query(api.leadsCrm.listWorkspaceLeads, { placeId: placeA });
    expect(readback.leads).toEqual([]);

    const dispatch = t.withIdentity({ subject: "disp-1", email: "dispatch@example.com", name: "Disp" });
    const created = await dispatch.mutation(
      api.leadsCrm.createManualLead,
      manualLeadArgs(placeA)
    );
    expect(created.leadId).toBeDefined();

    // Technician cannot export; dispatcher can.
    await expect(
      tech.query(api.leadsCrm.exportLeadsCsv, { placeId: placeA })
    ).rejects.toThrow();
    const csv = await dispatch.query(api.leadsCrm.exportLeadsCsv, { placeId: placeA });
    expect(csv.count).toBe(1);
  });
});

describe("idempotent + manual lead intake", () => {
  test("same idempotency key creates exactly one lead", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t, "Alpha");
    const ownerA = t.withIdentity(OWNER_A);
    await ownerA.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeA });

    const args = manualLeadArgs(placeA, { idempotencyKey: "intake-123" });
    const first = await ownerA.mutation(api.leadsCrm.createManualLead, args);
    const second = await ownerA.mutation(api.leadsCrm.createManualLead, args);

    expect(second.deduped).toBe(true);
    expect(second.leadId).toBe(first.leadId);

    const count = await t.run(async (ctx) => {
      const rows = await ctx.db
        .query("leads")
        .withIndex("by_place", (q) => q.eq("placeId", placeA))
        .collect();
      return rows.length;
    });
    expect(count).toBe(1);
  });

  test("second lead for same contact records a duplicate hint", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t, "Alpha");
    const ownerA = t.withIdentity(OWNER_A);
    await ownerA.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeA });

    const first = await ownerA.mutation(api.leadsCrm.createManualLead, manualLeadArgs(placeA));
    const second = await ownerA.mutation(
      api.leadsCrm.createManualLead,
      manualLeadArgs(placeA, { problem: "Second issue" })
    );
    expect(second.duplicateOfLeadId).toBe(first.leadId);
  });
});

describe("lead lifecycle + audit reconciliation", () => {
  test("qualify → classify → lost → reopen leaves an immutable timeline", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t, "Alpha");
    const ownerA = t.withIdentity(OWNER_A);
    await ownerA.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeA });
    const { leadId } = await ownerA.mutation(
      api.leadsCrm.createManualLead,
      manualLeadArgs(placeA)
    );

    await ownerA.mutation(api.leadsCrm.transitionLeadStatus, {
      placeId: placeA,
      leadId,
      status: "qualified",
    });
    await ownerA.mutation(api.leadsCrm.classifyLeadPricePath, {
      placeId: placeA,
      leadId,
      pricePath: "fixed_price",
    });
    await ownerA.mutation(api.leadsCrm.markLeadLost, {
      placeId: placeA,
      leadId,
      reasonCode: "price_too_high",
      note: "Chose a cheaper vendor",
    });
    await ownerA.mutation(api.leadsCrm.reopenLead, { placeId: placeA, leadId });

    const detail = await ownerA.query(api.leadsCrm.getLeadDetail, { placeId: placeA, leadId });
    const actions = detail.timeline.map((e) => e.action);
    expect(actions).toEqual([
      "lead.created",
      "lead.stage_changed",
      "lead.classified",
      "lead.lost",
      "lead.reopened",
    ]);
    // First human response was stamped by the qualify transition.
    expect(detail.lead.firstResponseAt).toBeTypeOf("number");
    // Reopen cleared the lost reason and set the reopened marker.
    expect(detail.lead.status).toBe("qualified");
    expect(detail.lead.lostReasonCode).toBeUndefined();
    expect(detail.lead.reopenedAt).toBeTypeOf("number");
  });

  test("assigning to a non-member is rejected", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t, "Alpha");
    const placeB = await seedPlace(t, "Beta");
    const ownerA = t.withIdentity(OWNER_A);
    const ownerB = t.withIdentity(OWNER_B);
    await ownerA.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeA });
    await ownerB.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId: placeB });
    const { leadId } = await ownerA.mutation(
      api.leadsCrm.createManualLead,
      manualLeadArgs(placeA)
    );
    const ownerBUserId = await t.run(async (ctx) => {
      const u = await ctx.db
        .query("users")
        .withIndex("by_subject", (q) => q.eq("subject", "owner-b"))
        .unique();
      return u!._id;
    });
    await expect(
      ownerA.mutation(api.leadsCrm.assignLead, {
        placeId: placeA,
        leadId,
        assignedToUserId: ownerBUserId,
      })
    ).rejects.toThrow();
  });
});

describe("public intake acknowledgement", () => {
  test("createLead queues an acknowledgement and stamps automation response", async () => {
    const t = convexTest(schema, modules);
    const placeA = await seedPlace(t, "Alpha");
    const leadId = await t.mutation(api.marketplace.createLead, {
      placeId: placeA,
      customerName: "Nok",
      customerContact: "nok@example.com",
      contactChannel: "email",
      problem: "Leaking pipe",
    });
    const lead = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(lead?.firstAutomationResponseAt).toBeTypeOf("number");

    const notifications = await t.run(async (ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_place", (q) => q.eq("placeId", placeA))
        .collect()
    );
    expect(notifications.some((n) => n.type === "lead_acknowledgement")).toBe(true);
  });
});
