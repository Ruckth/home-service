# Foundation & Lead-CRM Runbook

Operational reference for the workspace/roles/audit foundation (Task Group 01)
and the authorized Lead/CRM layer (Task Group 02). Covers the tenant model,
permission matrix, audit conventions, how to enable authentication, and the
migration/seed/backup/restore/rollback procedures.

## Tenant model

A **workspace** is a `places` row. Every tenant-scoped table carries a
`placeId`, and all authorized functions resolve the caller through
`convex/permissions.ts` before touching data. There is no code path that returns
another workspace's rows: a mismatched `placeId`/`leadId` pair is reported as
`FORBIDDEN` (never `NOT_FOUND`) so ids from other tenants cannot be probed.

Identity → access chain:

1. `users` — one row per authenticated principal, keyed by the auth provider's
   `subject`. Auto-provisioned on the first authenticated mutation
   (`ensureActor`) or explicitly via `workspace.ensureUser` (call this once on
   login so subsequent read-only queries can resolve the actor).
2. `memberships` — `(userId, placeId, role, status)`. The single source of truth
   for tenant boundaries. `(userId, placeId)` is unique.

## Roles & permission matrix

Defined in `convex/permissions.ts` (`ROLE_PERMISSIONS`). Handlers request a
**capability**, not a role, so the mapping can change without touching call
sites.

| Capability                  | owner | dispatcher | technician |
| --------------------------- | :---: | :--------: | :--------: |
| `workspace.manage_members`  |  ✅   |     —      |     —      |
| `workspace.manage_settings` |  ✅   |     —      |     —      |
| `leads.read`                |  ✅   |     ✅     |     ✅     |
| `leads.write`               |  ✅   |     ✅     |     —      |
| `leads.export`              |  ✅   |     ✅     |     —      |

`requireMembership(ctx, placeId, capability)` enforces: authenticated → active
member of `placeId` → role holds the capability. Any failure throws a uniform,
non-leaking `AuthorizationError` (`UNAUTHENTICATED` or `FORBIDDEN`).

Negative-authorization coverage lives in `convex/crm.test.ts` (cross-workspace
read/write denial, unauthenticated denial, role denial, cross-tenant id probing,
non-member assignment).

## Bootstrapping a workspace

1. Owner authenticates, then calls `workspace.bootstrapWorkspaceOwner({placeId})`
   to claim an unowned place (first-claim wins; idempotent).
2. Owner calls `workspace.inviteMember({placeId, email, role})`. If the email
   already maps to a user they get access immediately; otherwise a placeholder
   user (`subject: "invite:<email>"`) is created and relinked to the real
   identity on first sign-in.
3. `workspace.listMembers` / `updateMemberRole` / `revokeMember` manage the
   roster. The last active owner cannot be demoted or revoked.

## Audit / activity conventions

`convex/audit.ts` is the **only** writer of `auditEvents`; rows are never patched
or deleted. Every workspace mutation emits an event so timelines are immutable
and funnel timestamps reconcile against history.

- Event shape: `{ placeId, actorUserId?, entityTable, entityId, action, summary,
  data?, createdAt }`. `actorUserId` is absent for system/automation events.
- Action names are dotted, e.g. `lead.created`, `lead.stage_changed`,
  `lead.classified`, `lead.lost`, `lead.reopened`, `task.created`,
  `leads.exported`, `workspace.member_invited`.
- Stage transitions use `recordLeadStageChange` → `data: { from, to }`.
- `getEntityTimeline(ctx, "leads", leadId)` returns the ordered history used by
  `leadsCrm.getLeadDetail`.

## Lead / CRM surface (`convex/leadsCrm.ts`)

All functions are workspace-scoped and audited.

- **Intake:** `createManualLead` — phone/manual leads on the same `leads`
  entity; **idempotent** via `(placeId, idempotencyKey)`; records a soft
  duplicate hint when the contact already has an open lead; optional
  acknowledgement.
- **Queue:** `listWorkspaceLeads` — filters by status, assignee, price path,
  tag, `overdueOnly`, `unassignedOnly`, and free-text `search`; annotates each
  row with `slaState` (`within` / `overdue` / `responded`).
- **Detail:** `getLeadDetail` — lead + contact + tasks + immutable timeline.
- **Mutations:** `assignLead` (member-validated), `transitionLeadStatus`,
  `classifyLeadPricePath`, `markLeadLost` (structured `lostReasonCode` + note),
  `reopenLead`, `setLeadNextAction`, `setLeadTags`.
- **Tasks:** `createLeadTask`, `completeLeadTask`.
- **Export:** `exportLeadsCsv` (capability-gated) + `recordLeadExport`
  (companion mutation writing the export audit event, since queries cannot
  write).

### Response-time semantics

- `firstAutomationResponseAt` — stamped when the acknowledgement is queued
  (public `createLead`, or manual leads with `sendAcknowledgement`).
- `firstResponseAt` — stamped on the first human action (qualify, classify,
  assign, quote, lost).

### SLA

`DEFAULT_SLA_MINUTES = 60` in `leadsCrm.ts`. A `new` lead with no
`firstResponseAt` past the window is `overdue`. A per-place override can later
live on `places`.

### Messaging suppression & quiet hours

- `contacts.optOut` suppresses all automated messages to that contact.
- `convex/quietHours.ts` holds delivery until the next allowed window
  (08:00–21:00 ICT); the queue row is still created immediately, so the
  acknowledgement is always queued within seconds and remains observable.

## Enabling authentication (remaining wiring)

The authorized layer reads `ctx.auth.getUserIdentity()`. To make it live:

1. Add `convex/auth.config.ts` pointing at the identity provider (Clerk is the
   house default) with the issuer domain + application ID.
2. Wrap the Next app in the Convex+Clerk provider and call
   `workspace.ensureUser` on login.
3. Migrate the existing unauthenticated admin mutations
   (`marketplace.updateLeadStatus` / `classifyLeadPricePath` / `markLeadLost`)
   to the authorized `leadsCrm.*` equivalents.

Until a provider is configured, `getUserIdentity()` returns `null` in
production and the authorized functions correctly refuse access. Backend
behavior is fully exercised by `convex/crm.test.ts` via injected identities.

## Migration / seed / backup / restore / rollback

Convex applies schema changes on `convex dev` / `convex deploy`. All new fields
and tables in this change are **additive and optional**, so existing rows remain
valid with no data migration.

- **Codegen after schema edits:** `npx convex codegen`.
- **Seed demo data:** run the `seed` mutation (`convex/seed.ts`) — idempotent,
  scoped to the `demo-seed-ac` place.
- **Backup:** `npx convex export --path backup-$(date +%F).zip`.
- **Restore:** `npx convex import --replace backup-<date>.zip` (staging first).
- **Rollback:** redeploy the previous git revision; because all schema changes
  are additive, older code ignores the new optional fields without error. If a
  new required-by-workflow field is ever added, gate it behind a feature flag
  and backfill before enforcing.

## Test / check commands

- `pnpm test` — vitest backend suite (auth, tenant, idempotency, lifecycle).
- `pnpm typecheck` — app + convex TypeScript.
- `pnpm lint` — eslint.
- `pnpm test:e2e` — Playwright UI smoke.
