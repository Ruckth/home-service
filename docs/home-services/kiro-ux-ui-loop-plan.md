# Kiro UX/UI Completion Loop

## Goal

Use Kiro CLI in small implementation loops until the home-service SaaS UX/UI
covers the product goal:

```text
Lead -> Quote/Booking -> Assign -> Reminder -> Complete -> Payment -> Review -> Repeat
```

Each loop must ship one feature slice, run checks, and leave Codex enough room to
review the diff before starting the next slice.

## Operating Rules

- Start every loop with `git status --short`.
- Give Kiro exactly one feature slice at a time.
- Tell Kiro: keep changes scoped, run relevant checks, do not commit, do not push.
- After Kiro finishes, Codex reviews `git diff`, runs checks, and fixes or sends
  Kiro back with a tighter follow-up prompt.
- Continue only when the current slice passes review.
- Stop when every acceptance checklist item below is complete or when an external
  dependency blocks progress.

## Kiro Command Template

```bash
'/Applications/Kiro CLI.app/Contents/MacOS/kiro-cli-chat' chat \
  --model claude-opus-4.8 \
  --effort high \
  --trust-all-tools \
  --no-interactive \
  "Task: <one feature slice>. Keep changes scoped. Preserve existing behavior. Run relevant checks. Do not commit or push."
```

## Feature Loop Checklist

### 1. Quote Acceptance Flow

Goal: close the quote dead-end so quote-first jobs can become bookings.

- Add tokenized customer quote view.
- Let customer accept or decline quote.
- Accepted quote creates or links a booking with `quoteId`.
- Admin dashboard clearly reflects quote status and next action.
- Acceptance criteria:
  - Customer can open a quote link and see line items, total, expiry, and merchant context.
  - Accepting a quote moves it into the booking path without losing lead/contact/attribution.
  - Declining a quote updates status and keeps the lead visible to admin.
  - `pnpm lint` and `pnpm build` pass.

### 2. Notification Queue And Reminder Scheduler

Goal: make confirmations, reminders, review requests, and retention messages real
and testable even before LINE credentials exist.

- Add a durable notification/message queue table or equivalent Convex records.
- Queue booking confirmation, T-24h reminder, final reminder, en-route notice,
  review request, and book-again reminder.
- Add Convex cron/scheduled job logic for due reminders and quote follow-ups.
- Keep transport no-op or simulated until real LINE credentials exist.
- Acceptance criteria:
  - Creating a booking queues confirmation and reminder records.
  - Due reminders can be processed without manual UI action.
  - Queue records expose status for sent/skipped/failed simulation.
  - Existing booking and dashboard flows continue to work.
  - `pnpm lint` and `pnpm build` pass.

### 3. Admin Funnel Integrity

Goal: make the operator dashboard show the money leaks and support faster action.

- Add lead response-time tracking from first merchant action.
- Add lead price-path classification and lost status action.
- Add payment modal with PromptPay/cash/transfer, amount, tax invoice flag, and
  PromptPay QR display.
- Acceptance criteria:
  - Dashboard shows average response time and overdue leads.
  - Admin can classify leads as fixed price, estimate range, site assessment, or emergency.
  - Admin can mark a lead lost.
  - Payment can be collected with selected method and visible PromptPay QR when relevant.
  - `pnpm lint` and `pnpm build` pass.

### 4. Book-Again Conversion Loop

Goal: make retention measurable and one-tap for repeat customers.

- Pass book-again token into booking creation.
- Mark the originating reminder as converted with `convertedBookingId`.
- Prefill the booking flow from the reminder and prior booking context.
- Acceptance criteria:
  - Opening a book-again link lands on the correct service.
  - Completing the booking updates the reminder to converted.
  - Dashboard repeat metrics use converted reminders/new repeat bookings.
  - `pnpm lint` and `pnpm build` pass.

### 5. Customer Booking UX Completion

Goal: remove mismatches between supported pricing logic and visible form controls.

- Add `per_sqft` area input and `per_hour` hours input to the booking panel.
- Add a reschedule route for existing `rescheduleToken`.
- Decode LINE ref attribution server-side where possible.
- Acceptance criteria:
  - Per-square-foot and per-hour services price correctly in UI.
  - Customer can open a reschedule link and request a new slot.
  - Reschedule keeps history or clearly marks the booking as requested again.
  - Attribution survives CTA-to-lead/booking paths.
  - `pnpm lint` and `pnpm build` pass.

### 6. Merchant Manage UX

Goal: let merchants correct and improve their own listing after publishing.

- Add edit/manage mode for existing places and services.
- Add second-service creation.
- Add Google review URL.
- Add availability editor for working days and arrival windows.
- Acceptance criteria:
  - Merchant can update place content, service price, booking settings, and availability.
  - Merchant can add a second active service.
  - Google review URL appears in the happy-review path.
  - `pnpm lint` and `pnpm build` pass.

### 7. Technician Mobile UX

Goal: make on-site work realistic from a phone.

- Replace before/after URL paste with UploadThing photo capture.
- Add ETA capture on `on_the_way`.
- Queue en-route notification.
- Add per-item checklist state if scope remains manageable.
- Acceptance criteria:
  - Technician can upload before/after photos from mobile.
  - Completion still requires required proof.
  - Moving to `on_the_way` records ETA and queues customer notice.
  - `pnpm lint` and `pnpm build` pass.

### 8. Catalog Discovery Polish

Goal: help customers find the right merchant faster.

- Add area and category filter chips.
- Add problem-keyword matching.
- Sort instant/request-bookable services above quote-only when relevant.
- Acceptance criteria:
  - Search for common problem terms finds the expected service category.
  - Area/category filters work with demo and Convex data.
  - Bookable services get clearer priority without hiding quote-first services.
  - `pnpm lint` and `pnpm build` pass.

## Review Checklist For Every Loop

- `git status --short` before and after Kiro.
- `git diff --stat` is scoped to the feature.
- No unrelated files or generated churn.
- No destructive commands, commits, pushes, or migrations unless explicitly needed.
- User-facing text is clear and fits mobile.
- The slice preserves the MVP loop and does not strand a status transition.
- `pnpm lint` passes.
- `pnpm build` passes.
- If a UI route changed, run the dev server and verify the relevant screen.

## Stop Criteria

The UX/UI is covered for the goal when:

- A customer can discover, trust, request/book, reschedule, review, and book again.
- A merchant/admin can qualify, quote, accept/request, dispatch, collect payment,
  recover low reviews, and see KPIs.
- A technician can execute and complete a job with proof.
- Automated queue records exist for the required customer messages.
- Repeat bookings and quote conversions are measurable.
- All checks pass and the worktree contains only intentional changes.
