import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

// Append-only audit / activity log. This is the ONLY writer of `auditEvents`;
// rows are never patched or deleted, so the timeline is an immutable record that
// funnel timestamps and stage history can always be reconciled against.

type TableName =
  | "leads"
  | "quotes"
  | "bookings"
  | "jobs"
  | "payments"
  | "invoices"
  | "memberships"
  | "leadTasks"
  | "technicians"
  | "technicianAbsences"
  | "reviews"
  | "retentionReminders"
  | "customerServiceCases"
  | "automationRuns"
  | "customerCarePassportSettings"
  | "customerProperties"
  | "serviceAssets"
  | "assetServiceEvents"
  | "assetCarePlans";

export type AuditActor = Pick<Doc<"users">, "_id" | "name"> | null;

// Record one immutable event. `actor` is null for system/automation events.
export async function recordEvent(
  ctx: MutationCtx,
  args: {
    placeId: Id<"places">;
    contactId?: Id<"contacts">;
    propertyId?: Id<"customerProperties">;
    assetId?: Id<"serviceAssets">;
    sourceKey?: string;
    occurredAt?: number;
    actor: AuditActor;
    entityTable: TableName;
    entityId: string;
    action: string;
    summary: string;
    data?: Record<string, unknown>;
  }
): Promise<Id<"auditEvents">> {
  return ctx.db.insert("auditEvents", {
    placeId: args.placeId,
    contactId: args.contactId,
    propertyId: args.propertyId,
    assetId: args.assetId,
    sourceKey: args.sourceKey,
    actorUserId: args.actor?._id,
    actorName: args.actor?.name,
    entityTable: args.entityTable,
    entityId: args.entityId,
    action: args.action,
    summary: args.summary,
    data: args.data,
    createdAt: args.occurredAt ?? Date.now(),
  });
}

// Convenience wrapper for the common lead stage transition, which every CRM
// mutation emits so the lead timeline is complete and machine-readable.
export async function recordLeadStageChange(
  ctx: MutationCtx,
  args: {
    placeId: Id<"places">;
    actor: AuditActor;
    leadId: Id<"leads">;
    from: string;
    to: string;
    note?: string;
  }
): Promise<Id<"auditEvents">> {
  return recordEvent(ctx, {
    placeId: args.placeId,
    actor: args.actor,
    entityTable: "leads",
    entityId: args.leadId,
    action: "lead.stage_changed",
    summary: `Lead moved ${args.from} → ${args.to}`,
    data: { from: args.from, to: args.to, note: args.note },
  });
}

// Read the full ordered timeline for a single entity. A single lead/job/
// booking accumulates at most dozens of lifecycle events, so an unbounded
// per-entity collect stays cheap; it is the cross-workspace/global audit
// scans that would need bounding, and none exist (every caller reads one
// entity's timeline through the by_entity index).
export async function getEntityTimeline(
  ctx: QueryCtx | MutationCtx,
  entityTable: TableName,
  entityId: string
): Promise<Doc<"auditEvents">[]> {
  const events = await ctx.db
    .query("auditEvents")
    .withIndex("by_entity", (q) =>
      q.eq("entityTable", entityTable).eq("entityId", entityId)
    )
    .collect();
  return events.sort((a, b) => a.createdAt - b.createdAt);
}
