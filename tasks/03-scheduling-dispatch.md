# Task Group 03 — Scheduling and Dispatch

**Owner:** Engineering + designer
**Dependencies:** Customers/leads; technician/service configuration
**Exit:** Qualified leads can be safely booked and managed through appointment changes.

## Tasks

- [ ] Implement appointment, assignment, availability, absence, service window, and status-event models.
- [ ] Implement slot engine for merchant hours, service duration, skills, service area, absence, and existing assignments.
- [ ] Add transaction/constraint protection against concurrent double booking.
- [ ] Build dispatcher day/week calendar and unassigned-job queue.
- [ ] Build appointment create, assign, reschedule, cancel, reason, and history workflows.
- [ ] Build optional customer slot-selection/confirmation link with expiration and concurrency handling.
- [ ] Send confirmation, configurable reminder, reschedule, cancellation, and technician-assignment notifications.
- [ ] Surface provider failures and prevent duplicate notifications.
- [ ] Add booking and schedule analytics events.
- [ ] Test timezones, service windows, concurrent requests, provider delays, and permission boundaries.

## Acceptance criteria

- Eligible slot results explain why a technician is included/excluded.
- Two concurrent requests cannot reserve the same unavailable technician/window.
- Confirmation contains correct local date/time, service address/window, merchant, and change/cancel path.
- Reschedule/cancel preserves old and new values, reason, actor, and notifications.
- Calendar and job/customer histories agree.


## Implementation status (continuation pass)

Backend delivered in `convex/scheduling.ts` (authorized, audited, tested):

- ✅ Appointment/assignment/absence/status-event models — reuses `bookings` +
  `jobs`; adds `technicianAbsences`; status events via immutable `auditEvents`.
- ✅ Slot/eligibility engine with per-technician include/exclude **reasons**
  (`getEligibleTechnicians`): merchant skills, absence, existing assignments.
- ✅ Concurrent double-booking protection (`assignTechnician`) — serializable
  transaction + skill/absence/overlap gates. Tested.
- ✅ Assign / reschedule / cancel with mandatory reason + old/new preserved in
  immutable history (`getAppointmentHistory`); reschedule re-checks tech
  availability; cancel voids pending reminders.
- ✅ Confirmation/reminder/**reschedule**/**cancellation** notifications through
  the durable queue; duplicate-send prevented by the claim/dedupe sweep.
- ✅ Dispatcher board data (`listAppointments`, unassigned queue).
- ✅ Tests: timezones, windows, concurrent assign rejection, permission
  boundaries (`convex/scheduling.test.ts`).

Deferred / blocked:

- ⛔ Dispatcher calendar **UI** and customer slot-selection/confirmation link UI
  (backend primitives ready; UI + auth-provider wiring pending).
- ⛔ Technician-assignment *customer* message — currently recorded as audit only
  (no dedicated notification type added to avoid queue-semantics churn).
