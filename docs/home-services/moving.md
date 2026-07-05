# Moving

> How moving businesses operate, and how to build booking for them.
> See [README](./README.md) for the shared booking models (A–D) and schema plan.

The demo merchant *Move Mate Local* ("Small room move", "Quote after photos") is
this module. Moving is the **most complex booking model (Model D)**: the price
can't be known without an inventory, a date must be *held* (crews and trucks are
committed), and money changes hands up front via a deposit. It's the hardest
module and should be built last.

---

## 1. How the business really operates

Moving is **survey → estimate → deposit → move day**. The defining feature is that
the merchant must build an **inventory** (what's being moved, access at both ends)
before committing to a price, and then reserve capacity for a specific date.

| Job type | Booking model | Price up front? | Survey needed? | Demand |
|---|---|---|---|---|
| Small / same-day pickup | A/B — ballpark then confirm | Rough (by size) | No (photos enough) | On demand |
| Local home move | D — survey → estimate → deposit | No | Yes (video or in-home) | Planned |
| Large / long-distance | D — full survey → binding estimate | No | Yes (detailed) | Planned, high value |

Realities:

- **Survey builds the quote.** A [removals survey](https://goodmove.org.uk/free-removals-survey/)
  (in-person or video) calculates volume, checks access, and flags special items so
  the quote is based on facts, not guesses. A
  [virtual video survey](https://networkmoving.com/blog/what-to-expect-from-a-virtual-moving-survey)
  is a 20–45 min walk-through that yields the same estimate as an in-home visit.
- **Binding vs non-binding estimate.** A binding written estimate locks the price;
  a non-binding one can rise on move day if weight/services change
  ([binding vs non-binding](https://www.goborntomove.com/blogs/how-to-hire-a-moving-company-guide)).
  The platform should make which one applies explicit.
- **Deposit holds the date.** Most reputable movers take an upfront payment to
  secure the booking because they're committing a crew and truck to that day
  ([deposit rationale](https://climbtheladder.com/do-moving-companies-require-a-deposit-what-to-know/)).
- **Instant ballpark, then commit.** Modern flows give a
  [ballpark price range immediately](https://www.elromco.com/blog/why-your-moving-company-should-offer-online-booking),
  let the customer confirm + pay a deposit, and refine via survey later — so the
  customer commits early even before the exact price is final.
- **E-sign + calendar.** The customer reviews the quote, signs electronically, pays
  the deposit, and [lands on the mover's calendar](https://www.elromco.com/features/online-booking).

---

## 2. Booking model — Model D (survey → estimate → deposit → move day)

```mermaid
flowchart LR
    A[Request a move: from/to, date, size] --> B[Instant ballpark range]
    B --> C[Schedule survey: video or in-home]
    C --> D[Survey builds inventory + access notes]
    D --> E[Formal estimate: binding or non-binding]
    E --> F{Customer approves?}
    F -- Yes --> G[E-sign + pay deposit]
    F -- No --> H[Close / declined]
    G --> I[Date held on calendar]
    I --> J[Pre-move confirmation]
    J --> K[Move day: load / transport / unload]
    K --> L[Final balance + review]
```

### Small / same-day (lightweight)
For small pickups, skip the formal survey: photos + item list → ballpark → confirm
+ (optional) small deposit → do the job. This is the closest moving gets to
Model B.

---

## 3. Customer steps (detailed)

1. **Request a move** — origin + destination addresses, preferred date, home size
   (studio / 1BR / house), lift/stairs/parking at both ends.
2. **See an instant ballpark range.**
3. **Book a survey** — upload a video walk-through or schedule an in-home/virtual
   survey; point out special items (piano, safe, fragile, bulky).
4. **Receive the formal estimate** — clearly marked binding or non-binding, with
   line items (labour, truck, packing, materials, stairs/long-carry fees).
5. **Approve + e-sign + pay deposit** to hold the date.
6. **Get a pre-move confirmation** (crew size, arrival window, what to prep).
7. **Move day** — walk the crew through, confirm inventory, watch load/unload.
8. **Pay the balance** (and any agreed on-day adjustments for non-binding).
9. **Review.**

---

## 4. Merchant steps (detailed)

### Setup
- Publish the place; define move types + a **ballpark rule** by home size/distance.
- Configure **survey options** (video upload, live video, in-home) and
  **deposit policy** (amount or %).
- Set **capacity/availability** — crews and trucks per day (this is the real
  constraint being booked).

### Handling a job
1. **Receive the request**; return an instant ballpark.
2. **Schedule + run the survey**; build the inventory + access notes.
3. **Produce the estimate** (choose binding vs non-binding); send for approval.
4. On approval, **collect deposit + e-signature** and **hold the date/crew**.
5. **Send pre-move confirmation** and prep instructions.
6. **Execute the move**; log any on-day scope changes (non-binding).
7. **Collect the balance**, close the job, request a review.

---

## 5. End-to-end sequence

```mermaid
sequenceDiagram
    actor C as Customer
    participant App
    actor M as Mover
    C->>App: From/to + date + home size
    App->>C: Instant ballpark range
    C->>App: Upload walk-through video (survey)
    M->>App: Build inventory + access notes
    M->>App: Formal estimate (binding) + deposit terms
    App->>C: Estimate + e-sign + deposit request
    C->>App: Approve + sign + pay deposit
    App->>M: Date + crew held on calendar
    M->>C: Pre-move confirmation + prep list
    M->>C: Move day: load / transport / unload
    M->>App: Complete + final balance
    C->>App: Pay balance + review
```

---

## 6. State model

```
lead(new)
  → survey(scheduled → completed)              // video or in-home; builds inventory
  → estimate(sent) → estimate(approved|declined|expired)
  → booking(deposit_paid → date_held → confirmed
            → in_progress → completed)
            ↘ cancelled (deposit rules apply)
  → payment(balance_due → paid)
  → review
```

This is the fullest use of the [README schema plan](./README.md#5-suggested-data-model-evolution):
it needs `quotes`/estimates **with signatures and deposits**, a `bookings` row that
represents a held date + committed crew, and payment split into deposit + balance.
Today's single `leads.status` can't express this without the split.

---

## 7. What to build for this module

**`items` fields:**
- `bookingModel: "survey"`, `ballparkRule` (by size/distance), `depositPolicy`
  (amount or %), `estimateType: "binding" | "non_binding"`, `surveyMethods[]`
  (`video_upload`, `live_video`, `in_home`).

**New capabilities (largest scope of any module):**
1. **Inventory / survey capture** — item list + room-by-room + access notes, video
   upload (reuse R2), optional live video.
2. **Estimate object** with line items, binding flag, expiry, and **e-signature**.
3. **Deposit + balance payments** (two-stage payment).
4. **Capacity-based availability** — book crews/trucks, not just time slots.
5. **Pre-move confirmation + on-day adjustment log** (for non-binding estimates).

> Build this **last**. It requires everything the other modules need (scheduling,
> quotes, payments) plus inventory, e-sign, deposits, and capacity planning.

---

## 8. Edge cases & rules

- **Binding vs non-binding clarity:** always show the customer which applies and
  what can change the final price. This is the #1 source of moving disputes.
- **Deposit + cancellation policy:** define refundable window and no-show/late-
  cancel handling; the crew's committed day is the cost.
- **Access surprises:** broken lift, no parking, long carry, extra flight of
  stairs — capture at survey and allow on-day surcharges (non-binding) with a logged
  approval.
- **Special items:** piano, safe, aquarium, fragile art need explicit handling and
  pricing.
- **Date changes:** rescheduling reassigns crew/truck capacity; enforce a cutoff.
- **Two-ended logistics:** both origin and destination access must be captured;
  destination readiness (keys, elevator booking) affects the day.
- **Insurance / liability:** surface coverage terms; high-value items may need
  declared value.
