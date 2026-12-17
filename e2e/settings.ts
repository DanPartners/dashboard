import { expect, type Page } from "@playwright/test";

type Section = "shop" | "domain" | "ordering" | "flow" | "tables" | "bookings" | "activity" | "integrations" | "ai" | "account";

/**
 * Opens one section of Settings the way the owner does: Settings in the menu,
 * then the section (and, under Integrations, Stripe). Pages visited before
 * stay in the page, hidden, so only what is visible counts.
 */
export async function openSettings(page: Page, section: Section, integration?: "stripe") {
  await page.getByRole("link", { name: /^Settings/ }).first().click();
  await expect(page.getByTestId("settings-index").filter({ visible: true })).toBeVisible();
  await page.locator(`[data-testid="settings-section"][data-section="${section}"]`).filter({ visible: true }).click();
  await expect(page.locator(`[data-testid="settings-page"][data-section="${section}"]`).filter({ visible: true })).toBeVisible();
  if (integration) {
    await page.locator(`[data-testid="integration"][data-integration="${integration}"]`).filter({ visible: true }).click();
    await expect(page).toHaveURL(new RegExp(`/shop/settings/integrations/${integration}$`));
  }
}
