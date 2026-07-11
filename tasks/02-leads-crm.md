# Task Group 02 — Lead Capture and CRM

**Owner:** Product/design + engineering
**Dependencies:** Foundation; messaging provider decision
**Exit:** Every inquiry becomes an actionable, measurable lead/customer record.

## Tasks

- [ ] Implement customer, contacts/consent, property, equipment notes, lead, source, tags, activity, attachments, and task models.
- [ ] Build merchant-branded public inquiry form with validation, spam/rate protection, consent, campaign/source capture, and photo upload.
- [ ] Add idempotent submission and customer/duplicate matching rules.
- [ ] Build manual/phone lead creation.
- [ ] Build lead queue with stages, SLA timer, owner, filters, saved views, bulk-safe actions, and empty/error states.
- [ ] Build unified customer/lead detail with timeline, notes, photos, tasks, and next action.
- [ ] Implement configurable qualification form and emergency/out-of-area escalation.
- [ ] Implement acknowledgement template, quiet hours, opt-out/suppression, delivery tracking, retry, and staff failure alert.
- [ ] Record first automation response and first human response separately.
- [ ] Add lost reasons, reopen behavior, and stage-history events.
- [ ] Add search and CSV export with authorization/audit.
- [ ] Instrument analytics and write integration/E2E tests.

## Acceptance criteria

- A valid public submission creates/matches customer/property and creates exactly one lead despite retries.
- Acknowledgement queues within 60 seconds and its eventual delivery/failure is visible.
- Dispatcher can qualify, assign, contact, set next action, book later, or close with a lost reason.
- Search/export respect workspace and role boundaries.
- Funnel timestamps can be reconciled to the activity history.
