import { assertProductionPublicEnv } from "@/lib/env";

// Next.js instrumentation. `register` runs once when a server instance boots
// (dev and production), before it serves requests — the right place to fail
// closed on invalid production config. No paid vendor, no external calls.
export function register(): void {
  // Fail closed in production if critical public env is missing/malformed.
  // No-op in development; production builds and servers both validate.
  assertProductionPublicEnv();
}

type RequestErrorContext = {
  routerKind: string;
  routePath: string;
  routeType: string;
  renderSource?: string;
  revalidateReason?: string;
};

type RequestErrorRequest = {
  method?: string;
  path?: string;
};

// Lightweight, dependency-free error instrumentation. Next calls this for
// errors thrown while rendering/handling requests (server + edge). We log a
// compact, structured line with NO request bodies, query strings, headers, or
// user identifiers — only the route shape and error identity — so operators get
// signal without capturing PII. The existing error.tsx / global-error.tsx UI is
// unaffected; this is purely the server-side log side-channel.
export function onRequestError(
  error: unknown,
  request: RequestErrorRequest,
  context: RequestErrorContext
): void {
  const digest =
    error && typeof error === "object" && "digest" in error
      ? String((error as { digest?: unknown }).digest ?? "")
      : "";

  console.error(
    JSON.stringify({
      level: "error",
      event: "request_error",
      // `context.routePath` is the parameterized route (e.g. /places/[slug]),
      // not the concrete URL, so no dynamic values (slugs, tokens) are logged.
      route: context.routePath,
      routeType: context.routeType,
      renderSource: context.renderSource,
      method: request.method,
      name: error instanceof Error ? error.name : "UnknownError",
      digest: digest || undefined,
    })
  );
}
