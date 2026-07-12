// Centralized, isomorphic environment access + validation.
//
// Only `NEXT_PUBLIC_*` variables are read here: they are inlined at build time
// and therefore safe to reference from both server and client bundles. Every
// reference below is a *static* `process.env.NEXT_PUBLIC_...` literal so Next's
// build-time replacement can find and inline it — do not access these through a
// computed key.
//
// Server-only secrets (Resend, UploadThing tokens, etc.) live in
// `env.server.ts`, which is marked `server-only` so it can never be pulled into
// a client bundle. Keep that separation strict.

export const nodeEnv = process.env.NODE_ENV;
export const isProduction = nodeEnv === "production";
export const isDevelopment = nodeEnv === "development";

// Local Convex dev server. Used only as a development/demo fallback so the app
// runs with zero configuration; never substituted in production.
const DEV_CONVEX_FALLBACK_URL = "http://127.0.0.1:3210";
const DEV_SITE_URL = "http://localhost:3000";

const rawConvexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const rawSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

export function isHttpUrl(value: string | undefined | null): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

// Whether a usable public Convex deployment URL is configured. Gates whether the
// UI issues live queries/mutations vs. renders built-in demo data.
export const isConvexConfigured = isHttpUrl(rawConvexUrl);

// The Convex client URL. In production this is required and validated; in
// development we fall back to the local dev server. Callers that must not run
// against a fake backend should gate on `isConvexConfigured`, not on this value.
export const convexUrl: string = isConvexConfigured
  ? (rawConvexUrl as string)
  : DEV_CONVEX_FALLBACK_URL;

// The public origin of this site, used for `metadataBase`, sitemap, robots, and
// absolute canonical URLs. Falls back to localhost in development so metadata
// stays valid without configuration.
export const siteUrl: string = isHttpUrl(rawSiteUrl)
  ? (rawSiteUrl as string)
  : DEV_SITE_URL;

// Collects human-readable problems with the public env. Used by the runtime
// production guard and available to tests. Optional variables are only flagged
// when present-but-malformed.
export function collectPublicEnvErrors(): string[] {
  const errors: string[] = [];
  if (!isHttpUrl(rawConvexUrl)) {
    errors.push(
      "NEXT_PUBLIC_CONVEX_URL is missing or not a valid http(s) URL."
    );
  }
  if (
    process.env.NEXT_PUBLIC_CONVEX_SITE_URL !== undefined &&
    !isHttpUrl(process.env.NEXT_PUBLIC_CONVEX_SITE_URL)
  ) {
    errors.push(
      "NEXT_PUBLIC_CONVEX_SITE_URL is set but is not a valid http(s) URL."
    );
  }
  if (isProduction && !isHttpUrl(rawSiteUrl)) {
    errors.push(
      "NEXT_PUBLIC_SITE_URL is required in production and must be a valid http(s) URL."
    );
  } else if (rawSiteUrl !== undefined && !isHttpUrl(rawSiteUrl)) {
    errors.push(
      "NEXT_PUBLIC_SITE_URL is set but is not a valid http(s) URL."
    );
  }
  return errors;
}

// Fail closed in production: a missing/malformed critical public Convex config
// must stop both the production build and server from silently emitting an
// artifact with localhost/demo configuration. CI supplies explicit non-secret
// placeholder URLs. Invoked from `instrumentation.ts` `register`.
export function assertProductionPublicEnv(): void {
  if (!isProduction) return;
  const errors = collectPublicEnvErrors();
  if (errors.length > 0) {
    throw new Error(
      `Refusing to start in production — invalid public environment:\n` +
        errors.map((message) => `  - ${message}`).join("\n")
    );
  }
}
