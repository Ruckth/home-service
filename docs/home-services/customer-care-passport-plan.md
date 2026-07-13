# Customer Care Passport — HVAC & Plumbing Feature Plan

## Decision

Build **Customer Care Passport**: a merchant workspace that connects a
customer, their service address, their maintainable equipment/fixtures, every
visit, the post-service review, and the next recommended action.

It is deliberately not a generic CRM. The merchant should be able to answer
three questions in under 15 seconds:

1. **What did we last do at this property?**
2. **What needs attention next, and why?**
3. **Is this customer happy, at risk, or ready to book again?**

This extends the product's existing completed-job → private feedback → recovery
or public-review → repeat-reminder loop. The current loop is sound, but its
history is attached primarily to a booking and a generic service label. It
cannot yet identify *which AC* was cleaned or *which plumbing fixture* was
repaired, so it cannot give a technician useful context or issue a precise
follow-up recommendation.

## Merchant Value

| Merchant problem | Customer Care Passport outcome |
| --- | --- |
| Technician arrives without the last diagnosis, parts, or photos. | A job opens with the property's asset history, last service, warranty, and before/after evidence. |
| Six-month AC reminders are generic and easy to ignore. | The reminder names the affected unit, its room, and the completed work; booking again preserves its history. |
| A leak repair turns into a second call because the prior diagnosis is lost. | The merchant can see fixture/location, repair method, warranty, and any unresolved follow-up. |
| Low ratings reach the owner too late or mix with normal work. | Private feedback opens an owned recovery task with a response SLA and suppresses public-review solicitation. |
| The business cannot identify its most valuable returning households. | A customer timeline shows completed work, lifetime spend, due care, feedback, and repeat bookings. |

### Why HVAC and plumbing first

- **HVAC:** a household often has several units with different rooms, BTU,
  usage, condition, and maintenance cadence. A 6-month generic reminder is
  useful, but an asset-specific reminder and prior-service evidence are much
  more bookable.
- **Plumbing:** a new leak is often related to a specific fixture, pipe run,
  drain, valve, water heater, or past repair. Technicians need diagnosis,
  materials, access notes, and warranty history before arriving.
- Both categories create repeat, referral, and reputation value without asking
  the merchant to adopt a complicated back-office system.

## Product Boundaries

### In scope for the first release

- Customer and property timeline for merchants.
- Asset records for AC units and plumbing fixtures/systems.
- Technician closeout capture that creates or updates an asset in a few taps.
- Asset-specific maintenance recommendation and a one-tap Book Again flow.
- Private post-service feedback, recovery workflow, public-review eligibility,
  and merchant-facing outcome tracking.
- Consent, quiet-hours, opt-out, role permissions, audit events, idempotency,
  and merchant/place isolation.

### Explicitly out of scope

- IoT telemetry, predictive failure models, and automatic diagnosis.
- A consumer account, live technician tracking, or real-time asset monitoring.
- A full warranty-claims system or public-review provider scraping.
- Auto-sending a public-review request after a low rating or unresolved case.
- General CRM campaigns unrelated to a completed home-service job.

## Experience Design

```mermaid
flowchart LR
  A["Lead / booking"] --> B["Customer + property matched"]
  B --> C["Technician sees job packet\n+last visits, assets, photos, notes"]
  C --> D["Complete job\nupdate asset + service event"]
  D --> E["Private satisfaction check\n24–48 hours"]
  E -->|"1–3 stars"| F["Recovery case\nowner response SLA"]
  E -->|"4–5 stars"| G["Eligible public-review request"]
  D --> H["Asset care plan\nnext due date"]
  H --> I["Named reminder + Book Again"]
  I --> B
```

### Merchant surfaces

1. **Customer Passport (`/admin/customers/[contactId]`)**
   - Header: name, preferred channel, last job, next due action, review/recovery
     status, total completed jobs and spend.
   - Properties tab: address, access/parking notes, assets at that property.
   - Timeline tab: lead, quote, booking, job, payment, feedback, recovery case,
     review request, reminder, and repeat booking in chronological order.
   - `Next best action` is a single human-readable recommendation such as
     “AC in master bedroom due for deep clean in 12 days” or “Call back today:
     2/5 feedback after kitchen leak repair.”

2. **Technician job packet (`/tech/jobs/[id]`)**
   - Before work: asset card with location, last diagnosis, materials, warranty
     end, access notes, and previous before/after photos.
   - Closeout: choose existing asset or `Add asset`; capture service performed,
     diagnosis, materials, condition, warranty, next-care interval, and photos.
   - The form must work with a minimal capture path; fields that are not known
     are optional and may be enriched by the office later.

3. **Admin command center (`/admin`)**
   - Add a `Care due` queue alongside the existing review, retention, and
     customer-service queues.
   - Group due work by: overdue, due in 30 days, recovery SLA breached, and
     customers who booked again.
   - Avoid dashboard bloat: show counts and the next actionable records; the
     Passport is the drill-down surface.

### Customer message sequence

| Moment | Message purpose | Guardrail |
| --- | --- | --- |
| 24–48h after completed job | Private “How did it go?” check | Existing opt-out and quiet-hours rules apply. |
| 1–3 star feedback | Confirm a merchant will follow up | Open a high-priority recovery case; suppress public-review request. |
| 4–5 star feedback | Invite a review only where the merchant has a connected destination | Do not claim a public review was posted without evidence. |
| Asset care due | Name asset + service + reason + one-tap Book Again | Send only with consent, within quiet hours, and at most once per care plan until action/dismissal. |

## HVAC and Plumbing Data Model

Use new tables rather than overloading `bookings`, `jobs`, or
`retentionReminders`. Existing records remain the commercial/job source of
truth; the Passport stores the customer-property-asset context that spans jobs.

```text
contacts
  └─ customerProperties              (one customer may have several service addresses)
       └─ serviceAssets               (AC unit, drain, water heater, valve, etc.)
            └─ assetServiceEvents     (one event per relevant completed job)
                 └─ assetCarePlans    (current next-care/reinspection plan)

bookings ── jobs ── payments ── reviews ── customerServiceCases
       \______________________________________________/ 
                       linked into the Passport timeline
```

### `customerProperties`

| Field | Notes |
| --- | --- |
| `placeId`, `contactId` | Every record is merchant-scoped and tied to the known contact. |
| `label`, `address`, `area` | e.g. “สุขุมวิท condo” or “ร้านสาขา 2”; preserve the booking address snapshot separately. |
| `propertyType`, `accessNotes` | Condo/house/shop, floor, parking, building rules, shut-off location where known. |
| `createdAt`, `updatedAt`, `archivedAt` | Archive instead of deleting history. |

Indexes: `by_place_contact`, `by_place`, and `by_contact`. Authorize every
read and mutation from `placeId`; a contact may never be treated as globally
merchant-owned.

### `serviceAssets`

Common fields: `placeId`, `propertyId`, optional `contactId`, `category`,
`displayName`, `locationLabel`, `status`, optional `make`, `model`, `serialNo`,
`installedAt`, `warrantyEndsAt`, `notes`, timestamps, and archive fields.

Category-specific optional data is stored as a validated discriminated object:

| Category | Required useful attributes | Examples |
| --- | --- | --- |
| `hvac_ac_unit` | unit type, BTU band, room/location, condition | wall split, 12k BTU, master bedroom, drain line cleaned |
| `plumbing_fixture` | fixture type, location, issue/repair context | kitchen sink, under-cabinet leak, trap replaced |
| `plumbing_system` | system type, location, relevant details | water heater, main shut-off, drain run, pump |

Do not require manufacturer, model, serial number, or exact installation date
to create an asset. They are high-value when known, but demanding them during
an emergency repair would reduce adoption.

### `assetServiceEvents`

An immutable event links `placeId`, `assetId`, `propertyId`, `bookingId`,
`jobId`, optional `paymentId`, and `technicianId` to structured closeout data:

- `serviceType`, diagnosis, work performed, materials, condition before/after;
- before/after photo URLs (reference the existing job photos, do not duplicate
  uploads);
- `warrantyNote`, `warrantyEndsAt`, `recommendedAction`, and internal notes;
- `createdAt` and the actor who captured it.

Events are append-only. Corrections create a clear amendment/audit event rather
than rewriting what a customer was originally told.

### `assetCarePlans`

`placeId`, `assetId`, `eventId`, `serviceLabel`, `intervalMonths`, `nextDueAt`,
`status` (`scheduled | sent | converted | dismissed | paused`),
`bookAgainToken`, `convertedBookingId`, timestamps, and a stable `dedupeKey`.

Initial defaults:

| Asset / completed work | Default | Merchant may change |
| --- | --- | --- |
| AC deep clean | 6 months | 3 months for heavy use; 12 months for light use |
| HVAC preventive check | 12 months | Yes |
| Plumbing repair under warranty | Warranty inspection date, if set | Yes |
| Water heater/plumbing maintenance | 12 months | Yes |
| Emergency leak repair with no care recommendation | No automatic plan | Merchant can add a callback |

The new plan may coexist with the current `retentionReminders` during migration.
Once the asset link exists, the asset care plan becomes the source of truth for
future maintenance messages; a compatibility record can point to it until old
dashboard consumers are migrated.

## Delivery Plan

### Phase 0 — Decisions, baseline, and safe rollout

- Confirm the initial categories, minimum closeout fields, Thai copy, review
  destination policy, and which roles can see/edit property notes.
- Add a feature flag per merchant (`customer_care_passport`) and seed one HVAC
  and one plumbing customer with multi-asset history.
- Record current baseline: completed jobs, review-response rate, low-rating
  recovery response time, generic reminder conversion, and repeat-booking rate.
- Define exactly which legacy reminder should be suppressed once an asset plan
  is created. No customer can receive both reminders for the same work.

**Exit:** Product, operations, and engineering agree on data ownership, the
minimum technician flow, and the control-vs-treatment measurement design.

### Phase 1 — Foundation and customer timeline

- Add the four Passport tables, indexes, validators, role checks, audit event
  types, and backward-compatible migration helpers.
- Add `getCustomerPassport(placeId, contactId)` returning only a small summary
  plus paginated timeline/assets; do not collect all merchant records in memory.
- Add property/asset CRUD for office roles, archive semantics, and a customer
  match/create flow that detects phone/LINE/email duplicates without merging
  records automatically.
- Build `/admin/customers/[contactId]` with summary, properties, assets, and
  timeline; use existing shadcn components and Tailwind v4 patterns.

**Exit:** An authorized merchant can open a known customer and accurately see
their completed HVAC/plumbing history across properties without crossing tenant
boundaries.

### Phase 2 — Technician closeout and asset history

- Add a compact Passport section to the technician job page.
- On job completion, let a technician attach each serviced asset, add a new
  asset, and record the result; preserve the current before/after-photo and
  checklist completion gates.
- Create asset events transactionally with the job completion action. Retrying
  the completion must not create duplicate events or care plans.
- Support office edits as explicit amendments with an audit entry, not a silent
  rewrite of technician evidence.

**Exit:** A completed AC cleaning and a plumbing repair each create a usable,
auditable asset event and appear in the correct customer timeline.

### Phase 3 — Asset care plan and Book Again

- Create a care plan from the technician/office recommendation or default
  service cadence; show and allow editing of the next due date before saving.
- Reuse the existing notification queue, quiet-hours utility, contact opt-out,
  and idempotent automation ledger. Add an `asset_care_reminder` rule/dedupe
  key rather than bypassing those protections.
- Add named asset context to the Book Again screen. Pre-fill the service and
  property, allow the customer to change time/address, and link the resulting
  booking back to the care plan as `converted`.
- Add `Care due` rows and filters to the admin dashboard, with actions to send,
  pause, dismiss, or schedule a manual callback.

**Exit:** A merchant can turn a completed AC service into one precise future
booking without duplicate messaging or loss of customer consent.

### Phase 4 — Post-service review and service recovery

The repository already schedules satisfaction follow-up, opens recovery cases
for negative feedback, and suppresses public-review requests. This phase makes
those capabilities operationally complete in the Passport:

- Show feedback, case owner, response deadline, and resolution outcome on the
  customer timeline and customer header.
- Add recovery-case ownership, `firstRespondedAt`, `resolutionCode`, optional
  goodwill amount, and a customer-visible follow-up note where appropriate.
- Set a measurable SLA: owner assigned immediately; first human contact within
  one business day; status cannot become `resolved` without a resolution code.
- Allow public-review invitation only after 4–5 star internal feedback and no
  open recovery case for that job. Track request/destination click if a provider
  supports it; never infer a posted review.
- Add an outcome check 7 days after recovery: resolved, no response, rebooked,
  refunded, or escalated.

**Exit:** Every low score has an accountable recovery outcome, and every
positive public-review request is policy-safe and evidence-based.

### Phase 5 — Measurement, pilot review, and rollout

- Extend reporting with asset history coverage, care plans due/sent/converted,
  time-to-recovery, repeat booking by asset category, and review-request funnel.
- Add drill-down from every aggregate to scoped customer/care-plan records and
  reconciliations against bookings, payments, reviews, and automation runs.
- Pilot with 3–5 HVAC/plumbing merchants for four weeks. Start care reminders
  as a controlled cohort (for example, 50% of eligible completed jobs) so the
  incremental repeat rate can be measured honestly.
- Run the post-launch review described below before enabling the flag by default.

**Exit:** Metrics reconcile, pilot merchants can use the flow without support
intervention, and the rollout decision is based on observed repeat/recovery
outcomes rather than message volume.

## Acceptance Criteria

### Workflow correctness

- A customer may have multiple properties; an asset is always attached to one
  property and never appears in another merchant's view.
- HVAC and plumbing technicians can complete the minimal closeout in under 60
  seconds after the existing job completion requirements are satisfied.
- Re-running completion or a queue worker does not duplicate an asset event,
  care plan, notification, public-review request, or recovery case.
- An existing generic retention reminder is replaced/suppressed when an
  equivalent asset care plan is created.
- A Book Again conversion is linked to the original care plan and asset, while
  a new booking remains an independent commercial record.

### Customer trust and review safeguards

- Opt-out, quiet hours, channel consent, timezone, and suppression rules are
  honored for all new messages.
- Ratings 1–3 create a high-priority owned case and never trigger a public
  review request.
- Ratings 4–5 may prompt a public review only if no open recovery case exists.
- Merchant users see only the information allowed by their role; technician
  views exclude unrelated customer notes and financial totals.

### Merchant usability

- Customer header answers last service, next due action, and satisfaction risk
  without scrolling through a raw event log.
- Dashboard shows only actionable due/recovery work and each row links to its
  Passport context.
- The technician can use previous service evidence before starting and leave
  asset history after finishing without switching to a desktop workflow.

## Verification Plan

### Automated

- Convex unit/integration tests for tenant/role isolation, duplicate contact
  handling, multi-property assets, asset-event idempotency, care-plan
  supersession, quiet-hours/opt-out, Book Again conversion, review suppression,
  recovery SLAs, and reporting reconciliation.
- Playwright desktop and mobile scenarios:
  HVAC repeat clean → asset event → positive feedback → review eligibility →
  6-month asset reminder → Book Again; and plumbing leak repair → low feedback
  → assigned recovery → resolved case.
- Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` before each
  meaningful handoff, with `pnpm dev` and `pnpm convex` running for visual/E2E
  checks per the repository guide.

### Manual pilot checklist

- Office user finds a returning household by phone/LINE/email and sees the
  correct property, asset, prior job photos, and warranty note.
- Technician can complete one AC and one plumbing job on a phone-sized viewport.
- A low-score customer receives a human response, not an automated review ask.
- A care reminder sent from the dashboard names the right asset and opens a
  booking that preserves the property/service context.

## Success Metrics and Post-Launch Review

### Guardrail metrics

- 0 duplicate care/review messages per dedupe key.
- 100% of low ratings have an owner; at least 90% receive a first human response
  within one business day.
- No tenant-isolation or unauthorized-field-access incidents.
- <5% of care-plan messages result in a support complaint or opt-out.

### Value metrics (compare pilot cohort with the baseline/control cohort)

| Metric | Initial success signal |
| --- | --- |
| Completed HVAC/plumbing jobs with an asset attached | ≥80% by week 4 |
| Technician closeout median time | ≤60 seconds incremental time |
| Asset care reminder → Book Again conversion | At least 25% higher than generic reminder conversion |
| Repeat booking within the recommended interval | Positive lift versus control; evaluate by category, not one blended number |
| Low-rating recovery resolved within SLA | ≥90% |
| Positive internal feedback → public review request | Measure request/click only; do not treat it as a posted-review rate |

### Four-week review agenda

1. Reconcile every metric with source bookings, jobs, payments, reviews, and
   automation runs; exclude test/seed data.
2. Review false or annoying reminders, duplicate-contact cases, incomplete
   technician records, and recovery cases that missed SLA.
3. Interview at least one owner, dispatcher, and technician in each pilot
   merchant: was the last-service context used before a job, and was the next
   action clear?
4. Keep, change, or remove default care intervals based on actual rebooking and
   complaint data. Do not add automation merely because a dashboard count rose.
5. Decide: enable for more HVAC merchants, enable plumbing separately, iterate
   the closeout flow, or keep feature-flagged. Expansion requires guardrails to
   pass and a measurable repeat/recovery benefit.

## Implementation Order

1. Feature flag, schema, authorization, and minimal customer timeline.
2. Technician asset capture plus immutable service events.
3. Asset care plans, message dedupe, and Book Again linkage.
4. Review/recovery ownership and timeline visibility.
5. Dashboard, reporting, controlled pilot, and the four-week review.

This sequence gives merchants useful job context first, then turns that context
into repeat revenue only after the underlying data and trust safeguards work.
