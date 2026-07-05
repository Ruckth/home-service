# Shared Data Model

## Entities

- `contacts`: customer identity, phone, LINE, email, booking count.
- `conversations`: LINE/chat state, messages, handoff status, response timing.
- `leads`: top-of-funnel intent, answers, attribution, status.
- `quotes`: merchant price commitment with line items and expiry.
- `bookings`: schedule, arrival window, recurrence, confirmation state.
- `jobs`: technician assignment, work status, checklist, photos.
- `payments`: amount, method, status, receipt, tax invoice flag.
- `reviews`: requested/submitted review and internal rating.
- `retentionReminders`: service due date and book-again token.
- `customerServiceCases`: complaints, low reviews, callbacks.
- `dashboardMetrics`: optional rollups for source/campaign reporting.

## Statuses

- Lead: `new`, `qualified`, `quoted`, `booked`, `completed`,
  `review_requested`, `lost`.
- Quote: `draft`, `sent`, `viewed`, `accepted`, `declined`, `expired`,
  `converted`.
- Booking: `requested`, `confirmed`, `assigned`, `en_route`, `in_progress`,
  `completed`, `cancelled`, `no_show`.
- Job: `assigned`, `accepted`, `on_the_way`, `arrived`, `working`,
  `completed`, `cancelled`.
- Payment: `pending`, `paid`, `refunded`.
- Reminder: `scheduled`, `sent`, `converted`, `dismissed`.

## Compatibility

The existing `places`, `items`, `leads`, and `bookings` behavior must continue
to work. New fields are optional unless created by new workflow mutations.
