# Cache ownership

## Convex-owned data

Convex owns caching, consistency, and reactive invalidation for marketplace,
booking, lead, quote, job, payment, and admin data. Public catalog and place
routes may call `preloadQuery` once on the server to improve the first render,
then hydrate with `usePreloadedQuery` so the same subscription remains live.
These reads stay `no-store` from Next.js's perspective.

Do not wrap Convex reads in `use cache`, `unstable_cache`, `force-cache`, or a
second tag cache. In particular, never place customer, workspace, or operational
data in a shared Next.js cache.

## Next.js-owned content

Next.js Cache Components may prerender static route shells and Suspense
fallbacks. A future `use cache` scope is appropriate only for stable,
non-personal content that has an explicit freshness requirement and a complete
invalidation path. Content publishing must invalidate its cache before such a
scope is introduced.

## Review checklist

- One Convex preload per route when a consistent snapshot matters.
- `usePreloadedQuery` replaces, rather than duplicates, the client `useQuery`.
- Dynamic or authenticated data remains outside shared cache scopes.
- Production builds identify public routes as partial prerenders, with live
  Convex work streamed behind Suspense.
