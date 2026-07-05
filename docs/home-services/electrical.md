# Electrical

> How electrical businesses operate, and how to build booking for them.
> See [README](./README.md) for the shared booking models (A–D) and schema plan.

The demo merchant *Bangkok Home Fix* also covers this ("Electrical outlet and
light fixture visit, from THB 1,200"). Electrical work shares plumbing's
**quote-first, diagnostic** shape, but adds a **safety dimension**: power outages,
sparking, and burning smells are urgent *and* dangerous, which changes triage and
liability.

---

## 1. How the business really operates

Electrical is **quote-first (Model C)** for anything diagnostic, **request-to-book
(Model B)** for standard installs, and **survey-based (Model D)** for rewiring or
panel upgrades. Safety-critical faults are the emergency tier.

| Job type | Booking model | Price up front? | Site visit to quote? | Demand |
|---|---|---|---|---|
| Safety emergency (sparking, burning smell, outage) | C, expedited | No | Yes (fast) | Urgent + risk |
| Standard install (outlet, switch, light, fan) | B — request to book | Often yes | No | Plannable |
| Diagnostic ("breaker keeps tripping") | C — diagnose → quote | No | Yes | On demand |
| Rewire / panel / consumer-unit upgrade | D — survey → estimate | No | Yes | Planned, high value |

Realities:

- **Safety triage comes first.** A burning smell or repeated tripping is a hazard;
  the merchant may advise the customer to cut power at the main before arrival.
- **Diagnosis is hidden-scope**, like plumbing — the fault could be one loose
  connection or a failing circuit. Quote after inspection, with a call-out fee.
- **Standard installs are productizable** (fit an outlet, hang a ceiling light,
  install a fan) with predictable prices → request-to-book.
- **Compliance & qualification matter.** Electrical work carries liability;
  surface the merchant's credentials and keep a record of what was done.
- **Arrival windows, not exact times.**

---

## 2. Booking model per job type

### 2a. Safety emergency — Model C, expedited

```mermaid
flowchart LR
    A[Report hazard: sparking / smell / outage] --> B[Safety prompt: cut power at main]
    B --> C[Mark urgent + photo]
    C --> D[Merchant priority alert]
    D --> E[Confirm call-out + ETA]
    E --> F[On-site inspection]
    F --> G[Quote]
    G --> H{Approve?}
    H -- Yes --> I[Make safe + repair]
    H -- No --> J[Make safe + call-out fee]
    I --> K[Invoice + review]
```

- **Booked when:** merchant confirms the call-out; repair approved on-site.

### 2b. Standard install — Model B (request to book)

```mermaid
flowchart LR
    A[Pick 'Install ceiling light'] --> B[See price + duration]
    B --> C[Request date + window]
    C --> D{Merchant confirms?}
    D -- Yes --> E[Booked]
    D -- Propose alt --> C
    E --> F[Install]
    F --> G[Pay + review]
```

### 2c. Rewire / panel upgrade — Model D
Site survey to assess load, wiring condition, and access → formal estimate →
deposit to hold the date → scheduled multi-hour/multi-day work. Same machinery as
[moving](./moving.md).

---

## 3. Customer steps (detailed)

### Safety emergency
1. Open the electrical place, choose "Electrical emergency / hazard".
2. **Read the safety prompt** (cut power at the consumer unit if safe to do so).
3. **Describe + photo** the symptom (which outlets/lights, breaker state).
4. **Mark urgent**, share address + contact.
5. **Accept call-out fee + ETA window.**
6. Give access; electrician makes the situation safe and inspects.
7. **Review the quote**, approve or decline the repair.
8. Pay + review.

### Standard install
1. Pick the task (e.g. "Install ceiling fan").
2. See task price + duration; add any specifics (fixture supplied by whom?).
3. Request a date + window; add address/contact.
4. Get confirmation or an alternative.
5. Be present; confirm placement before work starts.
6. Pay + review.

---

## 4. Merchant steps (detailed)

### Setup
- Publish the place; show credentials/qualifications.
- Define services: emergency + diagnostic = quote; standard installs =
  request-to-book with fixed prices; rewire/panel = survey.
- Set call-out fee (creditable?), availability, service area, "accepting
  emergencies" toggle.

### Handling a job
1. **Receive lead**; hazards raise a priority alert.
2. **Confirm call-out + ETA** (emergency) or **accept/propose a slot** (standard).
3. **Make safe first** on hazards, then inspect and **build a quote**.
4. Present quote; on approval, do the work.
5. Scope change → revised quote.
6. Complete, record what was done (for liability), invoice, request review.

---

## 5. End-to-end sequence (safety emergency)

```mermaid
sequenceDiagram
    actor C as Customer
    participant App
    actor M as Electrician
    C->>App: "Sparking outlet" + photo (urgent)
    App->>C: Safety prompt (cut power at main)
    App->>M: PRIORITY alert
    M->>App: Confirm call-out + ETA
    App->>C: ETA + fee accepted
    M->>C: Arrive, make safe, inspect
    M->>App: Quote (rewire section + labour)
    App->>C: Quote
    C->>App: Approve
    M->>C: Repair + test
    M->>App: Complete + record work + invoice
    C->>App: Pay + review
```

---

## 6. State model

**Emergency / diagnostic (Model C):**
```
lead(new, urgent)
  → callout booking(confirmed → en_route → on_site → made_safe)
  → quote(sent) → quote(approved|declined)
  → [if approved] work(in_progress → completed)
  → review
```

**Standard install (Model B):**
```
lead(new) → booking(requested → confirmed → in_progress → completed) → review
```

Maps to today's `leads.status` with `quotes`/`bookings` split out per the
[README schema plan](./README.md#5-suggested-data-model-evolution).

---

## 7. What to build for this module

**`items` fields:**
- Standard install: `bookingModel: "request"`, `priceUnit: "flat"`, `basePrice`,
  `durationMinutes`.
- Diagnostic/emergency: `bookingModel: "quote"`, `requiresSiteVisit: true`,
  `calloutFee`, `calloutFeeCreditable`, `emergencyEligible: bool`.

**Capabilities, priority order:**
1. **Safety-prompt + urgency triage** (differentiator vs plumbing: explicit
   make-safe step).
2. **Quote object + on-site quote entry.**
3. **Request-to-book for standard installs.**
4. **Work record / job log** for liability and warranty.
5. **Survey + deposit** for rewire/panel (Model D).

**Reuse:** R2 photos for fault evidence; existing channels for ETA + confirmations.

---

## 8. Edge cases & rules

- **Safety first, always:** the make-safe step can be billable even when the full
  repair is deferred or declined.
- **Credentials & liability:** record who did the work and what was changed;
  surface qualifications on the place page to build trust.
- **Fixture supplied by whom:** clarify whether the customer provides the fitting
  or the merchant sources it (affects price + timeline).
- **Return visit for parts:** model a linked follow-up booking.
- **Power-off coordination:** some jobs require cutting power to the unit/building;
  capture that constraint at booking time.
- **Hidden scope:** revised quote required before opening walls or altering
  circuits.
