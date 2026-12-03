import { expect, test } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, counterOrder, makeCloudShop, openAsOwner } from "./cloud-shop";

/** The board's two column presets (DAN-90), on a shop of the spec's own in a local Dan cloud (e2e/cloud-shop.ts). */
test.skip(!cloudShopOn, cloudShopSkip);

test("the owner picks the other column preset, tickets keep their place, and picking back returns them", async ({ page }) => {
  const shop = await makeCloudShop(page.request, "board");
  // An order taken at the counter starts in Preparing.
  const { number } = await counterOrder(page.request, shop);
  await openAsOwner(page, shop);
  const headings = page.locator("section[data-column] h2");
  await expect(headings).toHaveText([/^New/, /^Preparing/, /^Ready/, /^Served/]);
  await expect(page.locator("section[data-column='preparing'] article", { hasText: `#${number}` })).toBeVisible();

  // Settings, Order columns: two presets, the first picked, and no column editor.
  await page.goto("/shop/settings/flow");
  const presets = page.getByTestId("board-presets");
  await expect(presets).toHaveAttribute("data-preset", "standard");
  await expect(presets.getByTestId("board-preset-standard").getByTestId("board-columns").locator("li")).toHaveText(["New", "Preparing", "Ready", "Served"]);
  await expect(presets.getByTestId("board-preset-own_till").getByTestId("board-columns").locator("li")).toHaveText(["New", "Imported", "Ready", "Collected"]);
  await expect(page.getByRole("button", { name: /Add a column|Save board/ })).toHaveCount(0);

  // The second preset, for a shop working alongside its own till. The cloud keeps it.
  await presets.getByTestId("board-preset-own_till").click();
  await expect(page.getByTestId("board-message")).toHaveText("Saved. Every screen now shows these columns.");
  await expect(presets).toHaveAttribute("data-preset", "own_till");
  await page.reload();
  await expect(page.getByTestId("board-presets")).toHaveAttribute("data-preset", "own_till");

  // The ticket being prepared is now Imported; the board moves it on one column at a time.
  await page.goto("/shop/orders");
  await expect(headings).toHaveText([/^New/, /^Imported/, /^Ready/, /^Collected/]);
  await expect(page.locator("section[data-column='imported'] article", { hasText: `#${number}` })).toBeVisible();

  // Back to the first preset: the ticket is being prepared again.
  await page.goto("/shop/settings/flow");
  await page.getByTestId("board-preset-standard").click();
  await expect(page.getByTestId("board-presets")).toHaveAttribute("data-preset", "standard");
  await page.goto("/shop/orders");
  await expect(headings).toHaveText([/^New/, /^Preparing/, /^Ready/, /^Served/]);
  await expect(page.locator("section[data-column='preparing'] article", { hasText: `#${number}` })).toBeVisible();
});
