# Hardening & Pilot-Launch Runbook (Task Group 06)

This runbook covers the **repository-preparable** parts of Task Group 06:
regression scope, the security review checklist, backup/restore/rollback and
queue-recovery drills, incident runbooks, and the go/no-go checklist. Items that
require the real world (a signed pilot merchant, legal sign-off, provisioned
cloud/provider accounts, live launch, and the 30-day measurement) are listed
under **External blockers** — they are deliberately NOT marked done here.

---

## 1. Regression matrix (normal + exception, by role)

Run `pnpm test` (backend) and `pnpm test:e2e` (Playwright UI smoke) before every
release candidate. Manually walk the flows below per role.

| Flow | Normal | Exception to verify |
| --- | --- | --- |
| Public intake | valid form → 1 lead + queued ack | retry (idempotency), opt-out contact, quiet hours |
| Lead desk | qualify → classify → quote → book | lost + reopen, cross-workspace denial |
| Scheduling | assign eligible tech | skill/absence/double-booking rejection, reschedule/cancel with reason |
| Field | en route → arrive → work → complete | completion gate block, owner override, poor-network photo re-upload |
| Quote | send → view → accept | superseded version rejection, expired quote, decline evidence |
| Invoice | issue → pay | idempotent re-issue, void protection on paid |
| Retention | 5★ → review request | 2★ → recovery case + review suppression, reprocessed completion (no dup) |
| Reporting | dashboard cards | `reconcile.reconciled === true` on seeded data |

## 2. Security review checklist

- [ ] **Tenant escape:** every authorized fn calls `requireMembership`; foreign
      `placeId`/entity id returns `FORBIDDEN` (never `NOT_FOUND`). Covered by the
      cross-workspace tests in `crm/scheduling/fieldService` suites.
- [ ] **Object authorization:** `load*` helpers assert `doc.placeId === placeId`
      before use (leads, bookings, technicians, jobs, invoices, quotes).
- [ ] **Role escalation:** technician cannot assign, complete-override, touch
      money, or manage retention (tested). Last-owner demotion/revocation blocked.
- [ ] **Public abuse:** public mutations are only `createLead`, `createBooking`,
      and token quote/review/book-again reads/actions. Add rate limiting at the
      edge before launch (see External blockers).
- [ ] **Uploads:** UploadThing limited to AVIF/GIF/JPEG/PNG/WebP ≤ 8 MB
      (`/api/uploadthing`). Confirm object-store bucket is private + signed.
- [ ] **Secrets:** `UPLOADTHING_TOKEN`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`
      live in deployment env only; none committed. `.env.local` is gitignored.
- [ ] **Logs:** notification rows store recipients but not secrets; audit events
      store actor + action, no card/PII beyond contact reference.
- [ ] **Webhooks:** none inbound yet; when a messaging provider is added, verify
      signature + idempotency before trusting payloads.
- [ ] **Exports:** `leadsCrm.exportLeadsCsv` is capability-gated (`leads.export`)
      and writes a `leads.exported` audit event via `recordLeadExport`.

## 3. Backup / restore / rollback / queue recovery drills

- **Backup:** `npx convex export --path backup-$(date +%F).zip`.
- **Restore (staging first):** `npx convex import --replace backup-<date>.zip`,
  then run `pnpm test` against a seeded copy and spot-check `reporting.reconcile`.
- **Rollback:** redeploy the previous git revision. All schema changes in this
  pass are **additive + optional**, so older code ignores new fields without
  error. Never enforce a new required field without a feature flag + backfill.
- **Queue recovery:** the notification cron (`convex/crons.ts`, every 5 min)
  claims rows before contacting the transport, so overlapping runs cannot double
  send. To replay after an outage, confirm stuck rows are `queued` (not
  `sending`); a row stuck in `sending` after a crash can be re-queued manually
  and will dedupe on the Resend idempotency key.
- **Idempotency inventory:** lead intake (`by_idempotency`), invoice issue
  (`by_idempotency`), payment (existing-paid short-circuit), retention
  (`automationRuns.by_dedupe`), quote accept (existing-booking short-circuit).

## 4. Incident runbooks (each alert needs an owner)

| Alert | First check | Mitigation | Manual fallback |
| --- | --- | --- | --- |
| Email delivery failing | `notifications` rows `failed` + `lastResult` | verify `RESEND_*`, re-run cron | phone/LINE the customer directly |
| Cron not draining | last `processDueNotifications` run time | redeploy crons | send confirmations manually from booking detail |
| Double-booking reported | `getAppointmentHistory` for both bookings | cancel the wrong one w/ reason | dispatcher confirms slot by phone |
| Auth outage (provider) | `getUserIdentity` null → all authorized fns `FORBIDDEN` | check provider status/keys | operate from the (current) unauthenticated admin build |
| Bad data in dashboard | `reporting.reconcile` rows | fix source record; cards recompute | export CSV + reconcile by hand |

## 5. Authorization wiring (the one remaining integration gap)

The authorized backend is complete and tested via injected identities, but the
Next.js app has **no identity provider wired**, so the live admin/tech UI still
calls the legacy unauthenticated `marketplace.*` mutations. To finish migration:

1. Add `convex/auth.config.ts` (Clerk is the house default; skills in
   `.agents/skills/clerk-*`).
2. Replace `ConvexClientProvider` with the Convex + Clerk provider and call
   `workspace.ensureUser` on login.
3. Repoint UI calls to the authorized equivalents (mapping documented atop the
   legacy block in `convex/marketplace.ts`), then delete the legacy mutations.

Until then the authorized layer correctly refuses access when unauthenticated,
which is why the demo UI intentionally keeps using the legacy path.

## 6. Go / no-go checklist

- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build` all green.
- [ ] No open severity-1/2 defect; lower-severity defects have a documented,
      merchant-approved workaround.
- [ ] Security checklist (§2) walked and signed.
- [ ] Backup taken; restore rehearsed on staging within the last week.
- [ ] Every alert in §4 has a named owner and a tested runbook.
- [ ] Merchant can run critical operations manually if product/provider is down.
- [ ] Import dry-run totals + samples signed off by the merchant.

---

## External blockers (NOT completable in-repo — do not mark done)

These require real-world action and are explicitly left open:

- **Merchant recruitment & interviews** (Task 00) — needs a real pilot merchant.
- **Legal / privacy / consent / retention sign-off** for the pilot jurisdiction
  — needs qualified regional review.
- **Cloud / messaging-provider provisioning** — real Resend/LINE/UploadThing and
  production Convex deployment, sender verification, DNS.
- **Production merchant configuration** — services, staff, templates, review
  link, hours, automations, provider sender in the live tenant.
- **Role-based training delivery** and quick-start guide hand-off.
- **Synthetic production acceptance test** on the live deployment.
- **Live launch during staffed hours** and daily monitoring.
- **Weekly pilot review + 30-day baseline-vs-pilot metrics** and the Release 1.1
  go decision.
