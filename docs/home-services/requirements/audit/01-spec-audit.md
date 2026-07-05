# Spec Audit

## Checks

- Customer and merchant flows use the same entities and statuses.
- Existing booking slice is preserved.
- Customer lead, booking, quote, job, payment, review, and retention are linked.
- Reminder cadence includes confirmation, T-24h, final reminder, and en-route.
- Repeat reminders use service-specific intervals.
- LINE is primary, but phone and web remain supported.

## Result

This spec is decision-complete for phased implementation. Integrations that need
external credentials are specified as templates/stubs until configured.
