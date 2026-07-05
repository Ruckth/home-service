# Merchant: Quotation, Scheduling, Dispatch

## Requirements

- Quote includes title, line items, subtotal, discount, total, status, expiry,
  and follow-up date.
- Quote statuses: draft, sent, viewed, accepted, declined, expired, converted.
- Booking request can be accepted by merchant.
- Dispatch creates a job from a booking.
- Dispatch must avoid assigning one technician to conflicting active jobs.

## Acceptance

- Lead can become quote.
- Requested booking can become confirmed.
- Confirmed booking can become assigned job.
