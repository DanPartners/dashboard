import { expect, test, type Locator } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, type CloudShop } from "./cloud-shop";
import { openTill } from "./create-order";

/*
 * A number or a word that changes changes where it stands (DAN-302): a figure
 * rolls and nothing beside it moves. With less motion asked for it is simply
 * the new one.
 */
test.skip(!cloudShopOn, cloudShopSkip);

let shop: CloudShop;
test.beforeAll(async ({ request }) => {
  shop = await makeCloudShop(request, "in-place");
});

const x = async (target: Locator) => Math.round((await target.boundingBox())!.x);

test("on New order the quantity and the totals roll, and the buttons beside them hold still", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAsOwner(page, shop);
  await openTill(page);
  const order = page.getByTestId("create-order").filter({ visible: true });
  await order.locator('[data-number="81"]').first().click();
  const qty = order.getByTestId("slip-qty");
  await expect(qty).toHaveText("1");
  await page.waitForTimeout(800);
  const plus = order.getByRole("button", { name: "+", exact: true });
  const [at, total] = [await x(plus), await order.getByTestId("slip-total").boundingBox()];
  await plus.click();
  // The old figure and the new one, on their way.
  await expect(qty.locator("[data-out]")).toHaveText("1");
  await expect(order.getByTestId("slip-total").locator("[data-out]")).toHaveCount(1);
  expect(await x(plus)).toBe(at);
  await expect(qty).toHaveText("2");
  await expect(order.getByTestId("slip-total")).toHaveText("£7.80");
  const after = (await order.getByTestId("slip-total").boundingBox())!;
  expect(Math.round(after.x + after.width), "the total keeps its right edge").toBe(Math.round(total!.x + total!.width));
  expect(await qty.evaluate((element) => getComputedStyle(element).fontVariantNumeric)).toBe("tabular-nums");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await plus.click();
  await expect(qty.locator("[data-out]")).toHaveCount(0);
  await expect(qty).toHaveText("3");
});
