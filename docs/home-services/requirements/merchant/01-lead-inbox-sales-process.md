# Merchant: Lead Inbox and Sales Process

## Requirements

- Lead inbox must show source, campaign, customer, channel, problem, preferred
  time, answers, and status.
- Manual phone leads and LINE leads should use the same `leads` entity.
- Admin can move lead to `qualified`, `quoted`, `booked`, or `lost`.
- Sales qualification asks service-specific questions.
- Price path must be one of: fixed price, estimate range, site assessment
  required, emergency callout.

## Acceptance

- New lead appears in admin dashboard.
- Admin can qualify a lead.
- Admin can create a quote from a lead.
