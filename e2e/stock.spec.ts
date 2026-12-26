import { expect, test, type Page } from "@playwright/test";
import { checkoutToPay, cloudCommand, cloudShopOn, cloudShopSkip, makeCloudShop, nothingHeld, orderingSite, signInOwner } from "./cloud-shop";

/**
 * Stock counts (RK, 7 Dec 2026, DAN-138), end to end on a shop of its own in
 * a local Dan cloud (e2e/cloud-shop.ts). On Dan Basic the field is locked. On
 * Dan Pro the owner says 5 are left; a customer orders all 5 on the ordering
 * site, and the item is sold out on the site, in the menu and in New order. A
 * customer who had it in their order is refused. A new count puts it back on sale.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const nav = (page: Page, name: RegExp) => page.getByRole("link", { name }).first().click();
const rice = (page: Page) => page.getByRole("button", { name: /Egg fried rice/ }).first();

/** The egg fried rice (81) in the menu, its editor open. */
async function openRice(page: Page) {
  await nav(page, /^Menu/);
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Rice/ }).click();
  await rice(page).click();
  await expect(page.getByTestId("dish-form")).toBeVisible();
}

/** A customer's order on the ordering site, to pay at the shop: `qty` egg fried rice added from the menu. */
async function riceInOrder(customer: Page, shopUrl: string, qty: number) {
  await customer.goto(shopUrl);
  const add = customer.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true });
  for (let n = 0; n < qty; n++) await add.click();
  await customer.goto(`${shopUrl}/checkout`);
}

test("on Pro the owner says how many are left; the last one sells the item out everywhere, and a new count puts it back", async ({ page, browser, request }) => {
  test.setTimeout(240_000);
  const shop = await makeCloudShop(request, "stock");
  const site = orderingSite(shop);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);

  // On Dan Basic the field is there, locked, and says why.
  await openRice(page);
  await expect(page.getByTestId("dish-remaining")).toHaveAttribute("data-state", "locked");
  await expect(page.getByTestId("dish-remaining")).toContainText("Part of Dan Pro. Email hello@dan.partners to move your shop to Pro.");
  await expect(page.locator('input[name="dish-remaining"]')).toBeDisabled();
  await page.getByTestId("dish-form").getByRole("button", { name: "Cancel" }).click();

  // Dan moves the shop to Pro: a running cloud applies it within a minute.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => {
    await page.reload();
    await openRice(page);
    await expect(page.getByTestId("dish-remaining")).toHaveAttribute("data-state", "open", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });

  // Not a whole number from 0 to 9999: not saved.
  const remaining = page.locator('input[name="dish-remaining"]');
  await remaining.fill("2.5");
  await page.getByTestId("dish-form").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("dish-error")).toHaveText("How many are left is a whole number from 0 to 9999, or empty.");
  // 5 left.
  await remaining.fill("5");
  await page.getByTestId("dish-form").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("menu-notice")).toHaveText("Saved.");
  await expect(rice(page).getByTestId("dish-left")).toHaveText("5 left");

  await nothingHeld(page);
  // New order says so, and offers no more than that.
  await page.goto("/shop/orders/new");
  await page.getByRole("button", { name: /^Rice/ }).filter({ visible: true }).first().click();
  const tile = page.getByRole("button", { name: /Egg fried rice/ }).filter({ visible: true }).first();
  await expect(tile).toContainText("5 left");

  // A customer has one in their order, not sent yet.
  const late = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await riceInOrder(late, site, 1);
  // Customers never see the count.
  await expect(late.getByText("5 left")).toHaveCount(0);

  // Another orders all 5 and sends it.
  const first = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await riceInOrder(first, site, 5);
  await checkoutToPay(first, "Ada", "at_shop");
  await first.getByTestId("send-order").click();
  await expect(first.getByTestId("order-status")).toBeVisible({ timeout: 20_000 });

  // Sold out in New order at once (the menu is live), and in the owner's menu, with no count shown.
  await expect(tile).toContainText("Sold out", { timeout: 15_000 });
  await expect(tile).toBeDisabled();
  await page.getByRole("link", { name: "Back to orders" }).click();
  await nav(page, /^Menu/);
  await page.getByRole("button", { name: /^Rice/ }).click();
  await expect(rice(page)).toContainText("Sold out", { timeout: 15_000 });
  await expect(rice(page).getByTestId("dish-left")).toHaveCount(0);

  // The customer who was too late goes on with their order: the page reads the menu again, takes the rice off and says why (DAN-277).
  await late.getByTestId("checkout-next").click();
  await expect(late.getByTestId("taken-off")).toHaveText("Just sold out, so taken off your order: 81 Egg fried rice.", { timeout: 15_000 });

  // A new visit to the ordering site shows it sold out, with nothing to add.
  const next = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await next.goto(site);
  await expect(next.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true })).toHaveCount(0);
  await expect(next.getByText("Sold out").first()).toBeVisible();

  // A new count puts it back on sale.
  await rice(page).click();
  await expect(page.locator('input[name="dish-remaining"]')).toHaveValue("0");
  await page.locator('input[name="dish-remaining"]').fill("3");
  await page.getByTestId("dish-form").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("menu-notice")).toHaveText("Saved.");
  await expect(rice(page).getByTestId("dish-left")).toHaveText("3 left");
  await next.reload();
  await expect(next.getByRole("button", { name: "Add: 81 Egg fried rice", exact: true })).toBeVisible();

  await nothingHeld(page);
  // Settings, Activity says what was done.
  await page.goto("/shop/settings/activity");
  await expect(page.getByTestId("activity-entry").filter({ visible: true }).filter({ hasText: "Set how many are left" }).first()).toContainText("81 Egg fried rice: 3");
});
