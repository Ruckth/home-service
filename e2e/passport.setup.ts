import { expect, test as setup } from "@playwright/test";

setup("customer Passport deterministic fixture", async ({ page }) => {
  setup.skip(
    !process.env.NEXT_PUBLIC_CONVEX_URL,
    "requires a Convex deployment (NEXT_PUBLIC_CONVEX_URL not configured)"
  );
  await page.goto("/admin");
  await page
    .getByRole("button", { name: /seed demo workflow|re-seed demo workflow/i })
    .click();
  await expect(page.getByText(/^Seeded\./i)).toBeVisible();
  await expect(
    page.getByRole("link", { name: /customer passport/i })
  ).toBeVisible();
});
