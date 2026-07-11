# Scheduling, Field Service & Retention Runbook

Operational reference for the authorized modules added in Task Groups 03–05.
All functions enforce `convex/permissions.ts` capabilities and write immutable
`auditEvents`. They integrate with the existing `bookings` (appointment) and
`jobs` (assignment) tables rather than introducing parallel models.

## Capability matrix (additions)

Defined in `convex/permissions.ts`.

| Capability          | owner | dispatcher | technician |
| ------------------- | :---: | :--------: | :--------: |
| `schedule.read`     |  ✅   |     ✅     |     ✅     |
| `schedule.write`    |  ✅   |     ✅     |     —      |
| `jobs.assign`       |  ✅   |     ✅     |     —      |
| `jobs.read`         |  ✅   |     ✅     |     ✅     |
| `jobs.field`        |  ✅   |     ✅     |     ✅     |
| `finance.manage`    |  ✅   |     ✅     |     —      |
| `override.complete` |  ✅   |     —      |     —      |
| `retention.manage`  |  ✅   |     ✅     |     —      |
| `reports.read`      |  ✅   |     ✅     |     —      |

## Task 03 — Scheduling & dispatch (`convex/scheduling.ts`)

- **Technicians:** `listTechnicians`, `upsertTechnician` (name/phone/skills/active).
- **Absences:** `setTechnicianAbsence` (absolute UTC ms window), `listAbsences`.
- **Slot engine:** `getEligibleTechnicians(date, window, requiredSkills?)` returns
  every active technician split into `eligible` / `excluded`, each `excluded`
  row carrying human `reasons` (missing skills / on leave / already booked).
  This is the "explain why included/excluded" surface.
- **Assignment:** `assignTechnician(bookingId, technicianId)` — skill + absence +
  double-booking gates. Convex mutations are serializable, so two concurrent
  assigns to the same window cannot both pass; the loser retries and is
  rejected. Creates/updates the `jobs` row (`technicianId`, `assignedByUserId`)
  and moves the booking to `assigned`.
- **Lifecycle:** `rescheduleAppointment` and `cancelAppointment` both require a
  reason, preserve old + new values in the audit event, re-check the assigned
  technician's availability (reschedule), cancel still-queued reminders
  (cancel), and queue the correct customer notice (`reschedule` /
  `cancellation`). The `cancellation` notice is the one message type still
  delivered for a cancelled booking (see `notificationQueue.claim`).
- **Reads:** `listAppointments` (day/week board + unassigned queue),
  `getAppointmentHistory` (booking + job events merged chronologically — the
  single source calendar and job/customer histories all derive from, so they
  cannot disagree).

Timezone: windows are local `YYYY-MM-DD` + `HH:MM`; conversion to instants uses
`+07:00` in exactly one helper (`windowInstants`).

## Task 04 — Field service, quotes, invoices (`convex/fieldService.ts`)

- **Field updates:** `transitionJob` (forward-only status machine + one-shot
  en-route notice), `saveJobProgress` (diagnosis / notes / materials / checklist
  ticks / photo appends).
- **Completion gate:** `completeJob` requires a before photo, an after photo,
  every checklist item ticked, and a completion summary. A holder of
  `override.complete` (owner) may bypass with a mandatory audited reason
  (`job.completed_override`). Completing a job completes its booking and triggers
  the idempotent retention scheduler.
- **Quote versions:** `createQuoteVersion` issues a new version, marks the prior
  version superseded (`supersededByQuoteId`, status → `expired`) so the old
  approval no longer applies. `marketplace.acceptQuoteByToken` refuses a
  superseded quote and records **approval evidence** (decision, timestamp,
  approver name/contact, note, version) that is never overwritten.
- **Invoices:** `issueInvoice` mints a unique per-place number
  (`INV-<place>-<seq>`), is **idempotent** per `(placeId, idempotencyKey)`, and
  server-calculates integer subtotal/discount/tax/total. `voidInvoice` (cannot
  void a `paid` invoice), `listInvoices`. `recordManualPayment` requires a
  completed booking, is idempotent per booking, and can settle an invoice.

## Task 05 — Retention & reporting (`convex/retention.ts`, `convex/reporting.ts`)

- **Idempotent automations:** every run writes an `automationRuns` row keyed by
  a stable `dedupeKey` (e.g. `satisfaction_follow_up:<bookingId>`).
  `scheduleCompletionFollowups` (called by `completeJob`) short-circuits on
  reprocessing, so a completion event never schedules a duplicate follow-up.
- **Suppression:** contact `optOut` records a `suppressed` run; quiet hours defer
  delivery via `convex/quietHours.ts` while still lodging the queue row.
- **Feedback routing:** `recordSatisfactionFeedback` — rating ≤ 3 opens a
  high-priority `customerServiceCases` recovery case and **suppresses** the
  public review request; rating ≥ 4 releases the review request exactly once.
- **Referrals:** `generateReferralCode` (opaque, PII-free, idempotent per
  contact) + `attachReferralLead` (attributes a lead by code, rejects
  self-referral, never merges customers).
- **Dashboard & reconciliation:** `reporting.getDashboard` (funnel, revenue,
  response time, sources, reviews, invoices, automation counts) and
  `reporting.reconcile`, which recomputes each headline metric a second,
  independent way and flags disagreement (`reconciled: true` for a consistent
  dataset). `retention.getAutomationHealth` summarizes runs by rule/status.

## Tests

- `convex/scheduling.test.ts` — eligibility reasons, double-booking rejection,
  reschedule/cancel history + notifications, role + cross-workspace denial.
- `convex/fieldService.test.ts` — completion gate + override + technician denial,
  quote supersede + renewed-approval evidence, invoice idempotency/numbering,
  tax math, paid-invoice void protection, cross-workspace job denial.
- `convex/retention.test.ts` — follow-up idempotency, opt-out suppression,
  negative-feedback recovery + review suppression, positive-feedback single
  send, referral attribution + self-referral block, dashboard reconciliation.

Run: `pnpm test` · `pnpm typecheck` · `pnpm lint` · `pnpm build`.
