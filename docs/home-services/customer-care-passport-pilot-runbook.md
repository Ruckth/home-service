# Customer Care Passport — Pilot Runbook (Phase 5)

Operational guide for running the 3–5 merchant, four-week pilot described in
[the feature plan](./customer-care-passport-plan.md). The locked decisions live
in [the Phase 0 contract](./customer-care-passport-phase-0-contract.md).

## Enabling a pilot merchant

1. An **owner** of the workspace calls
   `customerCarePassport.updateCustomerCarePassportSettings` with
   `enabled: true`, `treatmentAllocationPercent: 50`, and (required before any
   public-review invitation can go out) an https `reviewDestination`.
2. A merchant with no settings row is disabled; nothing messages customers.
3. Cohort assignment is deterministic per contact (FNV-1a over `contactId`,
   falling back to `bookingId`), so retries can never flip a customer between
   treatment and control. Control customers keep the generic reminder path;
   treatment customers get the asset-specific care path. One completed service
   enters exactly one path — enforced at generic-reminder creation, at care
   plan scheduling, and at delivery claim.

## What runs automatically

| Loop | Cadence | Guardrails |
| --- | --- | --- |
| Notification queue sweep | 5 min | Quiet hours (21:00–08:00 Asia/Bangkok), opt-out re-check at claim, care-plan status re-check at claim |
| Care plan sweep (`assetCarePlans.processDueCarePlans`) | 15 min | `asset_care_reminder:<planId>` dedupe key — at most one message per plan; control cohort never messages |

## Weekly pilot checks (owner or ops)

> Surfaces: the `/admin` console (Care due queue + Passport pilot report
> card) is the **unauthenticated demo deployment** and always shows the
> deterministic `demo-seed-ac` merchant. For a real pilot merchant, run the
> authorized queries with the merchant's `placeId`:
> `passportReporting.getPassportReport` and
> `passportReporting.reconcilePassport` (both require the `reports.read`
> capability). The card demonstrates exactly what those queries return.

1. Review the **Passport pilot report** (demo card, or the authorized
   queries above for a live merchant). The reconciliation result must be
   "Metrics reconcile" with `dataComplete: true` — a truncated read fails
   the `data_completeness` row by design and certifies nothing. Any red row
   maps to `passportReporting.reconcilePassport` output:
   - `duplicate_care_messages_per_plan` / `duplicate_automation_dedupe_keys`
     must be 0 (guardrail: 0 duplicate messages per dedupe key).
   - `resolved_cases_without_code` and `open_cases_without_owner` must be 0.
   - `bookings_messaged_by_both_paths` must be 0 (cohort integrity).
2. **Care due** queue: clear overdue rows by sending, pausing, dismissing, or
   opening a callback. Drafts represent technician next-care choices awaiting
   office confirmation of the due date.
3. **Customer service** queue: every open case shows its response deadline;
   "SLA overdue" rows breach the one-business-day first-response target
   (guardrail: ≥90% within SLA). Record 7-day outcomes when prompted
   (resolved / no response / rebooked / refunded / escalated).
4. `passportReporting.getPassportReport` for the pilot window gives the
   value metrics with numerators/denominators and drill-down ids:
   - `assetCoverage` — completed jobs with an asset attached (target ≥80% by
     week 4; `uncoveredJobIds` lists the jobs to chase).
   - `carePlans.treatment.conversion` vs `genericReminderConversion` (target:
     ≥25% relative lift, compared per category via `repeatByCategory`, never
     as one blended number).
   - `recovery` — owned rate (target 100%), first response within SLA,
     median time to first response / resolution.
   - `reviewFunnel` — requested → submitted → invited → clicked. "Invited"
     counts invitations *offered* (eligibility confirmed at submission), not
     screens rendered; "clicked" is the tap-through. `postedReviews` is
     `not_tracked_by_design`; never report a posted-review rate.

## Four-week review

Work through the agenda in the plan's
[Success Metrics and Post-Launch Review](./customer-care-passport-plan.md#success-metrics-and-post-launch-review)
section, using:

- `getPassportReport` + `reconcilePassport` for every number (exclude the
  deterministic demo merchant `demo-seed-ac`).
- The audit timeline (`passport.*` and `recovery.*` actions) for
  false/annoying reminders, duplicate contacts, incomplete technician records,
  and SLA misses.
- Merchant interviews (owner, dispatcher, technician per pilot merchant): was
  last-service context used before a job, and was the next action clear?

Expansion requires the guardrails to pass **and** a measured repeat/recovery
benefit versus control — not message volume.
