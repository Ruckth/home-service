// Shared fail-closed gate for the legacy operations and seed APIs. This flag
// lives in the Convex deployment environment (not the Next.js host env).
export function requireUnauthenticatedOpsEnabled() {
  if (process.env.ALLOW_UNAUTHENTICATED_OPS !== "1") {
    throw new Error(
      "Unauthenticated operations are disabled. Use the authorized workspace APIs."
    );
  }
}
