import { expect, test, type Page } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, counterOrder, makeCloudShop, moveTo, openAsOwner } from "./cloud-shop";
import { addDish } from "./create-order";

/**
 * The counter on a touch tablet (an iPad-sized screen with touch), on a shop
 * of the spec's own in a local Dan cloud (e2e/cloud-shop.ts), as its owner:
 * double taps move an order one step only, the lock is held with a finger,
 * and every control is big enough to hit.
 */
test.skip(!cloudShopOn, cloudShopSkip);
test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

/** Two taps 120ms apart, where the first one landed: a double tap. */
async function doubleTap(page: Page, x: number, y: number) {
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(x, y);
}

async function centre(page: Page, selector: ReturnType<Page["locator"]>) {
  const box = (await selector.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Every ticket has stood still: a finger moved by hand here does not wait for that as a tap of Playwright's does (pressesWait in e2e/cloud-shop.ts). */
const allStill = (page: Page) => expect(page.locator("[data-e2e-moving]")).toHaveCount(0);

/** A finger held on the lock, with real touch events. */
async function holdLockWithFinger(page: Page, ms: number) {
  const { x, y } = await centre(page, page.getByTestId("focus-unlock"));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function lockTo(page: Page, position: "board" | "till") {
  await page.getByTestId("focus-button").first().tap();
  await page.getByTestId(`focus-${position}`).tap();
  await expect(page.getByTestId("focus-status")).toBeVisible();
}

/** Every visible control on the screen is at least 44 by 44 pixels. */
async function controlsBigEnough(page: Page) {
  // Measured once nothing is moving: a card still easing in reads a hair under its size.
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  for (const control of await page.locator("main button, header button").all()) {
    if (!(await control.isVisible())) continue;
    const box = await control.boundingBox();
    if (!box) continue;
    const name = (await control.getAttribute("aria-label")) ?? (await control.innerText());
    expect(box.height, name).toBeGreaterThanOrEqual(44);
    expect(box.width, name).toBeGreaterThanOrEqual(44);
  }
}

const column = (page: Page, id: string) => page.locator(`section[data-column='${id}'] article`);

test("on a tablet, a double tap moves an order one step, the lock is held with a finger, and controls are big enough", async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await makeCloudShop(page.request, "touch");
  // One order being prepared and one ready, from before.
  await counterOrder(page.request, shop);
  const before = await counterOrder(page.request, shop);
  await moveTo(page.request, shop, before.id, "ready");
  await openAsOwner(page, shop);
  await lockTo(page, "board");

  // Every control on the locked board, the new-order sound's mute among them, is at least 44 by 44 pixels.
  await expect(page.getByTestId(/^sounds-(un)?mute$/).filter({ visible: true })).toBeVisible();
  await controlsBigEnough(page);

  // The same on the locked till, with a dish on the slip. Two orders the same are placed, into Preparing.
  await holdLockWithFinger(page, 3300);
  // The finger that unlocked lifts over the focus button, now under it: the picker stays shut.
  await expect(page.getByTestId("focus-button").first()).toBeVisible();
  await page.waitForTimeout(400);
  await expect(page.getByTestId("focus-dialog")).toBeHidden();
  await lockTo(page, "till");
  await addDish(page, 81, 1, true);
  await controlsBigEnough(page);
  for (let n = 0; n < 2; n++) {
    if (n > 0) await addDish(page, 81, 1, true);
    const pay = page.getByTestId("pay-paid").filter({ visible: true });
    await pay.tap();
    await expect(page.getByTestId("order-sent").filter({ visible: true })).toBeVisible();
    // Placed: the panel says so in place of the pay buttons, and the next item tapped starts the next order.
    await expect(pay).toHaveCount(0);
  }
  await holdLockWithFinger(page, 3300);
  await lockTo(page, "board");

  // The two new orders are in Preparing with the one from before, alike: when the first moves on, the next slides under the finger.
  const preparing = column(page, "preparing");
  const ready = column(page, "ready");
  await expect(preparing.nth(2)).toBeVisible();
  const preparingBefore = await preparing.count();
  const readyBefore = await ready.count();
  await allStill(page);
  const first = await centre(page, preparing.first().getByRole("button", { name: "Ready" }));
  await doubleTap(page, first.x, first.y);
  await page.waitForTimeout(1000);
  // A double tap moves one order one step.
  await expect(preparing).toHaveCount(preparingBefore - 1);
  await expect(ready).toHaveCount(readyBefore + 1);

  // A deliberate tap a moment later does move the next one.
  await preparing.first().getByRole("button", { name: "Ready" }).tap();
  await expect(preparing).toHaveCount(preparingBefore - 2);
  await expect(ready).toHaveCount(readyBefore + 2);

  // Long-pressing a ticket selects nothing.
  const heading = ready.first().getByTestId("docket-total");
  await allStill(page);
  const text = await centre(page, heading);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [text] });
  await page.waitForTimeout(900);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await page.evaluate(() => String(window.getSelection()))).toBe("");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY)).toBe("none");

  // The last step, Collected, slides the next ready ticket into place: a double tap finishes one.
  const readyNow = await ready.count();
  await allStill(page);
  const done = await centre(page, ready.first().getByRole("button").first());
  await doubleTap(page, done.x, done.y);
  await page.waitForTimeout(1000);
  await expect(ready).toHaveCount(readyNow - 1);

  // The lock, held with a finger: not long enough, then long enough.
  await holdLockWithFinger(page, 1500);
  await expect(page.getByTestId("focus-status")).toBeVisible();
  await holdLockWithFinger(page, 3300);
  await expect(page.getByTestId("focus-status")).toHaveCount(0);
});
