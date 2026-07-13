# Home Services Research — Module Guide

Research notes on how each home-service business actually operates, how customers
and merchants move through a job, and how to model that in this codebase.

Start here for the shared concepts, then read the per-module docs:

- [HVAC / Air conditioning](./hvac.md)
- [Plumbing](./plumbing.md)
- [Electrical](./electrical.md)
- [Cleaning](./cleaning.md)
- [Moving](./moving.md)
- [Customer Care Passport feature plan](./customer-care-passport-plan.md) —
  customer/property/asset history, post-service review recovery, and repeat
  care for HVAC and plumbing merchants.

> Sources for the operational patterns below are field-service and marketplace
> writeups (ServiceTitan, Workiz, Housecall Pro, Supermove/Elromco moving guides,
> and marketplace analyses). Content was rephrased for compliance with licensing
> restrictions. Inline links appear where a specific claim leans on a source.

---

## 1. Where the product is today

The current app is a **lead marketplace**, not a booking engine. The data model
(`convex/schema.ts`) is:

```
places  (the merchant / business profile + contact links)
  └── items   (a service or offer the place sells)
        └── leads  (a customer inquiry about a place, optionally about an item)
```

A `lead` already carries a lifecycle:

```
new → quoted → booked → completed → review_requested
```

And the customer submits: name, contact, channel (`phone | line | facebook | email`),
a free-text `problem`, and an optional `preferredTime`.

**What this means:** the app captures *intent* and then pushes the real
conversation off-platform (LINE, phone, Facebook). Nothing is scheduled, priced,
or paid inside the app yet. Every module below is described in two layers:

1. **How the business really runs** — the real-world job lifecycle.
2. **How it maps onto our model today, and what we'd add to support it.**

---

## 2. The core question: "Are they booked? When? What does booking mean?"

Home services almost never share one booking model. The right model depends on
how much the merchant needs to know *before* they can commit a price and a time.
Four models cover almost everything:

### Model A — Instant book (fixed price, fixed slot)
The service is standardized enough to price up front (e.g. "wall AC deep clean,
THB 700"). The customer picks a time slot and the job is confirmed immediately.
This is the [on-demand, fixed-price experience](https://apps.apple.com/au/app/mr-usta-home-services/id1084154341)
customers like for convenience.

- **Booked when:** at checkout, before anyone talks.
- **Needs:** a real catalog price, a schedule/availability grid, slot locking.

### Model B — Request to book (customer proposes, merchant confirms)
Customer requests a time window; the merchant accepts, declines, or proposes an
alternative. Common when the merchant is a small crew with limited slots.

- **Booked when:** merchant accepts the request.
- **Needs:** request state, merchant accept/decline, notifications.

### Model C — Quote first, then book (diagnostic / variable scope)
The merchant can't price the job until they know more. They collect a description
and photos (or do a site/video visit), send a quote, and only then is a time
booked. This is the classic trades flow: capture → assess → quote → schedule.

- **Booked when:** the customer approves the quote.
- **Needs:** quote objects, approval, optional deposit.

### Model D — Survey then book (large / high-value jobs)
For big jobs (a move, a full AC install), the merchant runs a structured survey
(in-person or [video walk-through](https://networkmoving.com/blog/what-to-expect-from-a-virtual-moving-survey))
to build an inventory, then issues a binding or non-binding estimate, usually with
a deposit to hold the date.

- **Booked when:** the customer signs/approves and pays a deposit.
- **Needs:** survey/inventory capture, estimate, deposit, signed confirmation.

**Our current app only implements the front half of Model C** — it captures the
lead and marks it `quoted`/`booked` by hand. There is no scheduling, quoting UI,
or payment yet.

---

## 3. The universal job lifecycle

Every module is a variation on this backbone. Individual docs show where each
module skips, adds, or expands a stage.

```mermaid
flowchart LR
    D[Discover place / service] --> R[Request or book]
    R --> A[Assess / diagnose / survey]
    A --> Q[Quote / confirm price]
    Q --> S[Schedule a visit window]
    S --> V[Visit + do the work]
    V --> P[Pay]
    P --> C[Close + review]
    C -. recurring .-> S
```

- **Instant-book (Model A)** collapses `R→A→Q` into checkout.
- **Trades (Model C)** spend most of their effort in `A→Q`.
- **Moving (Model D)** adds a heavy `A` (survey/inventory) and a deposit at `Q`.

### Where each side acts

```mermaid
sequenceDiagram
    actor Cust as Customer
    participant App as Marketplace app
    actor Merch as Merchant
    Cust->>App: Browse place / service
    Cust->>App: Submit request (problem, photos, time)
    App->>Merch: Notify: new lead
    Merch->>App: Assess (questions / photos / visit)
    Merch->>App: Send quote + offered slots
    App->>Cust: Show quote + slots
    Cust->>App: Approve + pick slot (+ deposit)
    App->>Merch: Confirm booking
    Merch->>Cust: Do the work on-site
    Merch->>App: Mark complete + invoice
    Cust->>App: Pay + leave review
```

---

## 4. Module comparison matrix

| Module | Default booking model | Emergency demand? | Recurring? | Price known up front? | Site visit needed to quote? |
|---|---|---|---|---|---|
| HVAC / AC | A for cleaning, C for repair, D for install | High (heat / breakdown) | Yes (maintenance plans) | Cleaning: yes. Repair/install: no | Usually for repair & install |
| Plumbing | C (B for standard jobs) | Very high (leaks) | Rare | Only for standard tasks | Often |
| Electrical | C (B for standard jobs) | High (outage / safety) | Rare | Only for standard tasks | Often |
| Cleaning | A or B | Low | Yes (weekly/biweekly) | Yes, priced by size/rooms | No (photos/size enough) |
| Moving | D | Low | No | No — needs inventory | Yes (survey / video) |

Takeaways for the platform:

- **Cleaning and AC-cleaning are the easiest to turn into real instant bookings** —
  standardized scope, price by unit/size. Ship Model A here first.
- **Plumbing / electrical / AC-repair need a quote step.** Build Model C: photos +
  description → quote → schedule. This is the natural upgrade of today's lead flow.
- **Moving needs the survey + deposit machinery.** Highest effort; do it last.

---

## 5. Suggested data-model evolution

Today's `leads` table is doing the work of *inquiry*, *quote*, and *booking* all at
once via one `status` field. To support real booking, split responsibilities. This
is a proposal, not yet implemented:

```
places      — unchanged (merchant profile)
items       — add: bookingModel ("instant" | "request" | "quote" | "survey"),
                    basePrice, priceUnit ("flat" | "per_unit" | "per_hour" | "quote"),
                    durationMinutes, requiresSiteVisit (bool)
availability — merchantId, weekday/slot rules + blackout dates (for Models A/B)
leads       — unchanged intake; the "front door"
quotes      — leadId, line items, total, validUntil, status
                    ("draft" | "sent" | "approved" | "declined" | "expired")
bookings    — leadId/quoteId, itemId, scheduledStart, scheduledEnd,
                    status ("requested" | "confirmed" | "en_route" | "in_progress"
                    | "completed" | "cancelled" | "no_show"),
                    depositAmount, paymentStatus
reviews     — bookingId, rating, comment
```

Rationale:

- A **lead** is a top-of-funnel intent. Keep it cheap and channel-agnostic.
- A **quote** is a merchant commitment to a price. It needs its own status and
  expiry so "quoted" isn't just a lead flag.
- A **booking** owns the schedule and money. Separating it from the lead lets one
  lead spawn a recurring series of bookings (maintenance plans, weekly cleaning).
- **Availability** is what unlocks Model A/B; without it, instant book is impossible.

The migration path is incremental: today's `status` values map cleanly
(`new`→lead, `quoted`→quote, `booked`→booking, `completed`→booking, and
`review_requested`→review), so no data is lost when the tables are split.

---

## 6. Cross-cutting concerns (apply to every module)

- **Response speed is the conversion lever.** In home services, a slow or missed
  first response is [revenue already paid for that never becomes a job](https://ownedoperatedinsights.beehiiv.com/p/is-your-problem-lead-volume).
  Fast acknowledgement + booking beats collecting more leads.
- **Trust and quality variance are the hard part.** Home services resist pure
  productization because [local execution and trust dominate](https://www.ainvest.com/news/842-billion-lie-home-services-marketplace-model-broke-2606/).
  Reviews, photos of work, and clear scope matter more than raw listing volume.
- **Arrival windows, not exact times.** Trades quote a window (e.g. 9am–12pm)
  because job durations vary. Model this as `scheduledStart`/`scheduledEnd`.
- **Photos everywhere.** Before/after photos drive both accurate quotes and trust.
  Reuse the existing UploadThing image upload pipeline (`/api/uploadthing`).
- **Off-platform handoff is a leak.** Today the app hands the conversation to LINE.
  Every stage kept in-app (quote, schedule, pay) is a stage you can measure and
  a reason for the merchant to stay.

---

## 7. Recommended build order

1. **Cleaning + AC cleaning as instant/request book (Model A/B).** Fastest path to
   a real "booking" and the clearest value over the current lead form.
2. **Quote flow (Model C) for plumbing, electrical, AC repair.** Upgrade the lead
   into a first-class quote → approve → schedule loop.
3. **Recurring bookings** (maintenance plans, weekly cleaning).
4. **Survey + deposit (Model D) for moving and AC install.**
