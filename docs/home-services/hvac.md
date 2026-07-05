# HVAC / Air Conditioning

> How AC & HVAC businesses operate, and how to build booking for them.
> See [README](./README.md) for the shared booking models (A–D) and schema plan.

In this market (Thailand / condos & shops), "HVAC" is mostly **split-type air
conditioning**: cleaning, gas top-up, repair, and new installation. The demo
merchant *Clean Air AC Service* ("Wall unit AC deep clean, from THB 700") is
exactly this module.

---

## 1. How the business really operates

HVAC is unusual because it spans **all four booking models at once**, depending on
the job type. A single AC merchant sells commodity cleaning *and* diagnostic
repair *and* project installs.

| Job type | Booking model | Price known up front? | Site visit to quote? | Demand pattern |
|---|---|---|---|---|
| Routine cleaning | A — instant book | Yes (per unit / BTU) | No | Seasonal, plannable |
| Preventive maintenance plan | A + recurring | Yes (per visit) | No | Contract, recurring |
| Repair (not cooling, leaking, noisy) | C — quote after diagnosis | No | Usually yes | Spiky, emergency in heat |
| Gas / refrigerant top-up | C (often flat-ish) | Sometimes | Yes (part of diagnosis) | On demand |
| New install / replacement | D — survey then quote | No | Yes (site survey) | Planned, high value |

Key operational realities:

- **Emergency demand is real.** An AC failure in a heatwave is urgent; dispatchers
  triage these ahead of routine work. Modern shops let customers
  [self-schedule 24/7 instead of playing phone tag](https://quantumbyte.ai/articles/hvac-company-service-booking-app),
  and route urgent jobs to the first available technician by
  [location, expertise, and availability](https://www.workiz.com/blog/hvac/hvac-service-scheduling-best-practices/).
- **Cleaning is priced per unit**, often by AC type/size (wall, ceiling, cassette)
  and BTU. This makes it genuinely instant-bookable.
- **Repair needs a diagnosis first.** The merchant rarely quotes blind; they
  inspect (or ask for a photo/video + symptom) and then price parts + labour.
- **Before/after photos** are standard proof for cleaning; symptom photos/videos
  speed up repair triage.
- **Recurring maintenance** (2–4 cleans/year) is the retention engine — model it
  as a repeating booking series, not a one-off lead.

---

## 2. Booking model per job type

### 2a. Cleaning — Model A (instant book)

The whole point: no back-and-forth. Customer picks unit type + quantity + a slot,
sees a price, and it's booked.

```mermaid
flowchart LR
    A[Open AC place page] --> B[Pick 'AC deep clean']
    B --> C[Choose unit type + how many units]
    C --> D[App shows price + duration]
    D --> E[Pick date + arrival window]
    E --> F[Confirm booking]
    F --> G[Merchant notified + slot locked]
```

- **Booked when:** the customer confirms the slot. No merchant approval needed.
- **Price:** `basePrice × unit count` (e.g. THB 700 × 3 units).

### 2b. Repair — Model C (diagnose → quote → schedule)

```mermaid
flowchart LR
    A[Describe problem + upload photo/video] --> B[Merchant reviews]
    B --> C{Can price remotely?}
    C -- Yes --> D[Send quote]
    C -- No --> E[Book a paid diagnostic visit]
    E --> F[On-site diagnosis]
    F --> D[Send quote]
    D --> G{Customer approves?}
    G -- Yes --> H[Schedule repair window]
    G -- No --> I[Close / declined]
    H --> J[Repair done + invoice]
```

- **Booked when:** the customer approves the quote (or when they book the paid
  diagnostic visit, if one is needed first).
- **Diagnostic fee** is common and often credited toward the repair if approved.

### 2c. Install — Model D (survey → estimate → deposit → install day)

Same shape as [moving](./moving.md): a site survey sizes the unit and checks
access/electrical, then a formal estimate, a deposit to hold the date, and an
install appointment. Highest-value, lowest-frequency.

---

## 3. Customer steps (detailed)

### Cleaning (instant)
1. **Discover** the AC place from the catalog.
2. **Select service** — "Wall unit AC deep clean".
3. **Specify units** — type (wall/ceiling/cassette) and count; app computes price.
4. **Pick a slot** — date + arrival window (e.g. 13:00–15:00).
5. **Provide address + contact** — unit/floor, gate/parking notes.
6. **Confirm** — booking is locked; receive confirmation + reminder.
7. **Be present at the visit** — technician cleans, shows before/after photos.
8. **Pay** — flat per-unit price.
9. **Review** — rate the visit; optionally set up a recurring plan.

### Repair (quote-first)
1. **Discover** and open "AC not cooling / leaking / noisy".
2. **Describe symptoms** — when it started, indoor/outdoor unit, error codes.
3. **Upload photo/video** of the unit and any water/ice/leak.
4. **Suggest a preferred time** and mark urgency (emergency vs flexible).
5. **Receive a quote** — either remote or after a diagnostic visit.
6. **Approve** the quote (pay diagnostic fee/deposit if required).
7. **Confirm the repair window.**
8. **Be present, approve any scope change** discovered on-site.
9. **Pay + review.**

---

## 4. Merchant steps (detailed)

### Setup (once)
- Publish the place (already supported via `createMerchantPost`).
- Define services with a **booking model** per item: cleaning = instant (priced
  per unit), repair = quote, install = survey.
- Set **availability** (working days, slot length, blackout dates) and service area.

### Cleaning (instant)
1. Receive the confirmed booking (auto-locked slot).
2. Assign a technician; optimize the day's route.
3. Send an on-the-way / reminder message.
4. Perform cleaning, capture before/after photos.
5. Mark complete, collect payment, request review.

### Repair (quote-first)
1. Receive the lead with symptom description + media.
2. **Triage urgency** — emergency (heatwave breakdown) jumps the queue.
3. Decide: quote remotely, or book a **paid diagnostic visit**.
4. Diagnose, then **build a quote** (parts + labour + call-out).
5. Send quote with validity window; follow up if unanswered.
6. On approval, schedule the repair window.
7. Do the work; if scope grows, send a revised quote before proceeding.
8. Complete, invoice, request review; offer a maintenance plan.

---

## 5. End-to-end sequence (repair example)

```mermaid
sequenceDiagram
    actor C as Customer
    participant App
    actor M as Merchant/Tech
    C->>App: "AC not cooling" + photo + preferred time
    App->>M: New repair lead (flag: urgent?)
    M->>App: Needs on-site check → offer diagnostic slots
    App->>C: Diagnostic visit options + fee
    C->>App: Book diagnostic slot
    M->>C: On-site diagnosis
    M->>App: Quote (compressor/gas/board + labour)
    App->>C: Quote + repair slots
    C->>App: Approve + pick window
    App->>M: Repair booking confirmed
    M->>C: Perform repair (+ before/after photos)
    M->>App: Mark complete + invoice
    C->>App: Pay + review + (optional) maintenance plan
```

---

## 6. State model

**Cleaning (instant):**
```
requested? no → confirmed → en_route → in_progress → completed → reviewed
                                                   ↘ cancelled / no_show
```

**Repair (quote-first):**
```
lead(new)
  → [optional] diagnostic booking(confirmed → completed)
  → quote(sent) → quote(approved|declined|expired)
  → booking(confirmed → en_route → in_progress → completed)
  → review
```

Maps onto today's `leads.status` (`new → quoted → booked → completed →
review_requested`) but splits `quoted`/`booked` into real `quotes` and `bookings`
rows as described in the [README schema plan](./README.md#5-suggested-data-model-evolution).

---

## 7. What to build for this module

**Fields to add to an `items` row (cleaning):**
- `bookingModel: "instant"`, `priceUnit: "per_unit"`, `basePrice`, `unitTypes`
  (wall/ceiling/cassette), `durationMinutes`.

**Fields (repair):**
- `bookingModel: "quote"`, `requiresSiteVisit: true`, `diagnosticFee`,
  `diagnosticFeeCreditable: bool`.

**New capabilities, in priority order:**
1. **Availability + slot picking** — unlocks instant cleaning bookings (Model A).
2. **Quote object + approve flow** — turns repair leads into real jobs (Model C).
3. **Urgency flag + triage view** for the merchant (emergency AC demand).
4. **Recurring maintenance series** — schedule N cleans/year from one setup.
5. **Install survey + deposit** (Model D) — reuse the moving machinery.

**Reuse what exists:** the R2 image pipeline for symptom + before/after photos,
and the existing contact channels for notifications until in-app messaging lands.

---

## 8. Edge cases & rules

- **Emergency vs scheduled:** surface an "urgent" path; don't bury a heatwave
  breakdown in the same queue as a routine clean.
- **Scope change on-site:** repairs often reveal extra faults — require a revised
  quote before extra work, so the price stays trustworthy.
- **Per-unit multi-AC homes:** price and duration scale with unit count; the slot
  length must reflect it (3 units ≠ 1 unit of time).
- **No-show / not-home:** define a fee and a reschedule path; technicians' time is
  the cost.
- **Warranty on repairs:** track a warranty window per completed repair so repeat
  visits for the same fault are handled fairly.
- **Seasonality:** cleaning demand spikes before hot season; maintenance plans
  smooth it out.
