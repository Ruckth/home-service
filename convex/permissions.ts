import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

// Centralized tenant + role enforcement. Every workspace-scoped query/mutation
// resolves the caller through here, so authorization logic lives in exactly one
// place and cross-workspace access is denied uniformly (see permissions tests).

export type WorkspaceRole = Doc<"memberships">["role"];

// Fine-grained capabilities. Handlers ask for a capability, not a role, so the
// role->capability mapping can evolve without touching call sites.
export type Permission =
  | "workspace.manage_members"
  | "workspace.manage_settings"
  | "passport.settings.read"
  | "passport.customer.read"
  | "passport.customer.write"
  | "passport.job_context"
  | "leads.read"
  | "leads.write"
  | "leads.export"
  // Scheduling & dispatch (Task Group 03).
  | "schedule.read"
  | "schedule.write"
  | "jobs.assign"
  // Field service (Task Group 04).
  | "jobs.read"
  | "jobs.field"
  | "finance.manage"
  | "override.complete"
  // Retention & reporting (Task Group 05).
  | "retention.manage"
  | "reports.read";

// The permission matrix. Owner administers everything; dispatcher runs the
// lead/sales/dispatch desk; technician is read-mostly plus field updates on the
// job they are working. Handlers ask for a capability, never a role, so the
// mapping below is the single place role scope evolves.
export const ROLE_PERMISSIONS: Record<WorkspaceRole, readonly Permission[]> = {
  owner: [
    "workspace.manage_members",
    "workspace.manage_settings",
    "passport.settings.read",
    "passport.customer.read",
    "passport.customer.write",
    "leads.read",
    "leads.write",
    "leads.export",
    "schedule.read",
    "schedule.write",
    "jobs.assign",
    "jobs.read",
    "jobs.field",
    "finance.manage",
    "override.complete",
    "retention.manage",
    "reports.read",
  ],
  dispatcher: [
    "passport.settings.read",
    "passport.customer.read",
    "passport.customer.write",
    "leads.read",
    "leads.write",
    "leads.export",
    "schedule.read",
    "schedule.write",
    "jobs.assign",
    "jobs.read",
    "jobs.field",
    "finance.manage",
    "retention.manage",
    "reports.read",
  ],
  // Field staff: read the CRM/schedule, see and update the job they run, but
  // cannot assign work, complete-override, touch money, or manage retention.
  technician: [
    "passport.settings.read",
    "passport.job_context",
    "leads.read",
    "schedule.read",
    "jobs.read",
    "jobs.field",
  ],
};

// Pure predicate — unit-testable without a database.
export function roleHasPermission(
  role: WorkspaceRole,
  permission: Permission
): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

type AnyCtx = QueryCtx | MutationCtx;

// A generic, non-leaking authorization error. The same message is used whether
// the workspace is missing, the membership is absent, or the role lacks the
// capability, so a caller cannot probe which workspaces/leads exist.
export class AuthorizationError extends ConvexError<{
  code: "UNAUTHENTICATED" | "FORBIDDEN";
  message: string;
}> {
  constructor(code: "UNAUTHENTICATED" | "FORBIDDEN") {
    super({
      code,
      message:
        code === "UNAUTHENTICATED"
          ? "You must be signed in."
          : "You are not authorized to access this workspace.",
    });
  }
}

// Resolve the authenticated user WITHOUT provisioning (safe in queries). Returns
// null when unauthenticated or when the user row does not exist yet.
export async function getActor(ctx: AnyCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_subject", (q) => q.eq("subject", identity.subject))
    .unique();
}

// Resolve + provision the authenticated user (mutations only). Also relinks a
// prior email invite placeholder (`invite:<email>`) to the real subject so an
// invited membership activates on first sign-in.
export async function ensureActor(ctx: MutationCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new AuthorizationError("UNAUTHENTICATED");
  const now = Date.now();

  const existing = await ctx.db
    .query("users")
    .withIndex("by_subject", (q) => q.eq("subject", identity.subject))
    .unique();
  if (existing) {
    const patch: Partial<Doc<"users">> = { updatedAt: now };
    if (identity.name && identity.name !== existing.name)
      patch.name = identity.name;
    if (identity.email && identity.email !== existing.email)
      patch.email = identity.email;
    await ctx.db.patch(existing._id, patch);
    return { ...existing, ...patch };
  }

  // Relink an email invite placeholder if one exists for this address.
  if (identity.email) {
    const placeholder = await ctx.db
      .query("users")
      .withIndex("by_subject", (q) =>
        q.eq("subject", `invite:${identity.email!.toLowerCase()}`)
      )
      .unique();
    if (placeholder) {
      const patch = {
        subject: identity.subject,
        name: identity.name ?? placeholder.name,
        email: identity.email,
        updatedAt: now,
      };
      await ctx.db.patch(placeholder._id, patch);
      return { ...placeholder, ...patch };
    }
  }

  const userId = await ctx.db.insert("users", {
    subject: identity.subject,
    name: identity.name,
    email: identity.email,
    createdAt: now,
    updatedAt: now,
  });
  const created = await ctx.db.get(userId);
  if (!created) throw new Error("Failed to provision user.");
  return created;
}

export type Actor = {
  user: Doc<"users">;
  membership: Doc<"memberships">;
  role: WorkspaceRole;
};

async function findActiveMembership(
  ctx: AnyCtx,
  userId: Id<"users">,
  placeId: Id<"places">
): Promise<Doc<"memberships"> | null> {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_user_place", (q) =>
      q.eq("userId", userId).eq("placeId", placeId)
    )
    .unique();
  if (!membership || membership.status !== "active") return null;
  return membership;
}

// Enforce that the caller is an active member of `placeId` with `permission`.
// Read paths pass a QueryCtx; write paths pass a MutationCtx (and get the user
// auto-provisioned via ensureActor). Throws AuthorizationError on any failure.
export async function requireMembership(
  ctx: MutationCtx,
  placeId: Id<"places">,
  permission: Permission
): Promise<Actor>;
export async function requireMembership(
  ctx: QueryCtx,
  placeId: Id<"places">,
  permission: Permission
): Promise<Actor>;
export async function requireMembership(
  ctx: AnyCtx,
  placeId: Id<"places">,
  permission: Permission
): Promise<Actor> {
  // In a mutation we can provision the user; in a query we can only read it.
  const user =
    "insert" in ctx.db ? await ensureActor(ctx as MutationCtx) : await getActor(ctx);
  if (!user) throw new AuthorizationError("UNAUTHENTICATED");

  const membership = await findActiveMembership(ctx, user._id, placeId);
  if (!membership) throw new AuthorizationError("FORBIDDEN");
  if (!roleHasPermission(membership.role, permission)) {
    throw new AuthorizationError("FORBIDDEN");
  }
  return { user, membership, role: membership.role };
}
