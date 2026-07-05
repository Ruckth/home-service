# Home Services SaaS Requirements

This folder is the implementation-ready requirement pack for the Thailand-first
home-services SaaS. It turns the earlier research into two coordinated product
surfaces:

- **Customer:** discover, trust, contact, book or approve a quote, pay, review,
  and book again.
- **Merchant / Admin / Technician:** receive leads, qualify, quote, schedule,
  dispatch, complete work, collect payment, handle reviews, and sell again.

## Master Flow

```text
Discovery -> Landing -> Attribution -> LINE/Call/Book
-> Guided intake or booking
-> Quote approval or instant/request booking
-> Confirmation + reminders
-> Technician work
-> Payment + review
-> Retention / book again
```

## Merchant Flow

```text
Incoming phone / LINE / web lead
-> Lead inbox
-> Sales qualification
-> Price path
-> Quote or assessment
-> Work scheduling
-> Assign technician
-> Reminder + dispatch
-> On-site checklist and photos
-> Payment + receipt
-> Review handling
-> Repeat sales
-> KPI dashboard
```

## Spec Index

- [Product overview](./00-product-overview.md)
- [Customer summary](./01-customer-summary.md)
- [Merchant summary](./02-merchant-summary.md)
- [Shared data model](./03-shared-data-model.md)
- [Implementation phases](./04-implementation-phases.md)
- Customer specs: [discovery](./customer/01-discovery-attribution-cta.md),
  [showcase/booking](./customer/02-service-showcase-booking.md),
  [LINE/reminders](./customer/03-line-intake-confirmation-reminders.md),
  [payment/review/retention](./customer/04-payment-review-retention.md)
- Merchant specs: [lead/sales](./merchant/01-lead-inbox-sales-process.md),
  [quote/schedule/dispatch](./merchant/02-quotation-scheduling-dispatch.md),
  [reminders/technician](./merchant/03-reminders-technician-workflow.md),
  [payment/closeout](./merchant/04-payment-invoice-job-closeout.md),
  [service/repeat](./merchant/05-customer-service-review-repeat-sales.md)
- Research notes: [reminders](./research/01-reminder-cadence.md),
  [cycles](./research/02-repeat-service-cycles.md),
  [sales/quote](./research/03-sales-and-quote-best-practices.md),
  [LINE ops](./research/04-line-thailand-ops.md)
- Audit: [spec audit](./audit/01-spec-audit.md),
  [implementation checklist](./audit/02-implementation-audit-checklist.md)

## MVP Rule

Every feature must support this loop before optimization work is added:

```text
Lead -> Quote/Booking -> Assign -> Reminder -> Complete -> Payment -> Review -> Repeat
```
