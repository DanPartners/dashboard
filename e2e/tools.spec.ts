import { expect, test } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, ownerShop } from "./cloud-shop";
import { openSettings } from "./settings";

/** QR codes, on a shop of the test's own in a local Dan cloud (e2e/cloud-shop.ts). */
test.skip(!cloudShopOn, cloudShopSkip);

test("every shop gets a skip-the-queue QR card, and a shop with table service a card per table", async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await ownerShop(page, "qr");

  // Settings is at the bottom of the menu, for everyone; the cards are under QR codes.
  const links = page.getByRole("navigation", { name: "Dan" }).first().getByRole("link");
  await expect(links.last()).toHaveText(/^Settings/);
  await openSettings(page, "tables");
  await expect(page.getByRole("heading", { name: "QR codes", exact: true })).toBeVisible();

  // The shop takes collection orders (DAN-89): one card, for the counter or the window, and no tables to fill in.
  const shopCard = page.getByTestId("qr-shop-card");
  await expect(shopCard).toContainText("Skip the queue");
  await expect(page.getByTestId("qr-count")).toHaveText("1 card");
  await expect(page.getByLabel("Tables")).toHaveCount(0);
  await expect(page.getByTestId("qr-card")).toHaveCount(0);

  // The shop's own ordering page is filled in; a shop's own domain can replace it, and is kept.
  // An address is tidied to https, and its path is kept: a shop on Dan's address is a path (order.dan.partners/<shop>).
  const address = page.getByLabel("Ordering address");
  await expect(address).toHaveValue(new RegExp(`/${shop.address}$`));
  await address.fill("order.dan.partners/goldendragon/");
  await address.blur();
  await expect(address).toHaveValue("https://order.dan.partners/goldendragon");
  await expect(shopCard.locator("svg")).toHaveAttribute("data-qr", "https://order.dan.partners/goldendragon");

  // A shop with table service gets a card per table as well.
  await openSettings(page, "ordering");
  await page.getByTestId("service-table").filter({ visible: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("ordering-message")).toBeVisible();
  await openSettings(page, "tables");
  await page.getByLabel("Tables").fill("7");
  await expect(page.getByTestId("qr-card").first().locator("svg")).toHaveAttribute("data-qr", "https://order.dan.partners/goldendragon?table=7");
  await address.fill("order.goldendragon.co.uk");
  await address.blur();
  await expect(address).toHaveValue("https://order.goldendragon.co.uk");

  await page.getByLabel("Tables").fill("1-3, A1");
  const cards = page.getByTestId("qr-card");
  await expect(cards).toHaveCount(4);
  // The shop's own card stays first.
  await expect(page.getByTestId("qr-count")).toHaveText("5 cards");
  await expect(shopCard.locator("svg")).toHaveAttribute("data-qr", "https://order.goldendragon.co.uk");
  await expect(cards.nth(3)).toContainText("A1");
  await expect(cards.nth(3).locator("svg")).toHaveAttribute("data-qr", "https://order.goldendragon.co.uk/?table=A1");

  // Mistakes are said plainly, and nothing prints.
  await page.getByLabel("Tables").fill("5-2");
  await expect(page.getByText('"5-2" runs backwards.')).toBeVisible();
  await expect(page.getByRole("button", { name: /^Print/ })).toBeDisabled();
  await address.fill("http://order.example");
  await expect(page.getByText("The ordering address starts with https://")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Ordering address")).toHaveValue("https://order.goldendragon.co.uk");
});
