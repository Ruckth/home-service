# Customer Care Passport — Phase 0 Contract

This contract locks the decisions required before Phase 1. It does not add
customer properties, assets, service events, care plans, or customer messages.

## Rollout

- The Passport is disabled when a merchant has no settings record.
- The deterministic demo merchant is explicitly enabled; live merchants must
  be enabled individually by an owner.
- Customer messages are Thai-first with English fallback. The first-release
  timezone is `Asia/Bangkok`.
- A public-review invitation requires a configured, valid HTTPS destination.
  No destination means no invitation.
- The pilot treatment allocation is 50%. Assignment is deterministic by
  `contactId`, falling back to `bookingId` when a contact is unavailable, so a
  retry cannot change cohorts.
- Treatment uses the asset-specific care path and control retains the generic
  reminder. One completed service may enter only one path; the shared service
  event/dedupe identity must suppress the other path.

## Initial Asset and Closeout Contract

- Initial categories are `hvac_ac_unit`, `plumbing_fixture`, and
  `plumbing_system`.
- Existing job photos, checklist completion, and completion summary remain the
  completion gates and evidence source.
- For an existing asset, the incremental minimum is selecting the asset and
  confirming the service type.
- For a new asset, the incremental minimum is category, display name, location,
  and service type.
- Diagnosis, materials, condition detail, make, model, serial number,
  installation date, and warranty details are optional when unknown.
- The closeout must make the next-care choice explicit: default cadence,
  custom date, or no follow-up. It must not silently create a reminder.
- The Phase 2 phone flow must keep the incremental closeout median at or below
  60 seconds without weakening the existing completion gates.

## Access Contract

- Owners and dispatchers may manage property, asset, and office context within
  their own merchant workspace.
- A technician may see operational access notes and asset/service history only
  for a job assigned to their linked technician profile.
- Technician responses exclude unrelated customer notes, office notes,
  lifetime spend, payment totals, and other financial context.
- Every Passport read and write starts from `placeId`; a contact identifier is
  never sufficient authorization by itself.

## Baseline Definitions

- The baseline window is inclusive of `from` and `to` timestamps.
- Completed jobs are jobs whose `completedAt` falls inside the window.
- Internal-feedback response is submitted internal reviews divided by all
  internal reviews created inside the window.
- Generic-reminder conversion is converted reminders divided by reminders
  whose current status is `sent` or `converted`, using reminder creation time
  for the cohort. Scheduled reminders are not treated as delivered.
- Repeat-customer rate is contacts with at least two completed jobs inside the
  window divided by contacts with at least one completed job inside it.
- Every rate exposes numerator and denominator and returns `null` for an empty
  denominator.
- Recovery first-response time is unavailable until Phase 4 adds
  `firstRespondedAt`; resolution time must not be substituted.

