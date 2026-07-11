# Task Group 01 — Platform Foundation

**Owner:** Engineering
**Dependencies:** Discovery decisions
**Exit:** Teams can safely build tenant features and deploy/test continuously.

## Tasks

- [ ] Initialize repository, coding standards, environment configuration, CI checks, and dependency policy.
- [ ] Provision development/staging infrastructure, PostgreSQL, object storage, queue, secrets, logs, and error monitoring.
- [ ] Implement authentication, invitations, workspace creation, memberships, and roles.
- [ ] Implement centralized tenant/permission enforcement and negative authorization tests.
- [ ] Build merchant settings: identity, timezone, currency, hours, service area, notification defaults.
- [ ] Build staff and technician profiles, skills, working hours, and absence model.
- [ ] Build service catalog, duration/price defaults, qualification questions, checklist templates, maintenance interval.
- [ ] Add audit-event service and immutable activity/event conventions.
- [ ] Add feature flags, correlation IDs, idempotency utility, outbox/queue foundation, and health checks.
- [ ] Define migration, seed, backup, restore, and rollback procedures.
- [ ] Establish accessible component patterns and responsive application shell.

## Acceptance criteria

- Owner can create/configure a workspace and invite dispatcher/technician users.
- Permission matrix is enforced by API tests; attempts to access another workspace fail without data leakage.
- A queued test event is delivered once with observable retry/failure behavior.
- Staging deploy, migration, monitoring, backup, and restore smoke test succeed.
