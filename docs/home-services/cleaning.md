# Cleaning

> How cleaning businesses operate, and how to build booking for them.
> See [README](./README.md) for the shared booking models (A–D) and schema plan.

Cleaning is the **easiest module to turn into a real booking** and the best place
to ship Model A first. Scope is standardized, price is a function of
size/rooms/frequency, and no diagnosis is needed — a customer can pick a plan and
a slot and be done.

---

## 1. How the business really operates

Cleaning is **instant/request book (Model A/B)** with a strong **recurring**
component (weekly/biweekly maintenance). Unlike the trades, price is knowable up
front from a few inputs.

| Job type | Booking model | Price up front? | Site visit? | Demand |
|---|---|---|---|---|
| Standard / maintenance clean | A — instant book | Yes (by size/rooms) | No | Recurring, plannable |
| Deep clean | A or B | Yes (higher tier) | No | On demand |
| Move-in / move-out clean | B — request to book | Yes (tiered) | No | Event-driven |
| Post-renovation / specialty | B/C — confirm scope | Sometimes | Occasionally | On demand |

Realities:

- **Priced by inputs, not by inspection.** Common models: per bedroom + per
  bathroom, per square footage, or a flat rate by property size. A quote can be
  computed instantly from size + service tier — e.g. summing typical room times ×
  an hourly rate ([instant quote pattern](https://www.cleaningbusinessacademy.com/client-follow-up-system-cleaning-business/)).
- **Hourly vs fixed price is a real choice.** Same-size homes vary in how long they
  take, so some operators bill hourly; others quote fixed by size and absorb the
  variance. Support both (`per_hour` and `per_unit`/`flat`).
- **Distinct service tiers matter.** Maintenance vs deep vs move-out have different
  scopes and prices; list them separately so customers don't expect deep-clean
  results at a maintenance price ([tiered service pattern](https://billed.app/guides/invoicing/cleaning-service/)).
- **Recurring is the business.** Weekly/biweekly/monthly plans drive retention;
  a booking should be able to repeat on a cadence.
- **Adaptive intake helps pricing.** Ask property type + size first, then branch
  (pets, deep-clean add-ons, multi-storey access) — an
  [adaptive booking form](https://getperspective.ai/templates/cleaning-service-booking)
  captures square footage, rooms, and special requests, then confirms an arrival
  window automatically.
- **Before/after photos** build trust and reduce disputes.

---

## 2. Booking model per job type

### 2a. Standard clean — Model A (instant book)

```mermaid
flowchart LR
    A[Pick cleaning place] --> B[Choose tier: maintenance / deep / move-out]
    B --> C[Enter property size: bedrooms + bathrooms / sqft]
    C --> D[Add-ons: pets, windows, oven...]
    D --> E[App computes price + duration]
    E --> F[Pick date + arrival window]
    F --> G{One-off or recurring?}
    G -- One-off --> H[Confirm booking]
    G -- Recurring --> I[Set cadence + confirm series]
    H --> J[Slot locked + merchant notified]
    I --> J
```

- **Booked when:** the customer confirms the slot (no approval needed).
- **Price:** computed from tier + size + add-ons.

### 2b. Move-out / specialty — Model B (request to book)

For higher-variance jobs (post-renovation dust, heavy move-out), let the merchant
confirm the requested slot and adjust the tier/price if the described scope is
larger than a standard clean.

```mermaid
flowchart LR
    A[Pick 'Move-out clean'] --> B[Describe property + condition + photos]
    B --> C[Request date + window]
    C --> D{Merchant confirms scope + price?}
    D -- Yes --> E[Booked]
    D -- Adjust --> C
    E --> F[Clean + before/after photos]
    F --> G[Pay + review]
```

---

## 3. Customer steps (detailed)

### Standard / recurring
1. **Open the cleaning place**, choose a **tier** (maintenance / deep / move-out).
2. **Enter property size** — bedrooms + bathrooms (or sqft) + property type.
3. **Add extras** — inside oven/fridge, windows, pets present, balcony, etc.
4. **See the computed price + estimated duration.**
5. **Pick date + arrival window** and address/access notes (keys, gate, parking).
6. **Choose one-off or recurring** (weekly / biweekly / monthly).
7. **Confirm** — booking (or series) is locked.
8. Be reachable at the visit; approve access.
9. **Pay + review**; adjust or pause the recurring plan anytime.

### Move-out / specialty
1. Pick the specialty tier; **describe condition + upload photos**.
2. Request a date + window.
3. Merchant confirms scope/price (or adjusts).
4. Clean happens; before/after photos.
5. Pay + review.

---

## 4. Merchant steps (detailed)

### Setup
- Publish the place; define **tiers as items** (maintenance / deep / move-out).
- Choose the **pricing rule** per tier: `per_unit` (rooms), `per_sqft`, `flat`,
  or `per_hour`; set add-on prices and default duration.
- Set **availability** (slots per day, crew size) and service area.

### Handling a job
1. Receive the confirmed booking (instant) or request (specialty).
2. Assign a cleaner/crew; optimize the route.
3. Send on-the-way / reminder.
4. Clean per the tier checklist; capture before/after photos.
5. Mark complete, collect payment, request review.
6. For recurring: auto-generate the next visit in the series.

---

## 5. End-to-end sequence (recurring standard clean)

```mermaid
sequenceDiagram
    actor C as Customer
    participant App
    actor M as Cleaner
    C->>App: Tier + size + add-ons
    App->>C: Instant price + duration
    C->>App: Pick slot + set biweekly cadence
    App->>M: Booking series confirmed
    M->>C: On-the-way reminder
    M->>C: Clean (+ before/after photos)
    M->>App: Mark complete + charge
    C->>App: Review
    App->>M: Auto-create next visit (in 2 weeks)
```

---

## 6. State model

**One-off (Model A):**
```
booking(confirmed → en_route → in_progress → completed → reviewed)
                 ↘ cancelled / no_show / rescheduled
```

**Recurring:**
```
plan(active) ──generates──> booking #1 → booking #2 → booking #3 ...
plan(paused|cancelled) stops future generation
```

Maps to today's `leads.status` (`new → quoted → booked → completed →
review_requested`), but cleaning skips `quoted` for instant tiers and needs a
recurring `plan` concept beyond a single lead — see the
[README schema plan](./README.md#5-suggested-data-model-evolution).

---

## 7. What to build for this module

**`items` fields:**
- `bookingModel: "instant" | "request"`, `priceUnit: "per_unit" | "per_sqft" |
  "flat" | "per_hour"`, `basePrice`, `perBedroom`, `perBathroom`, `addOns[]`,
  `durationRule`.

**New capabilities, priority order:**
1. **Price calculator** from size/rooms/add-ons (the core of instant cleaning).
2. **Availability + slot booking** (Model A) — this is the fastest real "booking"
   the platform can ship.
3. **Recurring plan / series generation** (weekly/biweekly/monthly).
4. **Adaptive intake form** that branches on property type/size.
5. **Before/after photo capture** at completion.

> This is the recommended **first module to implement booking on**, because it
> proves the whole schedule + slot-lock + payment loop without needing a quote or
> survey step.

---

## 8. Edge cases & rules

- **Access without the customer present:** key handoff, lockbox, or building
  reception — capture access instructions at booking.
- **Scope larger than described:** for one-off/move-out, allow the crew to flag an
  under-scoped job and propose an adjusted price before/at the visit.
- **Cancellation / reschedule window:** define a cutoff (e.g. 24h) and any fee.
- **Recurring skips & pauses:** customer should pause/skip a single occurrence
  without cancelling the whole series.
- **Supplies:** clarify whether the customer or crew provides cleaning products
  and equipment (affects price).
- **Pets & fragile items:** capture in intake to set expectations and duration.
