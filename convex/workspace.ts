import { mutation, query } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
  ensureActor,
  getActor,
  requireMembership,
  AuthorizationError,
} from "./permissions";
import { recordEvent } from "./audit";

const workspaceRoleArg = v.union(
  v.literal("owner"),
  v.literal("dispatcher"),
  v.literal("technician")
);

// Claim ownership of a workspace (`place`) that has no owner yet. This is the
// bootstrap entry point: the first authenticated user to claim an unowned place
// becomes its owner. Idempotent — re-claiming returns the existing membership.
export const bootstrapWorkspaceOwner = mutation({
  args: { placeId: v.id("places") },
  handler: async (ctx, args) => {
    const user = await ensureActor(ctx);
    const place = await ctx.db.get(args.placeId);
    if (!place) throw new ConvexError({ code: "NOT_FOUND", message: "Workspace not found." });

    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_user_place", (q) =>
        q.eq("userId", user._id).eq("placeId", args.placeId)
      )
      .unique();
    if (existing) {
      if (existing.status !== "active") {
        await ctx.db.patch(existing._id, { status: "active", updatedAt: Date.now() });
      }
      return existing._id;
    }

    // Only allow self-claim when the workspace currently has no active owner.
    const owners = await ctx.db
      .query("memberships")
      .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
      .collect();
    const hasOwner = owners.some(
      (m) => m.role === "owner" && m.status === "active"
    );
    if (hasOwner) throw new AuthorizationError("FORBIDDEN");

    const now = Date.now();
    const membershipId = await ctx.db.insert("memberships", {
      userId: user._id,
      placeId: args.placeId,
      role: "owner",
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: user,
      entityTable: "memberships",
      entityId: membershipId,
      action: "workspace.owner_claimed",
      summary: `${user.name ?? user.email ?? "A user"} claimed workspace ownership`,
    });
    return membershipId;
  },
});

// Invite a member by email with a role. If the email already maps to a user
// they are activated immediately; otherwise a placeholder user + `invited`
// membership is created and activated when they first sign in (see ensureActor).
export const inviteMember = mutation({
  args: {
    placeId: v.id("places"),
    email: v.string(),
    role: workspaceRoleArg,
    name: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user: inviter } = await requireMembership(
      ctx,
      args.placeId,
      "workspace.manage_members"
    );
    const email = args.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new ConvexError({ code: "INVALID", message: "A valid email is required." });
    }
    const now = Date.now();

    // Find or create the target user.
    let target = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (!target) {
      const placeholderId = await ctx.db.insert("users", {
        subject: `invite:${email}`,
        name: args.name,
        email,
        createdAt: now,
        updatedAt: now,
      });
      target = await ctx.db.get(placeholderId);
    }
    if (!target) throw new Error("Failed to resolve invited user.");

    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_user_place", (q) =>
        q.eq("userId", target._id).eq("placeId", args.placeId)
      )
      .unique();
    // The invite grants access immediately. Placeholder users still cannot act
    // until they authenticate with the matching email (relinked in ensureActor),
    // so an `active` status here is safe and avoids a stuck "invited" state.
    const activation = "active" as const;
    if (existing) {
      await ctx.db.patch(existing._id, {
        role: args.role,
        status: activation,
        updatedAt: now,
      });
      return existing._id;
    }
    const membershipId = await ctx.db.insert("memberships", {
      userId: target._id,
      placeId: args.placeId,
      role: args.role,
      status: activation,
      invitedByUserId: inviter._id,
      invitedEmail: email,
      createdAt: now,
      updatedAt: now,
    });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor: inviter,
      entityTable: "memberships",
      entityId: membershipId,
      action: "workspace.member_invited",
      summary: `Invited ${email} as ${args.role}`,
      data: { email, role: args.role },
    });
    return membershipId;
  },
});

// Change a member's role. Owners only. The last active owner cannot be demoted.
export const updateMemberRole = mutation({
  args: {
    placeId: v.id("places"),
    membershipId: v.id("memberships"),
    role: workspaceRoleArg,
  },
  handler: async (ctx, args) => {
    const { user: actor } = await requireMembership(
      ctx,
      args.placeId,
      "workspace.manage_members"
    );
    const membership = await ctx.db.get(args.membershipId);
    if (!membership || membership.placeId !== args.placeId) {
      throw new AuthorizationError("FORBIDDEN");
    }
    if (membership.role === "owner" && args.role !== "owner") {
      await assertNotLastOwner(ctx, args.placeId, membership._id);
    }
    await ctx.db.patch(membership._id, { role: args.role, updatedAt: Date.now() });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor,
      entityTable: "memberships",
      entityId: membership._id,
      action: "workspace.member_role_changed",
      summary: `Role changed to ${args.role}`,
      data: { from: membership.role, to: args.role },
    });
    return membership._id;
  },
});

// Revoke a member. Owners only. The last active owner cannot be revoked.
export const revokeMember = mutation({
  args: { placeId: v.id("places"), membershipId: v.id("memberships") },
  handler: async (ctx, args) => {
    const { user: actor } = await requireMembership(
      ctx,
      args.placeId,
      "workspace.manage_members"
    );
    const membership = await ctx.db.get(args.membershipId);
    if (!membership || membership.placeId !== args.placeId) {
      throw new AuthorizationError("FORBIDDEN");
    }
    if (membership.role === "owner") {
      await assertNotLastOwner(ctx, args.placeId, membership._id);
    }
    await ctx.db.patch(membership._id, { status: "revoked", updatedAt: Date.now() });
    await recordEvent(ctx, {
      placeId: args.placeId,
      actor,
      entityTable: "memberships",
      entityId: membership._id,
      action: "workspace.member_revoked",
      summary: "Member access revoked",
    });
    return membership._id;
  },
});

// List members of a workspace (any active member may read the roster).
export const listMembers = query({
  args: { placeId: v.id("places") },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "leads.read");
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_place", (q) => q.eq("placeId", args.placeId))
      .collect();
    const rows = await Promise.all(
      memberships.map(async (m) => {
        const user = await ctx.db.get(m.userId);
        return {
          membershipId: m._id,
          userId: m.userId,
          role: m.role,
          status: m.status,
          name: user?.name,
          email: user?.email ?? m.invitedEmail,
        };
      })
    );
    return rows;
  },
});

// Provision/relink the authenticated user row. The frontend calls this once on
// login so subsequent *queries* (which cannot write) can resolve the actor.
export const ensureUser = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await ensureActor(ctx);
    return { userId: user._id, name: user.name, email: user.email };
  },
});

// The workspaces the current user belongs to (for a workspace switcher).
export const myWorkspaces = query({
  args: {},
  handler: async (ctx) => {
    const user = await getActor(ctx);
    if (!user) return [];
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
    const rows = await Promise.all(
      memberships
        .filter((m) => m.status === "active")
        .map(async (m) => {
          const place = await ctx.db.get(m.placeId);
          return place
            ? { placeId: m.placeId, name: place.name, slug: place.slug, role: m.role }
            : null;
        })
    );
    return rows.filter((r): r is NonNullable<typeof r> => r !== null);
  },
});

// Guard against removing/demoting the final owner, which would orphan the
// workspace with no administrator.
async function assertNotLastOwner(
  ctx: Parameters<typeof recordEvent>[0],
  placeId: Doc<"memberships">["placeId"],
  excludingMembershipId: Doc<"memberships">["_id"]
) {
  const members = await ctx.db
    .query("memberships")
    .withIndex("by_place", (q) => q.eq("placeId", placeId))
    .collect();
  const otherActiveOwners = members.filter(
    (m) =>
      m._id !== excludingMembershipId &&
      m.role === "owner" &&
      m.status === "active"
  );
  if (otherActiveOwners.length === 0) {
    throw new ConvexError({
      code: "INVALID",
      message: "A workspace must keep at least one owner.",
    });
  }
}
