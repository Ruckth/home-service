import { defineConfig, devices } from "@playwright/test";

// Smoke coverage for the customer and merchant routes called out in the review
// reports. Use a project-specific default port so local tests do not accidentally
// reuse another app that happens to be running on port 3000.
const baseURL = process.env.E2E_BASE_URL || "http://localhost:3021";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "line",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    { name: "setup", testMatch: /.*\.setup\.ts/ },
    {
      name: "desktop",
      testIgnore: /.*\.setup\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile",
      testIgnore: /.*\.setup\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Pixel 7"] },
    },
  ],
  webServer: {
    command: "pnpm exec next dev --turbopack -p 3021",
    url: baseURL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
