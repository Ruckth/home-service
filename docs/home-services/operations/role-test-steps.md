# Role Test Steps

Use this checklist to test the customer, owner, dispatcher, and technician
workflows locally.

## 1. Prerequisites

1. Start the app:

   ```bash
   pnpm dev
   ```

2. Open [http://localhost:3000](http://localhost:3000).
3. Confirm `.env.local` contains a working `NEXT_PUBLIC_CONVEX_URL` if you want
   mutations to persist. Without Convex, pages use demo/fallback data and action
   buttons that require persistence are disabled.
4. Open [the admin command center](http://localhost:3000/admin) and select
   **Seed demo workflow** (or **Re-seed demo workflow**) before testing the
   merchant and technician workflows.

## 2. Customer role

### A. Discover and request a quote

1. Open [the catalog](http://localhost:3000).
2. Search for `plumbing`, `AC`, or `moving`.
3. Open **Bangkok Home Fix**.
4. Confirm the page shows merchant trust details and **Request a quote**.
5. Select **Plumbing / leak** in the guided intake.
6. Enter contact details, describe the problem, and submit.

Expected:

- Validation prevents incomplete submissions.
- A successful submission confirms receipt and creates one lead.
- Repeated submission with the same idempotency key does not create another
  lead (covered automatically by `convex/crm.test.ts`).

### B. Request a bookable service

1. Open [Clean Air AC Service](http://localhost:3000/places/clean-air-ac-service).
2. Confirm **Book a visit** and an estimate are visible.
3. Select a service/date/window and enter customer details.
4. Submit the booking request.

Expected:

- The price estimate updates from the selected service inputs.
- The confirmation contains the local service date/window.
- Confirmation and reminder records enter the notification queue.

### C. Quote, review, and repeat-service links

1. Open [the demo quote](http://localhost:3000/quote/demo-token).
2. Confirm the quote view renders and try its accept/decline controls when a
   valid seeded token is available from the admin page.
3. Open [the review page](http://localhost:3000/review/demo-token).
4. Open [the book-again page](http://localhost:3000/book-again/demo-token).

Expected:

- Invalid/demo tokens show a safe empty state rather than an application error.
- A current quote can be accepted once; a superseded quote cannot be accepted.
- Negative satisfaction feedback is routed to recovery and suppresses the
  public review request (automated backend coverage).

## 3. Owner role

### A. Configure the merchant

1. Open [merchant setup](http://localhost:3000/merchant).
2. Walk through the merchant profile, contact, service, booking, and publish
   steps.
3. Confirm required-field errors appear before advancing.

Expected:

- The stepper is responsive and keeps entered values between steps.
- A configured service appears on the customer-facing catalog/place page.

### B. Operate the full workflow

1. Open [the admin command center](http://localhost:3000/admin).
2. Confirm **Activity log**, **Avg response**, and **Overdue** metrics render.
3. Seed the demo workflow if needed.
4. In **Leads**, qualify/classify a lead and create or copy a quote link.
5. In **Bookings/Dispatch**, accept a request and assign a technician.
6. Open the technician job, complete its checklist and photos, then complete
   the job.
7. Return to admin, issue/record payment, and inspect review, retention, and
   customer-service stages.

Expected:

- Every mutation shows saving/success/error feedback.
- Activity history records actor, old/new state, and reason.
- Completion is blocked without required evidence unless the owner supplies an
  audited override reason.
- Invoice issuance is idempotent and paid invoices cannot be voided.

### C. Owner-only authorization

Run:

```bash
pnpm test -- convex/crm.test.ts convex/fieldService.test.ts
```

Expected: owner workspace bootstrap, membership management, completion
override, finance actions, and cross-workspace denial tests pass.

## 4. Dispatcher role

The current demo uses the same `/admin` UI for owner and dispatcher operations.
Live role switching is unavailable until the identity provider is wired.

1. Open [the admin command center](http://localhost:3000/admin).
2. Qualify, assign, classify, close, and reopen leads.
3. Accept a requested booking.
4. Assign a technician and attempt an overlapping assignment.
5. Reschedule or cancel with a reason.
6. Review queued/failed notifications and the activity history.

Expected:

- Eligible technicians include an explanation; excluded technicians show skill,
  absence, or booking-conflict reasons.
- An overlapping assignment is rejected.
- Reschedule/cancel preserves old and new values and queues the correct customer
  notification.
- Dispatcher cannot perform the owner-only completion override.

Automated dispatcher and scheduling coverage:

```bash
pnpm test -- convex/crm.test.ts convex/scheduling.test.ts
```

## 5. Technician role

1. Seed the demo workflow from `/admin`.
2. Open [the demo technician job](http://localhost:3000/tech/jobs/demo).
3. Confirm **Before / after photos** and **Checklist and notes** render.
4. Progress through accepted, on-the-way, arrived, and working states.
5. Add diagnosis/customer notes, complete the checklist, and add before/after
   photos.
6. Attempt completion before all evidence exists, then complete after satisfying
   every gate.

Expected:

- The on-the-way transition queues one customer notification.
- Backward or invalid status transitions are rejected.
- Completion is rejected until the checklist, photos, and summary are present.
- A technician cannot use the owner override.
- A linked technician identity can read/update only jobs assigned to that
  technician profile.

Automated technician-boundary coverage:

```bash
pnpm test -- convex/fieldService.test.ts
```

## 6. Full automated regression

```bash
pnpm test
pnpm typecheck
pnpm lint
E2E_BASE_URL=http://localhost:3000 pnpm test:e2e
pnpm build
```

Expected baseline:

- Backend: 30 tests pass.
- Browser smoke: 18 tests pass across desktop and mobile.
- Typecheck and production build pass.
- Lint has zero errors; the repository currently has one warning inside a
  vendored Clerk template under `.agents/skills`.

## 7. Current authentication limitation

The authorized Convex APIs and role boundaries are tested with injected
identities, but the Next.js UI does not yet have an identity provider configured.
Therefore:

- Customer/public UI testing is representative.
- Owner/dispatcher/technician workflow UI testing uses the demo routes.
- Actual sign-in, invitation acceptance, workspace switching, and browser-based
  role denial must be tested after Clerk (or another chosen provider) is wired
  and the UI is migrated away from legacy unauthenticated mutations.

See [the hardening runbook](./hardening-and-launch-runbook.md) for that migration
and the production go/no-go checklist.
