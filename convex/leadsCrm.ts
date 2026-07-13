import { mutation, query } from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMembership, AuthorizationError } from "./permissions";
import { recordEvent, recordLeadStageChange, getEntityTimeline } from "./audit";
import { upsertContact, queueLeadAcknowledgement } from "./marketplace";

// Authorized Lead/CRM surface for the merchant desk. Every function enforces
// workspace membership + a capability, writes an immutable audit event, and is
// scoped so one workspace can never read or mutate another's leads.

// Default first-response SLA. New leads with no human touch past this window are
// flagged overdue in the queue. Kept as a constant now; a per-place override can
// later live on `places`.
const DEFAULT_SLA_MINUTES = 60;

const contactChannelArg = v.union(
  v.literal("phone"),
  v.literal("line"),
  v.literal("facebook"),
  v.literal("email"),
  v.literal("form"),
  v.literal("call"),
  v.literal("messenger"),
  v.literal("whatsapp"),
  v.literal("qr")
);

const leadStatusArg = v.union(
  v.literal("new"),
  v.literal("qualified"),
  v.literal("quoted"),
  v.literal("booked"),
  v.literal("completed"),
  v.literal("review_requested"),
  v.literal("lost")
);

const pricePathArg = v.union(
  v.literal("fixed_price"),
  v.literal("estimate_range"),
  v.literal("site_assessment_required"),
  v.literal("emergency_callout")
);

const lostReasonCodeArg = v.union(
  v.literal("price_too_high"),
  v.literal("went_with_competitor"),
  v.literal("out_of_area"),
  v.literal("no_response"),
  v.literal("scheduling_conflict"),
  v.literal("duplicate"),
  v.literal("spam"),
  v.literal("not_serviced"),
  v.literal("other")
);

// Load a lead and assert it belongs to `placeId`. A mismatched/absent lead is
// reported as FORBIDDEN (not NOT_FOUND) so cross-workspace ids cannot be probed.
async function loadWorkspaceLead(
  ctx: QueryCtx | MutationCtx,
  placeId: Id<"places">,
  leadId: Id<"leads">
): Promise<Doc<"leads">> {
  const lead = await ctx.db.get(leadId);
  if (!lead || lead.placeId !== placeId) {
    throw new AuthorizationError("FORBIDDEN");
  }
  return lead;
}

// ---------------------------------------------------------------------------
// Intake
// ---------------------------------------------------------------------------

// Create a manual / phone lead. Idempotent: a repeat call with the same
// (placeId, idempotencyKey) returns the original lead instead of duplicating.
// Also records a soft duplicate hint when the contact already has an open lead.
export const createManualLead = mutation({
  args: {
    placeId: v.id("places"),
    customerName: v.string(),
    customerContact: v.string(),
    contactChannel: contactChannelArg,
    problem: v.string(),
    preferredTime: v.optional(v.string()),
    pricePath: v.optional(pricePathArg),
    source: v.optional(v.string()),
    campaign: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    idempotencyKey: v.optional(v.string()),
    sendAcknowledgement: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");

    // Idempotency: short-circuit retries.
    if (args.idempotencyKey) {
      const existing = await ctx.db
        .query("leads")
        .withIndex("by_idempotency", (q) =>
          q.eq("placeId", args.placeId).eq("idempotencyKey", args.idempotencyKey)
        )
        .first();
      if (existing) {
        return { leadId: existing._id, deduped: true, duplicateOfLeadId: existing.duplicateOfLeadId };
      }
    }

    const contactId = await upsertContact(ctx, {
      placeId: args.placeId,
      name: args.customerName,
      customerContact: args.customerContact,
      contactChannel: args.contactChannel,
    });

    // Soft duplicate detection: an existing open lead for the same contact.
    // A contact's total lead count across every place they've ever
    // contacted is bounded by realistic human behavior (at most low
    // hundreds over years), not by platform-wide volume, so collecting it
    // via the by_contact index does not warrant its own compound index.
    let duplicateOfLeadId: Id<"leads"> | undefined;
    if (contactId) {
      const priorForContact = await ctx.db
        .query("leads")
        .withIndex("by_contact", (q) => q.eq("contactId", contactId))
        .collect();
      const openPrior = priorForContact.find(
        (l) => l.placeId === args.placeId && l.status !== "lost" && l.status !== "completed"
      );
      if (openPrior) duplicateOfLeadId = openPrior._id;
    }

    const now = Date.now();
    const leadId = await ctx.db.insert("leads", {
      placeId: args.placeId,
      contactId,
      customerName: args.customerName,
      customerContact: args.customerContact,
      contactChannel: args.contactChannel,
      problem: args.problem,
      preferredTime: args.preferredTime,
      pricePath: args.pricePath,
      status: "new",
      stageChangedAt: now,
      tags: args.tags,
      idempotencyKey: args.idempotencyKey,
      duplicateOfLeadId,
      source: args.source ?? "manual",
      campaign: args.campaign,
      createdAt: now,
    });

    if (args.sendAcknowledgement) {
      const lead = await ctx.db.get(leadId);
      if (lead) await queueLeadAcknowledgement(ctx, lead);
    }

    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leads",
      entityId: leadId,
      action: "lead.created",
      summary: `Manual ${args.contactChannel} lead created for ${args.customerName}`,
      data: { channel: args.contactChannel, duplicateOfLeadId },
    });

    return { leadId, deduped: false, duplicateOfLeadId };
  },
});

// ---------------------------------------------------------------------------
// Queue + detail (reads)
// ---------------------------------------------------------------------------

function slaState(lead: Doc<"leads">, slaMs: number): "responded" | "within" | "overdue" {
  if (lead.firstResponseAt !== undefined) return "responded";
  if (lead.status !== "new") return "responded";
  return Date.now() - lead.createdAt > slaMs ? "overdue" : "within";
}

export const listWorkspaceLeads = query({
  args: {
    placeId: v.id("places"),
    status: v.optional(v.array(leadStatusArg)),
    assignedToUserId: v.optional(v.id("users")),
    pricePath: v.optional(pricePathArg),
    tag: v.optional(v.string()),
    overdueOnly: v.optional(v.boolean()),
    unassignedOnly: v.optional(v.boolean()),
    search: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "leads.read");
    const slaMs = DEFAULT_SLA_MINUTES * 60 * 1000;
    const limit = Math.min(Math.max(args.limit ?? 100, 1), 500);
    const search = args.search?.trim().toLowerCase();

    // Status/assignee/pricePath/tag/search all combine with AND semantics and
    // status is itself an OR over an array, so no single compound index can
    // serve every combination; this bounds the scan to the 1000 most recent
    // leads (a recency window, same tradeoff as listAppointments below) and
    // filters in memory instead of collecting the place's entire lead history.
    const all = await ctx.db
      .query("leads")
      .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
      .order("desc")
      .take(1000);

    const filtered = all.filter((lead) => {
      if (args.status && !args.status.includes(lead.status)) return false;
      if (args.assignedToUserId && lead.assignedToUserId !== args.assignedToUserId) return false;
      if (args.unassignedOnly && lead.assignedToUserId) return false;
      if (args.pricePath && lead.pricePath !== args.pricePath) return false;
      if (args.tag && !(lead.tags ?? []).includes(args.tag)) return false;
      if (args.overdueOnly && slaState(lead, slaMs) !== "overdue") return false;
      if (search) {
        const haystack = `${lead.customerName} ${lead.customerContact} ${lead.problem} ${(lead.tags ?? []).join(" ")}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const assigneeNames = new Map<string, string | undefined>();
    const rows = await Promise.all(
      filtered.slice(0, limit).map(async (lead) => {
        let assigneeName: string | undefined;
        if (lead.assignedToUserId) {
          const key = lead.assignedToUserId;
          if (!assigneeNames.has(key)) {
            const u = await ctx.db.get(lead.assignedToUserId);
            assigneeNames.set(key, u?.name ?? u?.email);
          }
          assigneeName = assigneeNames.get(key);
        }
        return {
          ...lead,
          slaState: slaState(lead, slaMs),
          assigneeName,
        };
      })
    );

    return {
      leads: rows,
      total: filtered.length,
      slaMinutes: DEFAULT_SLA_MINUTES,
    };
  },
});

export const getLeadDetail = query({
  args: { placeId: v.id("places"), leadId: v.id("leads") },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "leads.read");
    const lead = await loadWorkspaceLead(ctx, args.placeId, args.leadId);
    const contact = lead.contactId ? await ctx.db.get(lead.contactId) : null;
    const assignee = lead.assignedToUserId ? await ctx.db.get(lead.assignedToUserId) : null;
    const tasks = await ctx.db
      .query("leadTasks")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .collect();
    const timeline = await getEntityTimeline(ctx, "leads", args.leadId);
    return {
      lead,
      contact,
      assignee: assignee ? { id: assignee._id, name: assignee.name, email: assignee.email } : null,
      tasks: tasks.sort((a, b) => b.createdAt - a.createdAt),
      timeline,
    };
  },
});

// ---------------------------------------------------------------------------
// Lead mutations
// ---------------------------------------------------------------------------

// Mark a merchant's first human touch time exactly once.
function stampFirstResponse(lead: Doc<"leads">, patch: Partial<Doc<"leads">>, now: number) {
  if (lead.firstResponseAt === undefined) patch.firstResponseAt = now;
}

export const assignLead = mutation({
  args: {
    placeId: v.id("places"),
    leadId: v.id("leads"),
    assignedToUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");
    const lead = await loadWorkspaceLead(ctx, args.placeId, args.leadId);

    // Assignee must be an active member of this workspace.
    if (args.assignedToUserId) {
      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_user_place", (q) =>
          q.eq("userId", args.assignedToUserId!).eq("placeId", args.placeId)
        )
        .unique();
      if (!membership || membership.status !== "active") {
        throw new ConvexError({ code: "INVALID", message: "Assignee is not a member of this workspace." });
      }
    }

    const now = Date.now();
    const patch: Partial<Doc<"leads">> = { assignedToUserId: args.assignedToUserId };
    stampFirstResponse(lead, patch, now);
    await ctx.db.patch(args.leadId, patch);

    const assignee = args.assignedToUserId ? await ctx.db.get(args.assignedToUserId) : null;
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leads",
      entityId: args.leadId,
      action: args.assignedToUserId ? "lead.assigned" : "lead.unassigned",
      summary: args.assignedToUserId
        ? `Assigned to ${assignee?.name ?? assignee?.email ?? "a teammate"}`
        : "Unassigned",
      data: { assignedToUserId: args.assignedToUserId },
    });
    return args.leadId;
  },
});

// Generic stage transition with immutable stage-history event.
export const transitionLeadStatus = mutation({
  args: { placeId: v.id("places"), leadId: v.id("leads"), status: leadStatusArg },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");
    const lead = await loadWorkspaceLead(ctx, args.placeId, args.leadId);
    if (lead.status === args.status) return args.leadId;

    const now = Date.now();
    const patch: Partial<Doc<"leads">> = { status: args.status, stageChangedAt: now };
    if (args.status !== "new") stampFirstResponse(lead, patch, now);
    await ctx.db.patch(args.leadId, patch);
    await recordLeadStageChange(ctx, {
      placeId: args.placeId,
      actor: user,
      leadId: args.leadId,
      from: lead.status,
      to: args.status,
    });
    return args.leadId;
  },
});

export const classifyLeadPricePath = mutation({
  args: { placeId: v.id("places"), leadId: v.id("leads"), pricePath: pricePathArg },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");
    const lead = await loadWorkspaceLead(ctx, args.placeId, args.leadId);
    const now = Date.now();
    const patch: Partial<Doc<"leads">> = { pricePath: args.pricePath };
    stampFirstResponse(lead, patch, now);
    await ctx.db.patch(args.leadId, patch);
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leads",
      entityId: args.leadId,
      action: "lead.classified",
      summary: `Price path set to ${args.pricePath}`,
      data: { pricePath: args.pricePath },
    });
    return args.leadId;
  },
});

export const markLeadLost = mutation({
  args: {
    placeId: v.id("places"),
    leadId: v.id("leads"),
    reasonCode: lostReasonCodeArg,
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");
    const lead = await loadWorkspaceLead(ctx, args.placeId, args.leadId);
    const now = Date.now();
    const note = args.note?.trim();
    const patch: Partial<Doc<"leads">> = {
      status: "lost",
      stageChangedAt: now,
      lostReasonCode: args.reasonCode,
    };
    if (note) patch.lostReason = note;
    stampFirstResponse(lead, patch, now);
    await ctx.db.patch(args.leadId, patch);
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leads",
      entityId: args.leadId,
      action: "lead.lost",
      summary: `Lead lost (${args.reasonCode})${note ? `: ${note}` : ""}`,
      data: { from: lead.status, reasonCode: args.reasonCode, note },
    });
    return args.leadId;
  },
});

// Reopen a lost/closed lead back into the active funnel.
export const reopenLead = mutation({
  args: {
    placeId: v.id("places"),
    leadId: v.id("leads"),
    toStatus: v.optional(v.union(v.literal("new"), v.literal("qualified"))),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");
    const lead = await loadWorkspaceLead(ctx, args.placeId, args.leadId);
    if (lead.status !== "lost" && lead.status !== "completed") {
      throw new ConvexError({ code: "INVALID", message: "Only lost or completed leads can be reopened." });
    }
    const now = Date.now();
    const to = args.toStatus ?? "qualified";
    await ctx.db.patch(args.leadId, {
      status: to,
      stageChangedAt: now,
      reopenedAt: now,
      lostReasonCode: undefined,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leads",
      entityId: args.leadId,
      action: "lead.reopened",
      summary: `Lead reopened (${lead.status} → ${to})`,
      data: { from: lead.status, to },
    });
    return args.leadId;
  },
});

export const setLeadNextAction = mutation({
  args: {
    placeId: v.id("places"),
    leadId: v.id("leads"),
    nextActionAt: v.optional(v.number()),
    nextActionNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");
    await loadWorkspaceLead(ctx, args.placeId, args.leadId);
    await ctx.db.patch(args.leadId, {
      nextActionAt: args.nextActionAt,
      nextActionNote: args.nextActionNote?.trim(),
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leads",
      entityId: args.leadId,
      action: "lead.next_action_set",
      summary: args.nextActionNote?.trim()
        ? `Next action: ${args.nextActionNote.trim()}`
        : "Next action updated",
      data: { nextActionAt: args.nextActionAt },
    });
    return args.leadId;
  },
});

export const setLeadTags = mutation({
  args: { placeId: v.id("places"), leadId: v.id("leads"), tags: v.array(v.string()) },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");
    await loadWorkspaceLead(ctx, args.placeId, args.leadId);
    const tags = Array.from(
      new Set(args.tags.map((t) => t.trim().toLowerCase()).filter((t) => t.length > 0))
    );
    await ctx.db.patch(args.leadId, { tags });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leads",
      entityId: args.leadId,
      action: "lead.tags_updated",
      summary: `Tags: ${tags.join(", ") || "(none)"}`,
      data: { tags },
    });
    return tags;
  },
});

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export const createLeadTask = mutation({
  args: {
    placeId: v.id("places"),
    leadId: v.id("leads"),
    title: v.string(),
    note: v.optional(v.string()),
    dueAt: v.optional(v.number()),
    assignedToUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");
    await loadWorkspaceLead(ctx, args.placeId, args.leadId);
    const title = args.title.trim();
    if (!title) throw new ConvexError({ code: "INVALID", message: "Task title is required." });
    const now = Date.now();
    const taskId = await ctx.db.insert("leadTasks", {
      placeId: args.placeId,
      leadId: args.leadId,
      title,
      note: args.note?.trim(),
      dueAt: args.dueAt,
      status: "open",
      assignedToUserId: args.assignedToUserId,
      createdByUserId: user._id,
      createdAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leadTasks",
      entityId: taskId,
      action: "task.created",
      summary: `Task added: ${title}`,
      data: { leadId: args.leadId, dueAt: args.dueAt },
    });
    return taskId;
  },
});

export const completeLeadTask = mutation({
  args: {
    placeId: v.id("places"),
    taskId: v.id("leadTasks"),
    status: v.optional(v.union(v.literal("done"), v.literal("cancelled"))),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.write");
    const task = await ctx.db.get(args.taskId);
    if (!task || task.placeId !== args.placeId) throw new AuthorizationError("FORBIDDEN");
    const status = args.status ?? "done";
    await ctx.db.patch(args.taskId, { status, completedAt: Date.now() });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leadTasks",
      entityId: args.taskId,
      action: `task.${status}`,
      summary: `Task ${status}: ${task.title}`,
      data: { leadId: task.leadId },
    });
    return args.taskId;
  },
});

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function csvCell(value: unknown): string {
  const s = value === undefined || value === null ? "" : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// CSV export of the workspace's leads. Requires the leads.export capability and
// records an audit event (who exported, how many rows) for compliance.
export const exportLeadsCsv = query({
  args: { placeId: v.id("places") },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.export");
    const leads = await ctx.db
      .query("leads")
      .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
      .order("desc")
      .take(5000);
    const header = [
      "createdAt",
      "customerName",
      "customerContact",
      "channel",
      "status",
      "pricePath",
      "problem",
      "source",
      "campaign",
      "tags",
      "lostReasonCode",
    ];
    const rows = leads.map((l) =>
      [
        new Date(l.createdAt).toISOString(),
        l.customerName,
        l.customerContact,
        l.contactChannel,
        l.status,
        l.pricePath ?? "",
        l.problem,
        l.source ?? "",
        l.campaign ?? "",
        (l.tags ?? []).join("|"),
        l.lostReasonCode ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
    // Note: queries cannot write, so the export audit is emitted by the
    // recordLeadExport mutation the client calls alongside this read.
    return { csv: [header.join(","), ...rows].join("\n"), count: leads.length, exportedBy: user.name ?? user.email };
  },
});

// Companion mutation so the export leaves an immutable audit trail (a query
// cannot write). Clients call this right after fetching the CSV.
export const recordLeadExport = mutation({
  args: { placeId: v.id("places"), count: v.number() },
  handler: async (ctx, args) => {
    const { user } = await requireMembership(ctx, args.placeId, "leads.export");
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "leads",
      entityId: `export:${args.placeId}`,
      action: "leads.exported",
      summary: `Exported ${args.count} leads to CSV`,
      data: { count: args.count },
    });
    return null;
  },
});
