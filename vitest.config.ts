import { defineConfig } from "vitest/config";

// convex-test runs functions in an edge-runtime sandbox that mirrors the Convex
// runtime. Only the Convex backend tests run here; Playwright drives the e2e UI.
export default defineConfig({
  test: {
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts", "src/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
  },
});
