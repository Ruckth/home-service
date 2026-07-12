import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

function isHttpUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

// `instrumentation.register` validates again when the server boots, but Next
// does not execute that hook during compilation. Validate here too so CI cannot
// produce a production artifact with demo/localhost fallbacks baked into the
// browser bundle and metadata.
if (isProduction) {
  const missing = [
    ["NEXT_PUBLIC_CONVEX_URL", process.env.NEXT_PUBLIC_CONVEX_URL],
    ["NEXT_PUBLIC_SITE_URL", process.env.NEXT_PUBLIC_SITE_URL],
  ].filter(([, value]) => !isHttpUrl(value));
  if (missing.length > 0) {
    throw new Error(
      `Invalid production environment: ${missing
        .map(([name]) => name)
        .join(", ")} must be valid http(s) URLs.`
    );
  }
}
const isHttpsDeployment = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").protocol === "https:";
  } catch {
    return false;
  }
})();

// HSTS is only meaningful over HTTPS and can lock a domain into HTTPS for a long
// time, so it is production-only and can be explicitly disabled (e.g. a bare-IP
// or internal staging host served over plain HTTP) by setting HSTS_DISABLED=1.
const hstsEnabled =
  isProduction && isHttpsDeployment && process.env.HSTS_DISABLED !== "1";

const remotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [
  {
    protocol: "https",
    hostname: "images.unsplash.com",
  },
  {
    protocol: "https",
    hostname: "uploadthing.com",
  },
  {
    protocol: "https",
    hostname: "utfs.io",
  },
  {
    protocol: "https",
    hostname: "*.ufs.sh",
  },
];

// Derives the WebSocket origins Convex needs from the configured HTTP(S) URL, so
// connect-src stays scoped to the actual deployment rather than a blanket
// wildcard. http -> ws, https -> wss.
function convexConnectSources(): string[] {
  const sources = new Set<string>();
  const httpUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  const siteUrl = process.env.NEXT_PUBLIC_CONVEX_SITE_URL;
  for (const raw of [httpUrl, siteUrl]) {
    if (!raw) continue;
    try {
      const url = new URL(raw);
      sources.add(url.origin);
      const wsProtocol = url.protocol === "https:" ? "wss:" : "ws:";
      sources.add(`${wsProtocol}//${url.host}`);
    } catch {
      // Ignore malformed values here; env validation surfaces them elsewhere.
    }
  }
  // Cloud deployments (production Convex) also connect to the hosted origins.
  sources.add("https://*.convex.cloud");
  sources.add("wss://*.convex.cloud");
  sources.add("https://*.convex.site");
  return [...sources];
}

// Content Security Policy.
//
// Tradeoffs, documented deliberately:
//   - script-src includes 'unsafe-inline': Next injects small inline bootstrap
//     scripts (and JSON payloads) into the document. A strict nonce-based policy
//     requires a middleware that rewrites every response with a per-request
//     nonce, which is incompatible with the static prerendering / Cache
//     Components used here. 'unsafe-inline' is the pragmatic tradeoff; the
//     hardening upgrade is a nonce middleware once dynamic rendering is
//     acceptable.
//   - style-src includes 'unsafe-inline': next/font and Tailwind emit inline
//     <style> and style attributes. This is low risk (styles cannot exfiltrate
//     data) and is standard for Next apps.
//   - 'unsafe-eval' is added ONLY in development, where Turbopack / React Fast
//     Refresh require it. It is never present in production.
//   - object-src 'none' and frame-ancestors 'none' block plugin and clickjack
//     vectors; base-uri 'self' blocks <base> hijacking; form-action 'self'
//     keeps form posts same-origin.
function contentSecurityPolicy(): string {
  const connectSrc = [
    "'self'",
    ...convexConnectSources(),
    "https://uploadthing.com",
    "https://*.uploadthing.com",
    "https://api.uploadthing.com",
    "https://*.ufs.sh",
    "https://utfs.io",
  ];
  if (!isProduction) {
    // Dev servers (HMR / Turbopack) use same-origin websockets.
    connectSrc.push("ws:", "wss:");
  }

  const scriptSrc = ["'self'", "'unsafe-inline'"];
  if (!isProduction) scriptSrc.push("'unsafe-eval'");

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    "script-src": scriptSrc,
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": [
      "'self'",
      "data:",
      "blob:",
      "https://images.unsplash.com",
      "https://uploadthing.com",
      "https://utfs.io",
      "https://*.ufs.sh",
    ],
    "font-src": ["'self'", "data:"],
    "connect-src": connectSrc,
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "media-src": ["'self'"],
    "frame-src": ["'none'"],
  };

  const policy = Object.entries(directives)
    .map(([key, values]) => `${key} ${values.join(" ")}`)
    .join("; ");

  return isHttpsDeployment ? `${policy}; upgrade-insecure-requests` : policy;
}

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy() },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  ...(hstsEnabled
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  poweredByHeader: false,
  images: {
    remotePatterns,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
