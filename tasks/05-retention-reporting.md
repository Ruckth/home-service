# Task Group 05 — Retention Automation and Reporting

**Owner:** Engineering + product/data
**Dependencies:** Reliable completion and financial events
**Exit:** Completed jobs generate appropriate follow-up and owners can audit results.

## Tasks

- [ ] Implement automation rule/run models with trigger, conditions, scheduling, idempotency, retry, cancellation, and audit.
- [ ] Build satisfaction follow-up 24–48 hours after completion.
- [ ] Route negative feedback to urgent recovery task and suppress public review request.
- [ ] Send eligible review request and track request/click where provider/link permits; do not claim a posted review without evidence.
- [ ] Calculate/edit maintenance schedule from service/equipment and send reminder with booking path.
- [ ] Generate referral code/link and associate resulting lead without exposing customer data.
- [ ] Define canonical analytics events and metric dictionary.
- [ ] Build dashboard funnel, response time, source, jobs, revenue, reviews, repeat, and automation health.
- [ ] Add drill-down from every metric and consistent filtered CSV export.
- [ ] Add scheduled reconciliation tests between dashboard and source records.

## Acceptance criteria

- Reprocessing a completion event never schedules duplicate follow-up.
- Negative feedback never triggers the normal public-review request and appears in an owned recovery queue.
- Opt-out, quiet hours, consent, timezone, and suppression work in every retention automation.
- Dashboard cards match drill-down and reconciliation queries for a seeded test dataset.
- A repeat/referral lead links correctly without merging unrelated customers.


## Implementation status (continuation pass)

Backend delivered in `convex/retention.ts` + `convex/reporting.ts` (authorized,
audited, tested):

- ✅ Automation run ledger (`automationRuns`) with stable dedupe keys →
  reprocessing a completion never schedules a duplicate follow-up
  (`scheduleCompletionFollowups`, called by `fieldService.completeJob`).
- ✅ Satisfaction follow-up scheduled 24–48h after completion, deferred by quiet
  hours, suppressed for opt-out contacts.
- ✅ Negative feedback (`recordSatisfactionFeedback`, ≤3★) → high-priority
  recovery case in the owned queue + **suppresses** the public review request;
  positive (≥4★) releases the review request exactly once.
- ✅ Referral code/link generation (opaque, PII-free, idempotent) + lead
  association without merging customers; self-referral blocked
  (`generateReferralCode`, `attachReferralLead`).
- ✅ Dashboard (`reporting.getDashboard`: funnel, response time, sources, jobs,
  revenue, reviews, repeat, invoices, automation counts) with drill-down data.
- ✅ **Reconciliation** primitive (`reporting.reconcile`) recomputes each
  headline metric independently and flags disagreement; `getAutomationHealth`.
- ✅ Tests: follow-up idempotency, opt-out suppression, negative→recovery +
  review suppression, positive→single send, referral + self-referral block,
  dashboard reconciliation (`convex/retention.test.ts`).

Deferred / blocked:

- ⛔ Maintenance-schedule editing UI (interval computed on completion via
  existing `retentionReminders`; editor UI pending).
- ⛔ Provider click/open tracking for review links (needs a real provider;
  system never claims a *posted* review without evidence).
- ⛔ Dashboard/report **UI** + filtered CSV export UI (data layer ready).
