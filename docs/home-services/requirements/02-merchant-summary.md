# Merchant Summary

## Flow

```text
Incoming phone / LINE / web lead
-> Lead inbox
-> Sales qualification
-> Price path
-> Quote or assessment visit
-> Work scheduling
-> Assign technician / crew
-> Reminders and dispatch
-> On-site checklist + photos
-> Payment + receipt
-> Review handling
-> Retention / repeat sales
-> Dashboard KPI
```

## Requirements

- Admin must see all leads in one inbox with source, campaign, status, service,
  contact channel, problem, preferred time, and duplicate hints.
- Sales must classify the lead into one price path: fixed price, estimate range,
  site assessment required, or emergency callout.
- Quotes must have line items, discount, total, status, expiry, and follow-up.
- Scheduling must support assessment visit and work visit separately.
- Dispatch must prevent assigning the same technician to overlapping work.
- Technician job packet must include customer, contact, address notes, service,
  price, checklist, and before/after photo capture.
- Payment must record method, amount, paid time, receipt, and tax invoice flag.
- Reviews under 4 stars must open a customer service case.
- Repeat reminders must create both a customer book-again path and a merchant
  callback opportunity.
