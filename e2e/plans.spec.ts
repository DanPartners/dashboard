import { expect, test, type Page } from "@playwright/test";
import { cloudCommand, cloudShopOn, cloudShopSkip, makeCloudShop, signInOwner } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * Dan's plans (RK, 2 Dec 2026, DAN-109). Every Pro feature shows where it
 * will live: locked on Dan Basic, "Coming soon" either way, since none is
 * built yet. Dan moves a shop to Dan Pro, and the locks go.
 */

const card = (page: Page, feature: string) => page.locator(`[data-testid="pro-feature"][data-feature="${feature}"]`).filter({ visible: true });

/** Each Pro feature on its page, in the state given. */
async function everyFeature(page: Page, state: "locked" | "soon") {
  const menu = page.getByRole("navigation", { name: "Dan" }).first();
  // The menu: Bookings and Loyalty, with a lock only while the plan does not include them.
  for (const name of ["Bookings", "Loyalty"]) {
    const item = menu.getByRole("link", { name: new RegExp(`^${name}`) });
    await expect(item).toBeVisible();
    await expect(item.locator("[data-locked]")).toHaveCount(state === "locked" ? 1 : 0);
  }
  await menu.getByRole("link", { name: /^Bookings/ }).click();
  await expect(card(page, "BOOKINGS")).toHaveAttribute("data-state", state);
  await menu.getByRole("link", { name: /^Loyalty/ }).click();
  await expect(card(page, "LOYALTY")).toHaveAttribute("data-state", state);
  await menu.getByRole("link", { name: /^Sales/ }).click();
  await expect(card(page, "SALES_ANALYTICS")).toHaveAttribute("data-state", state);
  await expect(card(page, "REPORTS")).toHaveAttribute("data-state", state);
  await menu.getByRole("link", { name: /^Menu/ }).click();
  await expect(card(page, "PROMO_CODES")).toHaveAttribute("data-state", state);
  await openSettings(page, "shop");
  await expect(card(page, "ORDERING_PAGE_CONTENT")).toHaveAttribute("data-state", state);
  await openSettings(page, "ordering");
  await expect(card(page, "SCHEDULED_ORDERS")).toHaveAttribute("data-state", state);
  await openSettings(page, "subscription");
  await expect(card(page, "FEE_DISCOUNT")).toHaveAttribute("data-state", state);
  // Every one says Coming soon, whatever the plan.
  await expect(card(page, "FEE_DISCOUNT").getByTestId("pro-coming-soon")).toHaveText("Coming soon");
}

test("in the demo, on Dan Basic, every Pro feature is locked where it will live, and says Coming soon", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders?demo=1");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await everyFeature(page, "locked");
  await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Basic");
  // A tap says why it is locked.
  await card(page, "FEE_DISCOUNT").getByRole("button").click();
  await expect(card(page, "FEE_DISCOUNT").getByTestId("pro-note")).toHaveText("Part of Dan Pro. Coming soon.");
});

test("Dan moves a shop to Dan Pro: its features unlock, still Coming soon, and back to Basic locks them again", async ({ page, request }) => {
  test.skip(!cloudShopOn, cloudShopSkip);
  test.setTimeout(240_000);
  const shop = await makeCloudShop(request, "plans", { acceptDeal: false });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  await openSettings(page, "subscription");
  await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Basic");

  // Dan's command: a running cloud applies it within a minute.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Pro", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await everyFeature(page, "soon");
  await card(page, "FEE_DISCOUNT").getByRole("button").click();
  await expect(card(page, "FEE_DISCOUNT").getByTestId("pro-note")).toHaveText("Included in your plan. Coming soon.");

  cloudCommand(["shop", "plan", shop.address, "basic"]);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Basic", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
});
