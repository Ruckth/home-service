# Plumbing

> How plumbing businesses operate, and how to build booking for them.
> See [README](./README.md) for the shared booking models (A–D) and schema plan.

The demo merchant *Bangkok Home Fix* ("Leak inspection and small plumbing repair,
from THB 900") is this module. Plumbing is a **reactive, diagnostic trade**: most
work starts with a problem the customer can't fully describe, and price depends on
what the plumber finds behind the wall.

---

## 1. How the business really operates

Plumbing is the archetypal **quote-first (Model C)** trade, with a heavy skew
toward **emergency demand** — a burst pipe or active leak cannot wait.

| Job type | Booking model | Price up front? | Site visit to quote? | Demand |
|---|---|---|---|---|
| Emergency leak / burst / blockage | C, expedited | No | Yes (fast) | Very high urgency |
| Standard task (tap, toilet, water heater swap) | B — request to book | Often yes (task price) | No | Plannable |
| Diagnostic / "something's wrong" | C — diagnose → quote | No | Yes | On demand |
| Renovation / re-pipe | D — survey → estimate | No | Yes | Planned, high value |

Realities:

- **The scope is hidden.** A "leak" can be a THB 300 washer or a THB 15,000
  in-wall pipe. Blind quoting is risky, so plumbers price *after* seeing it.
  This is exactly why the trade quote flow is capture → assess → quote → schedule,
  with a signature and sometimes a deposit before work
  ([field-service quoting pattern](https://fieldcamp.ai/features/quotes/)).
- **Emergencies dominate perception.** Speed of first response is the whole game;
  a [missed or slow response is lost revenue](https://ownedoperatedinsights.beehiiv.com/p/is-your-problem-lead-volume).
- **Call-out / diagnostic fee is normal**, often credited toward the repair.
- **Standard tasks can be productized.** "Replace a tap", "install a water heater",
  "unclog a drain" have predictable prices and can be request-to-book (Model B).
- **Arrival windows, not exact times** — job durations are unpredictable.

---

## 2. Booking model per job type

### 2a. Emergency — Model C, expedited

```mermaid
flowchart LR
    A[Report emergency + photo] --> B[Mark urgent]
    B --> C[Merchant sees priority alert]
    C --> D[Confirm call-out fee + ETA window]
    D --> E[Plumber dispatched]
    E --> F[On-site diagnosis]
    F --> G[Quote for repair]
    G --> H{Approve?}
    H -- Yes --> I[Fix now]
    H -- No --> J[Pay call-out only]
    I --> K[Invoice + review]
```

- **Booked when:** merchant confirms the call-out (the visit itself is the booking);
  the *repair* is approved on-site.

### 2b. Standard task — Model B (request to book)

```mermaid
flowchart LR
    A[Pick 'Replace kitchen tap'] --> B[See task price + duration]
    B --> C[Request date + window]
    C --> D{Merchant confirms?}
    D -- Yes --> E[Booked]
    D -- Propose alt --> C
    E --> F[Visit + do task]
    F --> G[Pay + review]
```

- **Booked when:** merchant accepts the requested slot.

### 2c. Diagnostic — Model C
Same as [HVAC repair](./hvac.md#2b-repair--model-c-diagnose--quote--schedule):
describe + photo → maybe remote quote, else paid diagnostic visit → quote →
schedule.

---

## 3. Customer steps (detailed)

### Emergency
1. **Open the plumbing place**, choose "Emergency leak / blockage".
2. **Describe + photo/video** the leak and its location (shut-off valve state).
3. **Mark urgent** and share address + contact.
4. **Accept the call-out fee + ETA window.**
5. **Give access** when the plumber arrives.
6. **Review the on-site quote**, approve or decline the repair.
7. **Pay** (call-out only if declined, or full repair if approved).
8. **Review.**

### Standard task
1. Pick the specific task (e.g. "Install water heater").
2. See the task price + estimated duration.
3. Request a date + arrival window; add address/contact.
4. Get confirmation (or an alternative slot) from the merchant.
5. Be present for the visit.
6. Pay + review.

---

## 4. Merchant steps (detailed)

### Setup
- Publish the place; define services with booking models: emergency + diagnostic =
  quote, standard tasks = request-to-book with fixed prices.
- Set a **call-out / diagnostic fee** and whether it's creditable.
- Set availability + service area; optionally an "accepting emergencies" toggle.

### Handling a job
1. **Receive lead**; emergencies raise a priority alert.
2. **Confirm call-out + ETA** (emergency) or **accept/propose a slot** (standard).
3. **Diagnose on-site**, then **build a quote** (parts + labour + call-out).
4. **Present the quote**; on approval, do the work.
5. **Scope change** → revised quote before continuing.
6. **Complete, invoice, request review.**

---

## 5. End-to-end sequence (emergency example)

```mermaid
sequenceDiagram
    actor C as Customer
    participant App
    actor M as Plumber
    C->>App: Emergency leak + photo (urgent)
    App->>M: PRIORITY alert
    M->>App: Confirm call-out fee + ETA window
    App->>C: ETA + fee accepted
    M->>C: Arrive + diagnose
    M->>App: On-site quote (part + labour)
    App->>C: Quote
    C->>App: Approve
    M->>C: Repair now
    M->>App: Complete + invoice
    C->>App: Pay + review
```

---

## 6. State model

**Emergency / diagnostic (Model C):**
```
lead(new, urgent)
  → callout booking(confirmed → en_route → on_site)
  → quote(sent) → quote(approved|declined)
  → [if approved] work(in_progress → completed)
  → review
```

**Standard task (Model B):**
```
lead(new) → booking(requested → confirmed → in_progress → completed) → review
                          ↘ declined / rescheduled
```

Maps to today's `leads.status` (`new → quoted → booked → completed →
review_requested`) with `quotes`/`bookings` split out per the
[README schema plan](./README.md#5-suggested-data-model-evolution).

---

## 7. What to build for this module

**`items` fields:**
- Standard task: `bookingModel: "request"`, `priceUnit: "flat"`, `basePrice`,
  `durationMinutes`.
- Diagnostic/emergency: `bookingModel: "quote"`, `requiresSiteVisit: true`,
  `calloutFee`, `calloutFeeCreditable`, `emergencyEligible: bool`.

**Capabilities, priority order:**
1. **Urgency flag + merchant priority view** — emergencies are the core of this trade.
2. **Quote object + on-site quote entry** (plumber quotes from the field).
3. **Request-to-book with fixed prices** for standard tasks (Model B).
4. **Call-out fee handling** (charge + credit toward repair).

**Reuse:** R2 photos for leak evidence; existing channels for ETA notifications.

---

## 8. Edge cases & rules

- **Access & shut-off:** prompt the customer to locate/close the main valve before
  arrival — it limits damage and speeds the fix.
- **Water damage risk:** emergencies may need same-hour dispatch; a slow response
  isn't just a lost job, it's a bigger repair.
- **Hidden scope:** always require a revised quote before opening walls/floors.
- **Call-out only outcome:** if the customer declines the repair, still capture the
  call-out fee cleanly.
- **Parts availability:** some fixes need a return visit for parts — model a
  follow-up booking linked to the same job.
- **Landlord vs tenant:** who approves and who pays can differ; capture the
  decision-maker's contact.
