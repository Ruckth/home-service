# Task Group 06 — Hardening and Pilot Launch

**Owner:** Whole team; product lead accountable
**Dependencies:** End-to-end release candidate
**Exit:** Pilot is live, supported, measurable, and reversible.

## Tasks

- [ ] Run full regression for normal and exception paths across all roles.
- [ ] Run security review: tenant escape, object authorization, role escalation, public abuse, uploads, secrets, logs, webhooks, exports.
- [ ] Run accessibility, browser, responsive, performance, reliability, and provider outage tests.
- [ ] Test backup restore, deployment rollback, queue recovery, and incident runbooks.
- [ ] Finalize privacy/consent/retention/deletion and merchant-facing terms for pilot jurisdiction.
- [ ] Build import mapping, dry-run report, validation, reconciliation, rollback, and merchant sign-off.
- [ ] Configure production merchant, services, staff, templates, review link, hours, automations, and provider sender.
- [ ] Write owner, dispatcher, and technician quick-start guides and deliver role-based training.
- [ ] Run synthetic production lead-to-follow-up acceptance test.
- [ ] Establish launch support channel, severity policy, owners, manual fallback, and go/no-go checklist.
- [ ] Launch during staffed hours and monitor errors, queues, delivery, lead SLAs, booking, and support daily.
- [ ] Conduct weekly pilot review and 30-day metrics/roadmap decision.

## Acceptance criteria

- No open severity-1/2 defect; known lower-severity defects have merchant-approved workarounds.
- Tenant/role security tests, restore exercise, and end-to-end production test pass.
- Imported totals and samples are signed off by merchant.
- Each operational alert has an owner and usable runbook.
- Merchant can continue critical operations manually if the product or provider is unavailable.
- 30-day review compares baseline and pilot metrics and produces a documented Release 1.1 decision.


## Implementation status (continuation pass)

Prepared in-repo (see `docs/home-services/operations/`):

- ✅ Regression matrix (normal + exception, per role) — `hardening-and-launch-runbook.md`.
- ✅ Security review checklist (tenant escape, object authz, role escalation,
  public abuse, uploads, secrets, logs, webhooks, exports).
- ✅ Backup / restore / rollback / queue-recovery + idempotency inventory.
- ✅ Incident runbooks with owner/mitigation/manual-fallback per alert.
- ✅ Go/no-go checklist.
- ✅ Documented the single remaining integration gap: identity-provider wiring
  to migrate the demo UI off the legacy unauthenticated mutations (authorized
  API replacements exist and are tested).
- ✅ Automated gates green: `pnpm test` (30), `pnpm typecheck`, `pnpm lint`,
  `pnpm build`.

External blockers (explicitly NOT done — require the real world):

- ⛔ Signed pilot merchant; interviews/observation (Task 00).
- ⛔ Legal/privacy/consent/retention sign-off for the jurisdiction.
- ⛔ Cloud/provider provisioning (Resend/LINE/UploadThing, prod Convex, DNS,
  sender verification) and production merchant configuration.
- ⛔ Role-based training delivery; synthetic production acceptance test.
- ⛔ Live launch during staffed hours + daily monitoring.
- ⛔ Weekly pilot review and 30-day baseline-vs-pilot metrics / Release 1.1
  decision.
