# Booking Slice #1 — Cleaning + AC cleaning (Model A/B)

> How we turned the first slice of the marketplace from a **lead form** into a
> real **booking engine**, without breaking the existing lead/quote flow.
> Read [README](./README.md) §2 (booking models), §5 (schema plan), §7 (build
> order), plus [cleaning.md](./cleaning.md) and [hvac.md](./hvac.md) first.

---

## 1. The problem this solves

Today the app captures *intent* and pushes the real conversation off-platform
(LINE / phone / Facebook). Nothing is priced, scheduled, or confirmed in-app —
see [README §1](./README.md#1-where-the-product-is-today).

The two easiest services to make genuinely bookable are **cleaning** and
**AC cleaning**: scope is standardized and price is a function of a few inputs,
so no diagnosis is needed ([README §4 matrix](./README.md#4-module-comparison-matrix)).
This slice ships **Model A (instant book)** and **Model B (request to book)** for
those two, and leaves every other service on the existing lead/quote path.

```mermaid
flowchart LR
    subgraph Before["Before — lead only"]
        L1[Browse place] --> L2[Fill lead form] --> L3[Off-platform chat]
    end
    subgraph After["After — booking + lead"]
        B1[Browse place] --> B2{Item bookable?}
        B2 -- "instant / request" --> B3[Configure + price + slot]
        B3 --> B4[Confirm / request booking]
        B2 -- "quote only" --> B5[Lead form - unchanged]
    end
```

---

## 2. Scope of this slice

| In scope | Out of scope (later slices) |
|---|---|
| Model A instant book (AC clean, maintenance/deep clean) | Model C quote flow (repair) — still uses lead form |
| Model B request to book (move-out clean) | Model D survey + deposit (install, moving) |
| Price + duration calculator from inputs | Payments / deposits |
| Availability → selectable arrival windows | Slot-locking / capacity enforcement |
| Recurring cadence capture (weekly/biweekly/monthly) | Automatic series generation of future visits |
| Graceful demo-mode fallback (no Convex) | In-app messaging / notifications |

The lead/quote flow is **preserved everywhere** — for non-bookable items it is
the only path; for bookable items it appears as a secondary "request a custom
quote" card.

---

## 3. Customer flow (what we built)

```mermaid
flowchart TD
    A[Open place page] --> B[Pick service / tier]
    B --> C{priceUnit?}
    C -- per_unit --> D[Choose unit type + count]
    C -- per_room --> E[Enter bedrooms + bathrooms]
    D --> F[Toggle add-ons]
    E --> F
    F --> G[Live price + duration estimate]
    G --> H[Pick date from availability]
    H --> I[Pick arrival window]
    I --> J{recurringEnabled?}
    J -- yes --> K[Choose cadence]
    J -- no --> L[Enter contact + access notes]
    K --> L
    L --> M{bookingModel?}
    M -- instant --> N[Confirm → status confirmed]
    M -- request --> O[Request → status requested]
```

- **Instant (Model A):** confirmed immediately, no merchant approval.
- **Request (Model B):** merchant confirms scope/price/slot before it's locked.

```mermaid
sequenceDiagram
    actor C as Customer
    participant UI as Place page
    participant CX as Convex
    actor M as Merchant
    C->>UI: Tier + size/units + add-ons
    UI->>C: Instant price + duration (calculateBookingQuote)
    C->>UI: Pick date + arrival window + cadence
    C->>UI: Submit
    alt bookingModel = instant
        UI->>CX: createBooking → booking(confirmed) + mirrored lead(booked)
        CX-->>UI: confirmed
    else bookingModel = request
        UI->>CX: createBooking → booking(requested) + mirrored lead(new)
        CX-->>UI: requested
        M->>CX: (later) accept / adjust
    end
    alt Convex not configured
        UI->>C: Local demo confirmation (nothing persisted)
    end
```

---

## 4. Data model (what changed)

We followed [README §5](./README.md#5-suggested-data-model-evolution) incrementally:
extend `items`, add merchant `availability`, add a real `bookings` table. The
`leads` table intake is unchanged and still the "front door".

```mermaid
erDiagram
    places ||--o{ items : has
    places ||--o{ leads : receives
    places ||--o{ bookings : receives
    items  ||--o{ bookings : "booked as"
    leads  ||--o| bookings : "mirrors"

    items {
        string title
        string priceLabel
        object booking "OPTIONAL: model, priceUnit, prices, duration, unitTypes, addOns"
    }
    places {
        object availability "OPTIONAL: weekdays, arrivalWindows, leadTime, horizon"
    }
    bookings {
        string bookingModel "instant | request"
        string status "requested→confirmed→...→completed"
        string scheduledDate
        string arrivalWindowLabel
        number priceTotal
        number durationMinutes
        string recurrence "one_off | weekly | biweekly | monthly"
    }
```

Key decisions:

- **`items.booking` is optional.** Absent → the item stays lead/quote-only, so
  nothing about the current flow breaks. Present → the item is bookable.
- **`places.availability` is optional** and drives arrival-window generation.
- **`createBooking` also mirrors a `lead`** (status `booked` for instant, `new`
  for request) so the merchant's existing lead inbox still sees every job — the
  migration mapping from README §5 in practice.
- Pricing/duration math lives in **one pure module** (`src/lib/booking.ts`) so UI
  and server agree and it is unit-testable.

State model for a booking (from [cleaning §6](./cleaning.md#6-state-model) /
[hvac §6](./hvac.md#6-state-model)):

```mermaid
stateDiagram-v2
    [*] --> requested: Model B submit
    [*] --> confirmed: Model A submit
    requested --> confirmed: merchant accepts
    requested --> cancelled: declined
    confirmed --> en_route
    en_route --> in_progress
    in_progress --> completed
    confirmed --> cancelled
    confirmed --> no_show
    completed --> [*]
```

---

## 5. Files touched

| File | Change |
|---|---|
| `convex/schema.ts` | `items.booking`, `places.availability`, new `bookings` table + indexes |
| `convex/marketplace.ts` | `createBooking` mutation (instant→confirmed, request→requested, mirrors a lead, recomputes price/duration server-side); place queries now return the new fields automatically |
| `src/lib/booking.ts` | **new** — types + `calculateBookingQuote`, `generateDateOptions`, formatting/summary helpers |
| `src/lib/demo-data.ts` | booking metadata on AC clean; new **Sparkle Home Cleaning** place (maintenance/deep instant, move-out request); availability configs |
| `src/components/marketplace/booking-panel.tsx` | **new** — the booking UI (tier/unit/room selectors, add-ons, live estimate, date + window, cadence, confirm) |
| `src/components/marketplace/place-page.tsx` | renders `BookingPanel` for bookable items, booking-model badges on cards, lead card kept as secondary "custom quote" |
| `src/components/marketplace/catalog-page.tsx` | falls back to demo data when the Convex client is configured but the local Convex process is unavailable |

---

## 6. Audit note — coverage, edge cases, gaps

### Coverage
- ✅ Model A instant book: AC per-unit (wall/ceiling/cassette multipliers) and
  cleaning per-room (bedrooms + bathrooms) with add-ons.
- ✅ Model B request to book: move-out clean; persists as `requested` and mirrors
  a `new` lead for the merchant to confirm.
- ✅ Live price + duration from inputs via a single pure function; identical math
  client-side and server-side, with `createBooking` storing the server-computed
  total/duration rather than trusting browser-supplied values.
- ✅ Availability → arrival windows, filtered by weekday, lead time, and horizon.
- ✅ Recurring cadence captured on the booking (`recurrence`).
- ✅ Demo-mode fallback: with no `NEXT_PUBLIC_CONVEX_URL`, the panel still prices
  and shows a local confirmation without persisting (mirrors existing lead card).
- ✅ Non-bookable items unchanged (repair, moving, plumbing, electrical → lead).
- ✅ TypeScript strict; `pnpm lint` and `pnpm build` run — see summary.

### Edge cases handled
- Empty availability / no arrival windows → falls back to default windows; date
  list can be empty and the UI says so and blocks submit.
- Unit / room counts clamped to a minimum; non-numeric input coerced safely.
- Switching tier resets inputs (units, rooms, add-ons, cadence) to avoid stale
  selections carrying across services with different pricing units.
- `createBooking` validates the item belongs to the place and is actually
  bookable before inserting.
- `createBooking` rejects recurring cadences for non-recurring items and rejects
  arrival windows that are not in the merchant's configured window list.

### Known gaps / next steps
- **No slot locking or capacity.** Two customers can pick the same window; the
  `bookings` table + `by_item` index is the foundation, but enforcement (crew
  capacity, blackout dates) is not implemented.
- **Recurring series are captured, not generated.** We store the cadence but do
  not auto-create future visits (README §7 item 3).
- **No payments/deposits** (Model C/D territory).
- **No merchant accept/decline UI** for Model B requests yet — the request is
  stored and mirrored to the lead inbox; acceptance is manual for now.
- **No before/after photo capture** at completion (reuse UploadThing later).
- **Schema push required for real mode:** run `pnpm exec convex dev --once` so
  the new tables/fields exist; until then the app runs in demo mode.
- **Availability is per-place**, not per-item; fine for this slice but AC repair
  vs clean may eventually want different schedules.
