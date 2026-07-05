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
