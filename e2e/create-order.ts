import { expect, type Page } from "@playwright/test";

/**
 * Opens New order, as the owner does: Orders, then Create order. Items are picked
 * from the menu: there is no number keypad (DAN-91).
 */
export async function openTill(page: Page) {
  await page.getByRole("link", { name: /^Orders/ }).first().click();
  await page.getByTestId("create-order").filter({ visible: true }).click();
  await expect(page.getByTestId("menu-picker").filter({ visible: true })).toBeVisible();
}

/** Taps a dish on New order's menu, by its number, as many times as wanted. */
export async function addDish(page: Page, number: number, times = 1, tap = false) {
  const dish = page.locator(`[data-testid="menu-picker-dish"][data-number="${number}"]`).filter({ visible: true }).first();
  for (let n = 0; n < times; n++) await (tap ? dish.tap() : dish.click());
}

/**
 * Places the order on the screen by saying when it is paid (DAN-75, DAN-91,
 * DAN-221): Take payment now, or Pay later. On a tablet or desktop the buttons are in
 * the order's panel on the till screen (DAN-82); on a phone, on the bill's
 * page. Ends on the words that say it was placed.
 */
export async function placeOrder(page: Page, pay: "paid" | "later" = "paid") {
  await page.getByTestId(`pay-${pay}`).filter({ visible: true }).click();
  await expect(page.getByTestId("order-sent").filter({ visible: true })).toBeVisible();
}

/**
 * Leaves the till screen for the Orders page. On a tablet or desktop new
 * order takes the whole screen (DAN-82): Dan's side menu is not shown there,
 * so a test that goes on to another page comes back this way first.
 */
export async function backToOrders(page: Page) {
  await page.getByTestId("till-back").filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" }).filter({ visible: true })).toBeVisible();
}
