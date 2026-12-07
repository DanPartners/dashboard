import { expect, test, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, orderingSite, signInOwner } from "./cloud-shop";
import { backToOrders, openTill } from "./create-order";

/**
 * Item photos, end to end, on a shop of its own in a local Dan cloud
 * (e2e/cloud-shop.ts): the owner adds one; it is on the Menu page and New
 * order at once, and on the ordering site; then it is removed.
 */
test.skip(!cloudShopOn, cloudShopSkip);

/** A real JPEG, drawn by the browser: a plate of egg fried rice, roughly. */
async function aPhoto(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 900;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3b2a1a";
    context.fillRect(0, 0, 1200, 900);
    context.fillStyle = "#f4f1ea";
    context.beginPath();
    context.arc(600, 450, 380, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#e8c35a";
    context.beginPath();
    context.arc(600, 450, 260, 0, Math.PI * 2);
    context.fill();
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

test("the owner adds an item photo through the cloud; the menu, New order and the ordering site show it", async ({ page, browser, request }) => {
  test.setTimeout(120_000);
  const shop = await makeCloudShop(request, "photos");
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);
  await expect(page.getByTestId("connection-status")).toHaveAttribute("data-cloud", "connected", { timeout: 20_000 });

  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await page.getByRole("button", { name: /Rice/ }).first().click();
  await page.getByRole("button", { name: /Egg fried rice/ }).first().click();
  // The item's photo is a section of its editor (DAN-77).
  await page.getByTestId("dish-section-photo").click();
  const picker = page.getByTestId("photo-picker");
  await expect(picker.getByRole("button", { name: /Add photo|Replace photo/ })).toBeEnabled();
  await page.getByTestId("photo-input").setInputFiles({ name: "rice.jpg", mimeType: "image/jpeg", buffer: await aPhoto(page) });
  await expect(page.getByTestId("photo-status")).toHaveText(/Photo saved/, { timeout: 20_000 });
  const thumb = picker.getByTestId("dish-photo");
  await expect(thumb).toBeVisible();
  const src = await thumb.getAttribute("src");
  // On the cloud's one address, under the shop (DAN-45).
  expect(src).toMatch(new RegExp(`^http://(localhost|127\\.0\\.0\\.1):2290/shops/${shop.address}/images/[0-9a-f]{64}/thumb\\.jpg$`));
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Cancel" }).click();

  // Still there after a reload, which fetches the menu from the cloud again.
  await page.reload();
  await page.getByRole("button", { name: /Rice/ }).first().click();
  await expect(page.locator(`img[src="${src}"]`).first()).toBeVisible({ timeout: 20_000 });

  // New order's menu shows the item's photo.
  await openTill(page);
  await expect(page.locator(`img[src="${src}"]`).first()).toBeVisible();
  await backToOrders(page);

  // The ordering site: small on the menu, large in the item's sheet.
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await customer.goto(orderingSite(shop));
  const listed = customer.getByTestId("photo-81");
  await expect(listed).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => listed.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  // An item with no choices opens its sheet from its card (the + adds it straight away).
  await customer.getByRole("button", { name: "81 Egg fried rice", exact: true }).click();
  const sheet = customer.getByTestId("dish-chooser");
  const large = sheet.getByRole("img", { name: "Egg fried rice" });
  await expect(large).toBeVisible();
  await expect.poll(() => large.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(480);
  await sheet.getByRole("button", { name: "Close" }).first().click();

  // Removed by the owner: gone from the menu.
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await page.getByRole("button", { name: /Rice/ }).first().click();
  await page.getByRole("button", { name: /Egg fried rice/ }).first().click();
  await page.getByTestId("dish-section-photo").click();
  await picker.getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByTestId("photo-status")).toHaveText("Photo removed.");
  await expect(picker.getByTestId("dish-photo")).toHaveCount(0);
});
