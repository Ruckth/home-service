# Home Service Agent Guide

## Required Technology

- Use **pnpm** exclusively for package installation, scripts, and one-off commands. Do not use `npm`, `npx`, `yarn`, or `bun`.
- Use **shadcn/ui** for reusable interface components. Add or update components through the shadcn workflow and keep component source in the repository.
- Use **Tailwind CSS v4** for styling. Prefer Tailwind utility classes and the existing theme variables in `src/app/globals.css`.

## Development Servers

Whenever development servers are needed, start both services in separate terminals:

```bash
pnpm dev
pnpm convex
```

For the local demo operations consoles, enable the matching Convex-side guard
once for the local deployment:

```bash
pnpm exec convex env set ALLOW_UNAUTHENTICATED_OPS 1
```

- `pnpm dev` starts the Next.js frontend.
- `pnpm convex` starts the Convex backend and syncs its development functions/schema.
- Keep both running while developing or verifying any change, even for frontend-focused work.

## Verification

Use pnpm for all checks. Before handing off a meaningful change, run the relevant commands from:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```
