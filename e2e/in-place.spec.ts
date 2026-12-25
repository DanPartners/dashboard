import { expect, test, type Locator } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, type CloudShop } from "./cloud-shop";
import { openTill } from "./create-order";

/*
 * A number, a word or an icon that changes changes where it stands (DAN-302):
 * a figure rolls and nothing beside it moves, and an icon that takes turns
 * with another in one button gives way to it. With less motion asked for they
 * are simply the new ones.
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

test("the phone menu's lines cross into its close mark, and back", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await openAsOwner(page, shop);
  const button = page.getByTestId("phone-menu-button");
  const mark = button.locator("svg");
  const lines = () => mark.locator("path").evaluateAll((paths) => paths.map((path) => `${getComputedStyle(path).transform} ${getComputedStyle(path).opacity}`));
  const open = await lines();
  const node = await mark.elementHandle();
  await button.tap();
  await expect(mark).toHaveAttribute("data-open", "true");
  // Half way it is neither.
  await expect.poll(async () => (await lines())[1]).toContain(" 0");
  expect(await lines()).not.toEqual(open);
  expect(await mark.evaluate((element, before) => element === before, node), "it is the same icon, changed").toBe(true);
  await button.tap();
  await expect.poll(lines).toEqual(open);
  await context.close();
});

test("the sound's speaker gives way to the muted one in its place", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openAsOwner(page, shop);
  const mute = page.getByTestId(/^sounds-(un)?mute$/).filter({ visible: true });
  const icons = mute.locator(".icon-turn > span");
  await expect(icons).toHaveCount(2);
  const places = await icons.evaluateAll((spans) => spans.map((span) => span.getBoundingClientRect().x));
  expect(places[0]).toBe(places[1]);
  const showing = () => icons.evaluateAll((spans) => spans.map((span) => getComputedStyle(span).opacity));
  await expect.poll(async () => (await showing()).sort().join(" ")).toBe("0 1");
  const before = await showing();
  await mute.click();
  await expect.poll(showing).toEqual([...before].reverse());
});
