import { test, expect, type Page } from "@playwright/test";

// Route-level smoke tests for the customer and merchant flows in the review
// reports. Each test asserts meaningful content renders, no uncaught page
// error is thrown, and the Next.js error overlay is absent.

async function expectNoErrorOverlay(page: Page) {
  // The <nextjs-portal> host is always present in dev (it also hosts the dev
  // indicator), so assert on the actual error-overlay content instead.
  await expect(
    page.getByText(/unhandled runtime error|failed to compile|build error/i)
  ).toHaveCount(0);
}

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test.describe("customer routes", () => {
  test("catalog renders search and services", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/");
    await expect(
      page.getByPlaceholder(/what do you need help with/i)
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /bring a great local service home/i })
    ).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  test("quote-first place opens guided contact intake", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/places/bangkok-home-fix");
    await expect(
      page.getByRole("heading", { level: 1, name: /bangkok home fix/i })
    ).toBeVisible();
    await page.getByRole("button", { name: /^chat with us$/i }).click();
    await expect(
      page.getByRole("heading", { name: /how can we help/i })
    ).toBeVisible();
    await expect(page.getByLabel(/what do you need/i)).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  test("bookable place shows booking panel and dates", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/places/clean-air-ac-service");
    await expect(
      page.getByRole("heading", { name: /book a visit/i })
    ).toBeVisible();
    await expect(page.getByText(/estimate/i).first()).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  test("review token page renders", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/review/demo-token");
    await expect(page.locator("main")).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  test("book-again token page renders", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/book-again/demo-token");
    await expect(page.locator("main")).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  test("quote token page renders", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/quote/demo-token");
    await expect(page.locator("main")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /your quote/i })
    ).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });
});

test.describe("merchant routes", () => {
  test("merchant setup shows the stepper", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/merchant");
    await expect(
      page.getByRole("heading", { name: /set up your place in clear steps/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /merchant profile/i })
    ).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  test("admin command center renders with activity log", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: /close the work, collect the money/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /activity log/i })
    ).toBeVisible();
    // Funnel-integrity KPIs: average response time and overdue leads.
    await expect(page.getByText(/avg response/i).first()).toBeVisible();
    await expect(page.getByText(/overdue/i).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: /seed demo workflow|re-seed demo workflow/i })
    ).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  test("seeded technician job packet renders", async ({ page }) => {
    test.skip(
      !process.env.NEXT_PUBLIC_CONVEX_URL,
      "requires a seeded Convex deployment (NEXT_PUBLIC_CONVEX_URL not configured)"
    );
    const errors = trackPageErrors(page);
    await page.goto("/tech/jobs/demo");
    // Seeded job packet includes the before/after photo capture section.
    await expect(
      page.getByRole("heading", { name: /before \/ after photos/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /checklist and notes/i })
    ).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  test("seeded customer Passport paginates assets and timeline", async ({
    page,
  }) => {
    test.skip(
      !process.env.NEXT_PUBLIC_CONVEX_URL,
      "requires a seeded Convex deployment (NEXT_PUBLIC_CONVEX_URL not configured)"
    );
    const errors = trackPageErrors(page);
    await page.goto("/admin");
    const passportLink = page.getByRole("link", {
      name: /customer passport/i,
    });
    await expect(passportLink).toBeVisible();
    await passportLink.click();

    await expect(
      page.getByRole("heading", { level: 1, name: /krit \(demo\)|ploy \(demo\)/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /confirmed properties/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /service assets/i })
    ).toBeVisible();
    await page.getByRole("button", { name: /load more assets/i }).click();
    await expect(
      page
        .getByRole("heading", { level: 3, name: /kitchen sink|master bedroom ac/i })
        .first()
    ).toBeVisible();

    await page.getByRole("tab", { name: /timeline/i }).click();
    await expect(
      page.getByRole("heading", { name: /customer timeline/i })
    ).toBeVisible();
    await page.getByRole("button", { name: /load more timeline/i }).click();
    await expect(page.getByText(/passport\.service_evidence\.seeded/i).first()).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  test("seeded Care due queue and pilot report render on the dashboard", async ({
    page,
  }) => {
    test.skip(
      !process.env.NEXT_PUBLIC_CONVEX_URL,
      "requires a seeded Convex deployment (NEXT_PUBLIC_CONVEX_URL not configured)"
    );
    const errors = trackPageErrors(page);
    await page.goto("/admin");
    // Phase 3: the seeded overdue AC care plan appears in the Care due queue.
    await expect(page.getByText(/^care due$/i).first()).toBeVisible();
    await expect(
      page.getByText(/ac deep clean — master bedroom ac/i).first()
    ).toBeVisible();
    // Phase 5: the pilot report card with its reconciliation badge.
    await expect(
      page.getByRole("heading", { name: /passport pilot report/i })
    ).toBeVisible();
    await expect(page.getByText(/metrics reconcile/i)).toBeVisible();
    await expectNoErrorOverlay(page);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });
});
