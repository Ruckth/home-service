// Server-only environment access. This module reads secrets consumed by the
// Next.js server and must never be imported into a client bundle.
//
import "server-only";

// `server-only` makes an accidental import from a Client Component fail at
// build time. The runtime check below is defense in depth for non-Next tooling.
//
// Note: the Convex backend (Resend/notifications) reads its own secrets from the
// Convex deployment environment at runtime — those are NOT configured here.
// UploadThing's Next route handler reads `UPLOADTHING_TOKEN` itself; this module
// only exposes presence flags, never secret values.

if (typeof window !== "undefined") {
  throw new Error(
    "env.server.ts was imported in the browser. Server secrets must stay server-only."
  );
}

// Whether the UploadThing token is present for the Next route handler. Never
// exposes the token value itself.
export const isUploadThingConfigured = Boolean(process.env.UPLOADTHING_TOKEN);
