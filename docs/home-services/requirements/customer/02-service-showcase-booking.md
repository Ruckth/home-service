# Customer: Service Showcase and Booking

## Requirements

- Show service cards with category, booking model, price label, and description.
- Bookable services must show live price, duration, date, arrival window,
  recurrence, contact, and address notes.
- Instant bookings become `confirmed`.
- Request bookings become `requested` and wait for merchant acceptance.
- Quote-only services must keep the lead form path.
- Existing Cleaning and AC cleaning behavior must remain unchanged.

## Acceptance

- Customer can submit instant booking.
- Customer can submit request booking.
- Non-bookable item still creates a lead.
