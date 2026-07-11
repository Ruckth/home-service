# Task Group 04 — Field Service, Quote, and Invoice

**Owner:** Engineering + designer
**Dependencies:** Scheduling; service catalog
**Exit:** A technician can complete a real job with defensible approval and financial records.

## Tasks

- [ ] Implement job and validated status-transition service with immutable history.
- [ ] Build technician “today” list and mobile job detail.
- [ ] Add en route/arrival updates and customer notifications.
- [ ] Implement checklist run, diagnosis, internal/customer notes, photos, and upload resilience.
- [ ] Implement quote, versions, line items, integer money, tax, discount permissions, expiry, and templates.
- [ ] Build customer quote view and approval/rejection evidence flow.
- [ ] Ensure quote changes supersede old versions and require renewed approval.
- [ ] Implement completion gates, completion summary, warranty note, and authorized override.
- [ ] Implement invoice numbering, PDF/print view, issue/void states, and manual payment recording.
- [ ] Add customer completion notification and documents link.
- [ ] Add job/quote/invoice analytics events and audit sensitive actions.
- [ ] Test mobile usability, authorization, money properties, duplicate actions, and poor-network retries.

## Acceptance criteria

- Technician can run the workflow on the pilot's smallest supported phone width.
- Quote totals are repeatable, server-calculated, currency-correct, and tied to the approved version.
- Job cannot complete without required fields unless a permitted, audited override is supplied.
- Invoice number is unique within merchant rules and duplicate requests do not create another invoice.
- Customer and office see consistent approved work and completion information.


## Implementation status (continuation pass)

Backend delivered in `convex/fieldService.ts` (authorized, audited, tested):

- ✅ Validated job status machine with immutable history (`transitionJob`),
  field capture (`saveJobProgress`: diagnosis, notes, materials, checklist
  ticks, before/after photos).
- ✅ Technician "today" + job detail reads (`listTechnicianJobs`,
  `getJobDetail`).
- ✅ En-route/arrival updates + one-shot customer en-route notification.
- ✅ Quote **versions** (`createQuoteVersion`): a new version supersedes the old
  (status → expired, linked) so old approval no longer applies; integer money,
  server-calculated totals, discount.
- ✅ Customer approval/rejection **evidence** captured on the token flow
  (`acceptQuoteByToken`/`declineQuoteByToken`): decision, timestamp, approver
  name/contact, note, version; never overwritten; superseded quotes refused.
- ✅ Completion **gates** (before+after photo, full checklist, summary) with
  audited owner **override** (`override.complete`); completes booking; triggers
  idempotent retention follow-up.
- ✅ Invoice numbering (unique per place) + **idempotent** issuance
  (`issueInvoice`), PDF/print-ready fields, issue/void states (`voidInvoice`,
  paid-void protection), manual payment (`recordManualPayment`, idempotent).
- ✅ Job/quote/invoice/payment analytics via audit events + `reporting`.
- ✅ Tests: gates + override + role denial, quote supersede + renewed approval,
  invoice idempotency/numbering/tax, cross-workspace denial
  (`convex/fieldService.test.ts`).

Deferred / blocked:

- ⛔ Mobile technician **UI** on smallest supported width, PDF rendering, and
  poor-network UX (backend + gates ready; UI + auth wiring pending).
