# Implementation Audit Checklist

Run after every phase:

```bash
git status --short
pnpm lint
pnpm build
```

Manual checks:

- Catalog loads.
- Place page loads.
- Lead form works.
- Cleaning/AC booking still works.
- Admin dashboard loads.
- Lead can become quote.
- Booking can be accepted and assigned.
- Job can be completed.
- Payment creates review and retention records.
- Review route and book-again route load.


---

## Audit note — Opus 4.8 implementation loop (2026-07-05)

Continued the Full Implementation Plan (customer + merchant improvement plans).
Repo inspection showed nearly all P0/P1 items already implemented by prior loops.

Implemented this batch:

- Merchant P1 "Mobile admin collapsible sections" (`src/components/marketplace/admin-dashboard.tsx`):
  - `MobileSectionNav` — sticky, `lg:hidden` quick-nav pills jumping to
    needs-action, activity, leads, dispatch, and stages.
  - `CollapsibleStages` — the dense 6-panel stage grid (bookings, jobs,
    payments, reviews, retention, cases) collapses behind a toggle on mobile
    (default collapsed) and always renders as the full grid on `lg+`.
  - Anchor ids + `scroll-mt-16` on needs-action / activity / leads / dispatch.
  - Kept the Activity log heading and seed button visible on mobile so the
    Pixel 7 smoke assertions still hold.

Verification:

- `pnpm lint` — clean (exit 0).
- `pnpm build` — success (Next 16.2.10, all 9 routes, TypeScript passes).
- `pnpm test:e2e` — 16/16 passed (8 scenarios × desktop + mobile) with the
  local Convex backend running and `seed:seedDemoWorkflow` applied.

Notes / blocked:

- The seeded technician smoke test requires a running + seeded local Convex
  backend (`npx convex dev` + `npx convex run seed:seedDemoWorkflow`). Without a
  live backend the route degrades to a "Loading job..." shell and that single
  test fails; all other routes fall back to demo data and pass.
- Full tenant/auth scoping remains BLOCKED on an auth provider/credentials; the
  Convex layer already exposes an optional `placeId` scope on `getOpsDashboard`
  for per-merchant reads once auth is wired.
