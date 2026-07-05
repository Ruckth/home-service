# Customer: LINE Intake, Confirmation, Reminders

## Requirements

- LINE guided intake asks: service, units/scope, property type, area, preferred
  date, urgency, and photos.
- Confirmation message includes booking ID, service, date, arrival window,
  technician if assigned, and merchant contact.
- Reminder cadence:
  - T-24h before visit
  - T-1h or T-2h before departure
  - en-route message when technician status becomes `on_the_way`
- Reschedule links must be tokenized.

## Acceptance

- Booking stores `rescheduleToken`.
- Booking stores 24h and final reminder timestamps.
- Message templates can be generated without LINE credentials.
