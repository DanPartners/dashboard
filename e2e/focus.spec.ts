import { expect, test, type Page } from "@playwright/test";
import { demoOn, demoSkip, openAsVisitor } from "./cloud-shop";

/**
 * Focus mode: a tablet locked to one job, New order or the orders board
 * (DAN-93). On a demo shop, as its visitor (DAN-111), who can lock it to the
 * board only: New order is the owner's. The owner's lock to New order is in
 * e2e/touch.spec.ts.
 */
test.skip(!demoOn, demoSkip);

async function holdLock(page: Page, ms: number) {
  const box = (await page.getByTestId("focus-unlock").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

async function openDemo(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openAsVisitor(page);
}

test("a tablet locked to the orders board stays locked, and unlocks after a 3 second hold", async ({ page }) => {
  await openDemo(page);

  await page.getByTestId("focus-button").first().click();
  // The orders board alone: no kitchen, pass or other views, and New order is the owner's.
  await expect(page.getByTestId("focus-dialog").getByRole("button")).toHaveCount(1);
  await expect(page.getByTestId("focus-till")).toHaveCount(0);
  await page.getByTestId("focus-board").click();
  await expect(page).toHaveURL(/\/shop\/orders$/);
  const status = page.getByTestId("focus-status");
  await expect(status).toHaveText("Focus mode on: Orders board · Hold the lock 3 seconds to exit");
  await expect(page.locator("html")).toHaveAttribute("data-focus", "board");
  // No menu while locked.
  await expect(page.getByRole("link", { name: /^Sales/ })).toHaveCount(0);
  await expect(page.locator("article[data-order-id]").first()).toBeVisible();

  // A tap on a ticket opens its own page, where Print is (RK, 20 Dec 2026, DAN-172); still locked, and Back to orders returns.
  await page.locator('article[data-order-id="sample-3"]').filter({ visible: true }).locator("ul").first().click();
  await expect(page).toHaveURL(/\/shop\/orders\/sample-3$/);
  const own = page.getByTestId("order-screen").filter({ visible: true });
  await expect(own.getByTestId("order-print")).toBeVisible();
  await expect(status).toContainText("Orders board");
  await expect(page.getByRole("link", { name: /^Sales/ })).toHaveCount(0);
  await own.getByTestId("order-to-orders").click();
  await expect(page).toHaveURL(/\/shop\/orders$/);

  // Another screen goes straight back to the board; a reload stays locked.
  await page.goto("/shop/sales");
  await expect(page).toHaveURL(/\/shop\/orders$/);
  await page.reload();
  await expect(status).toContainText("Orders board");

  // A tap, or a hold under 3 seconds, does not unlock.
  await page.getByTestId("focus-unlock").click();
  await expect(status).toBeVisible();
  await holdLock(page, 1500);
  await expect(status).toBeVisible();

  await holdLock(page, 3300);
  await expect(page).toHaveURL(/\/shop\/orders$/);
  await expect(status).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Sales/ })).toBeVisible();
});

test("focus mode fills the screen where the browser can, and gives it back on leaving (RK, 20 Dec 2026, DAN-178)", async ({ page }) => {
  await openDemo(page);
  const fullScreen = () => page.evaluate(() => Boolean(document.fullscreenElement));
  expect(await fullScreen()).toBe(false);

  // The tap that picks what to lock to is the one the browser needs to go full screen.
  await page.getByTestId("focus-button").first().click();
  await page.getByTestId("focus-board").click();
  const status = page.getByTestId("focus-status");
  await expect(status).toContainText("Orders board");
  await expect.poll(fullScreen).toBe(true);

  // An order's own page and back again: the same screen, still full.
  await page.locator('article[data-order-id="sample-3"]').filter({ visible: true }).locator("ul").first().click();
  await expect(page).toHaveURL(/\/shop\/orders\/sample-3$/);
  expect(await fullScreen()).toBe(true);
  await page.getByTestId("order-screen").filter({ visible: true }).getByTestId("order-to-orders").click();
  await expect(page).toHaveURL(/\/shop\/orders$/);
  expect(await fullScreen()).toBe(true);

  // Leaving focus mode gives the screen back.
  await holdLock(page, 3300);
  await expect(status).toHaveCount(0);
  await expect.poll(fullScreen).toBe(false);
});

test("a tablet locked to the kitchen before DAN-93 opens locked to the orders board, and a visitor's lock to New order too", async ({ page }) => {
  await openDemo(page);
  // What a kitchen tablet saved: locked to the kitchen view, with a station filter.
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("dan.v1")!);
    localStorage.setItem("dan.v1", JSON.stringify({ ...state, focus: { position: "view", view: "kitchen" }, kitchenStations: ["wok"] }));
  });
  // Its old address forwards to the board, which it stays locked to.
  await page.goto("/shop/view/kitchen");
  await expect(page).toHaveURL(/\/shop\/orders$/);
  const status = page.getByTestId("focus-status");
  await expect(status).toHaveText("Focus mode on: Orders board · Hold the lock 3 seconds to exit");
  await page.goto("/shop/menu");
  await expect(page).toHaveURL(/\/shop\/orders$/);

  await holdLock(page, 3300);
  await expect(status).toHaveCount(0);
  // Unlocked, the old lock is gone for good.
  await page.reload();
  await expect(page.getByRole("link", { name: /^Sales/ })).toBeVisible();
  await expect(status).toHaveCount(0);

  // A visitor's tablet locked to New order (left from the owner's sign-in on it) is locked to the board instead.
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("dan.v1")!);
    localStorage.setItem("dan.v1", JSON.stringify({ ...state, focus: { position: "till" } }));
  });
  await page.goto("/shop/orders/new");
  await expect(page).toHaveURL(/\/shop\/orders$/);
  await expect(status).toHaveText("Focus mode on: Orders board · Hold the lock 3 seconds to exit");
  await holdLock(page, 3300);
  await expect(status).toHaveCount(0);
});
