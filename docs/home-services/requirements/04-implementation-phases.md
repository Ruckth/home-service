# Implementation Phases

## Phase 0: Requirement Spec

Create this requirement pack and audit it for contradictions.

## Phase 1: Data Foundation

Add shared Convex tables and backward-compatible fields. Keep existing
`createLead` and `createBooking` working.

## Phase 2: Merchant MVP

Add lead inbox, sales actions, quote creation, booking request acceptance,
dispatch assignment, and reminder records.

## Phase 3: Customer Conversion MVP

Add attribution capture, Thailand CTA bar, service showcase improvements,
booking confirmation, reschedule token, and LINE-ready message templates.

## Phase 4: Technician Working Flow

Add technician job page, status transitions, before/after photos, checklist, and
completion.

## Phase 5: Payment, Review, Retention

Add PromptPay/cash payment records, receipt record, review request, low-rating
service case, retention reminder, and book-again link.

## Phase 6: Dashboard + KPI

Add funnel and KPI views for source, campaign, revenue, conversion, response
time, review rate, and repeat rate.

## Phase Gates

Every phase must run `git status --short`, `pnpm lint`, and `pnpm build`.
